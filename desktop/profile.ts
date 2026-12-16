import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "../server/db.ts";
import { Workspace } from "../server/workspace.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { RELEASE } from "./release.ts";
import { verifyWorkspace } from "./snapshot.ts";

export class UpdateRequired extends Error {}

export function profileDirectory(home: string, profile: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Invalid profile name.");
  const root = realpathSync(resolve(home));
  const profileDir = join(root, "profiles", profile);
  if (!existsSync(profileDir) || realpathSync(profileDir) !== profileDir) throw new Error("That desktop profile is missing or needs recovery.");
  return profileDir;
}

export function activeGeneration(profileDir: string, profile: string): { id: string; generation: string; database: string; release: unknown } {
  const pointer = JSON.parse(readFileSync(join(profileDir, "active.json"), "utf8")) as { generation?: unknown; release?: unknown };
  if (typeof pointer.generation !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(pointer.generation)) {
    throw new Error("The active workspace pointer is invalid. Recovery is required.");
  }
  const generation = join(profileDir, "generations", pointer.generation);
  const database = join(generation, "profiles", profile, "roundbook.db");
  if (!existsSync(database) || realpathSync(database) !== database) throw new Error("The active workspace is missing. Recovery is required.");
  return { id: pointer.generation, generation, database, release: pointer.release };
}

export function openProfile(home: string, profile: string): { workspace: Workspace; close: () => void } {
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    const { generation, database, release } = activeGeneration(profileDir, profile);
    const checked = new DatabaseSync(database, { readOnly: true });
    try {
      const version = verifyWorkspace(checked);
      if (version !== SCHEMA_VERSION || release !== RELEASE) throw new UpdateRequired("This workspace needs update preflight before it can open.");
    } finally { checked.close(); }
    const workspace = new Workspace(generation, profile);
    return { workspace, close: () => { workspace.close(); guard.close(); } };
  } catch (error) {
    guard.close();
    throw error;
  }
}
