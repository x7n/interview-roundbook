import { randomBytes, randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, fsyncSync, mkdirSync, openSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createApp, listen } from "../server/app.ts";
import { Workspace } from "../server/workspace.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { assertPreserved } from "./preserved.ts";
import { activeGeneration, profileDirectory } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource } from "./snapshot.ts";

export function syncPath(path: string): void {
  const fd = openSync(path, "r");
  try { fsyncSync(fd); } finally { closeSync(fd); }
}

export async function checkStagedApp(workspace: Workspace): Promise<void> {
  const credential = randomBytes(32).toString("hex");
  const server = createApp(workspace, undefined, credential);
  try {
    const port = await listen(server, 0);
    const headers = { "x-roundbook-desktop-session": credential };
    for (const path of ["/", "/api/workspace"]) {
      const result = await fetch(`http://127.0.0.1:${port}${path}`, { headers });
      if (!result.ok) throw new Error("The staged workspace could not be opened by the app.");
      await result.arrayBuffer();
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** Update a copy under the stable profile guard; never open the active generation for writes. */
export async function updateProfile(home: string, profile: string, afterCheck?: () => void): Promise<{ generation: string; previous: string; snapshot: string }> {
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    const active = activeGeneration(profileDir, profile);
    const id = randomUUID();
    const snapshotName = `before-update-${id}.roundbook-backup`;
    const snapshots = join(profileDir, "snapshots");
    const snapshot = join(snapshots, snapshotName);
    snapshotSource(active.database, snapshot);
    syncPath(snapshots);
    const generations = join(profileDir, "generations");
    const generation = join(generations, id);
    const stageDir = join(generation, "profiles", profile);
    mkdirSync(stageDir, { recursive: true, mode: 0o700 });
    const stageDb = join(stageDir, "roundbook.db");
    copyFileSync(snapshot, stageDb);
    chmodSync(stageDb, 0o600);
    const before = new DatabaseSync(snapshot, { readOnly: true });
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
    afterCheck?.();
    const pending = join(profileDir, `.active-${id}.pending`);
    const fd = openSync(pending, "wx", 0o600);
    try {
      writeFileSync(fd, JSON.stringify({ generation: id, release: RELEASE, previousGeneration: active.id, snapshot: snapshotName }) + "\n");
      fsyncSync(fd);
    } finally { closeSync(fd); }
    renameSync(pending, join(profileDir, "active.json"));
    syncPath(profileDir);
    return { generation: id, previous: active.id, snapshot: snapshotName };
  } finally { guard.close(); }
}
