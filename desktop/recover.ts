import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, fsyncSync, mkdirSync, openSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Workspace } from "../server/workspace.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { assertPreserved } from "./preserved.ts";
import { activeGeneration, profileDirectory } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource } from "./snapshot.ts";
import { checkStagedApp, syncPath } from "./update.ts";

/** Opens a copy of an older snapshot while leaving the newer generation intact. */
export async function recoverProfile(home: string, profile: string, snapshotName: string): Promise<{ generation: string; preserved: string }> {
  if (!/^before-update-[0-9a-f-]{36}\.roundbook-backup$/.test(snapshotName)) throw new Error("Choose a retained update snapshot.");
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    const active = activeGeneration(profileDir, profile);
    const id = randomUUID();
    const snapshots = join(profileDir, "snapshots");
    const selected = join(snapshots, snapshotName);
    const recoveryCopy = join(snapshots, `recovery-${id}.roundbook-backup`);
    snapshotSource(selected, recoveryCopy);
    syncPath(snapshots);
    const generations = join(profileDir, "generations");
    const generation = join(generations, id);
    const stageDir = join(generation, "profiles", profile);
    mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    const stageDb = join(stageDir, "roundbook.db");
    copyFileSync(recoveryCopy, stageDb);
    chmodSync(stageDb, 0o600);
    const before = new DatabaseSync(recoveryCopy, { readOnly: true });
    let workspace: Workspace | undefined;
    try {
      workspace = new Workspace(generation, profile);
      assertPreserved(before, workspace.db);
      await checkStagedApp(workspace);
    } finally {
      workspace?.close();
      before.close();
    }
    syncPath(stageDb);
    syncPath(stageDir);
    syncPath(join(generation, "profiles"));
    syncPath(generation);
    syncPath(generations);
    const pending = join(profileDir, `.active-${id}.pending`);
    const fd = openSync(pending, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ generation: id, release: RELEASE, preservedGeneration: active.id, recoveredFrom: snapshotName }) + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(pending, join(profileDir, "active.json"));
    syncPath(profileDir);
    return { generation: id, preserved: active.id };
  } finally { guard.close(); }
}
