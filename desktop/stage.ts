import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, fsyncSync, mkdirSync, openSync, realpathSync, renameSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "../server/db.ts";
import { Workspace } from "../server/workspace.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { assertPreserved } from "./preserved.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource, verifyWorkspace } from "./snapshot.ts";

function sync(path: string): void {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

/** An incomplete profile is never treated as an empty active workspace. */
function createProfile(source: string | null, home: string, profile: string): { schema: number; generation: string } {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Invalid profile name.");
  mkdirSync(resolve(home), { recursive: true, mode: 0o700 });
  const root = realpathSync(resolve(home));
  const space = statfsSync(root, { bigint: true });
  const needed = (source === null ? 0n : BigInt(statSync(source).size) * 4n) + 16n * 1024n * 1024n;
  if (space.bavail * space.bsize < needed) throw new Error("There is not enough space to stage this workspace safely.");
  const profiles = join(root, "profiles");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  if (realpathSync(profiles) !== profiles) throw new Error("The desktop profiles directory cannot be redirected.");
  const profileDir = join(profiles, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    if (existsSync(profileDir)) throw new Error("That desktop profile already exists or needs recovery.");
    mkdirSync(profileDir, { mode: 0o700 });
    sync(profiles);
    const snapshots = join(profileDir, "snapshots");
    const generations = join(profileDir, "generations");
    mkdirSync(snapshots, { mode: 0o700 });
    mkdirSync(generations, { mode: 0o700 });
    const original = join(snapshots, "original.roundbook-backup");
    const schema = source === null ? SCHEMA_VERSION : snapshotSource(source, original).schema;
    sync(snapshots);
    const generation = randomUUID();
    const stageHome = join(generations, generation);
    const stageDir = join(stageHome, "profiles", profile);
    mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    const stagedPath = join(stageDir, "roundbook.db");
    if (source !== null) {
      copyFileSync(original, stagedPath);
      chmodSync(stagedPath, 0o600);
    }
    const before = source === null ? undefined : new DatabaseSync(original, { readOnly: true });
    let workspace: Workspace | undefined;
    try {
      workspace = new Workspace(stageHome, profile);
      if (before) assertPreserved(before, workspace.db);
      else verifyWorkspace(workspace.db);
    } finally {
      workspace?.close();
      before?.close();
    }
    sync(stagedPath);
    sync(stageDir);
    sync(join(stageHome, "profiles"));
    sync(stageHome);
    sync(generations);
    const pending = join(profileDir, ".active-pending");
    const fd = openSync(pending, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ generation, release: RELEASE }) + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(pending, join(profileDir, "active.json"));
    sync(profileDir);
    return { schema, generation };
  } finally {
    guard.close();
  }
}

export const importProfile = (source: string, home: string, profile: string) => createProfile(source, home, profile);
export const createEmptyProfile = (home: string, profile: string) => createProfile(null, home, profile);
