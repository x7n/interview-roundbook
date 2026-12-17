import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { catalogVersion, readBundledCatalog } from "../server/catalog.ts";
import { SCHEMA_VERSION } from "../server/db.ts";
import { Workspace } from "../server/workspace.ts";
import { ActiveWorkspace } from "./active-workspace.ts";
import { activateGeneration, preflightSpace, syncPath } from "./generation.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource, verifyWorkspace } from "./snapshot.ts";

export class UpdateRequired extends Error {}
class RecoveryRequired extends Error {}

/** SQLite rolls back an interrupted write before we inspect an app-owned generation. */
export function recoverJournal(database: string): void {
  const db = new DatabaseSync(database);
  try { db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;"); }
  finally { db.close(); }
}

export function profileDirectory(home: string, profile: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Invalid profile name.");
  const root = realpathSync(resolve(home));
  const profileDir = join(root, "profiles", profile);
  if (!existsSync(profileDir) || realpathSync(profileDir) !== profileDir) throw new Error("That desktop profile is missing or needs recovery.");
  return profileDir;
}

export function activeGeneration(profileDir: string, profile: string): { id: string; generation: string; database: string; release: unknown } {
  const pointer = JSON.parse(readFileSync(join(profileDir, "active.json"), "utf8")) as { generation?: unknown; release?: unknown };
  if (!pointer || typeof pointer.generation !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(pointer.generation)) {
    throw new RecoveryRequired("The active workspace pointer is invalid. Recovery is required.");
  }
  const generation = join(profileDir, "generations", pointer.generation);
  const database = join(generation, "profiles", profile, "roundbook.db");
  try {
    if (realpathSync(database) !== database) throw new RecoveryRequired("The active workspace is missing. Recovery is required.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new RecoveryRequired("The active workspace is missing. Recovery is required.");
    throw error;
  }
  return { id: pointer.generation, generation, database, release: pointer.release };
}

export function optionalActiveGeneration(profileDir: string, profile: string): string | undefined {
  try { return activeGeneration(profileDir, profile).id; }
  catch (error) {
    if (error instanceof RecoveryRequired || error instanceof SyntaxError || (error && typeof error === "object" && "code" in error && error.code === "ENOENT")) return undefined;
    throw error;
  }
}

function refreshCompatibleRelease(profileDir: string, database: string): void {
  preflightSpace(profileDir, [database], 2n);
  const id = randomUUID();
  const snapshots = join(profileDir, "snapshots");
  const snapshotName = `before-update-${id}.roundbook-backup`;
  const snapshot = join(snapshots, snapshotName);
  let switched = false;
  try {
    snapshotSource(database, snapshot, { appOwned: true });
    syncPath(snapshots);
    const pointer = JSON.parse(readFileSync(join(profileDir, "active.json"), "utf8"));
    activateGeneration(profileDir, { ...pointer, release: RELEASE, snapshot: snapshotName }, () => { switched = true; });
  } catch (error) {
    if (!switched) rmSync(snapshot, { force: true });
    throw error;
  }
}

export function openProfile(home: string, profile: string): { workspace: ActiveWorkspace; close: () => void } {
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    const { generation, database, release } = activeGeneration(profileDir, profile);
    recoverJournal(database);
    const checked = new DatabaseSync(database, { readOnly: true });
    try {
      const version = verifyWorkspace(checked);
      if (version !== SCHEMA_VERSION || readBundledCatalog().version > catalogVersion(checked)) throw new UpdateRequired("This workspace needs update preflight before it can open.");
    } finally { checked.close(); }
    if (release !== RELEASE) refreshCompatibleRelease(profileDir, database);
    const workspace = new ActiveWorkspace(new Workspace(generation, profile), guard, profileDir);
    return { workspace, close: () => workspace.close() };
  } catch (error) {
    guard.close();
    throw error;
  }
}
