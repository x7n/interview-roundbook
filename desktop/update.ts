import { randomBytes, randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { createApp, listen } from "../server/app.ts";
import { Workspace } from "../server/workspace.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { activateGeneration, preflightSpace, stageGeneration, syncGeneration, syncPath } from "./generation.ts";
import { activeGeneration, profileDirectory, recoverJournal } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource } from "./snapshot.ts";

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
  const id = randomUUID();
  const snapshotName = `before-update-${id}.roundbook-backup`;
  const snapshots = join(profileDir, "snapshots");
  const snapshot = join(snapshots, snapshotName);
  const generation = join(profileDir, "generations", id);
  let activated = false;
  try {
    const active = activeGeneration(profileDir, profile);
    recoverJournal(active.database);
    preflightSpace(profileDir, [active.database]);
    snapshotSource(active.database, snapshot, { appOwned: true });
    syncPath(snapshots);
    const workspace = stageGeneration(profileDir, profile, id, snapshot);
    try { await checkStagedApp(workspace); } finally { workspace.close(); }
    syncGeneration(profileDir, profile, id);
    afterCheck?.();
    activateGeneration(profileDir, { generation: id, release: RELEASE, previousGeneration: active.id, snapshot: snapshotName }, () => { activated = true; });
    return { generation: id, previous: active.id, snapshot: snapshotName };
  } catch (error) {
    if (!activated) { rmSync(snapshot, { force: true }); rmSync(generation, { recursive: true, force: true }); }
    throw error;
  } finally { guard.close(); }
}
