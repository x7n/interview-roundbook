import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { lockWorkspace } from "../server/writer-lock.ts";
import { activateGeneration, preflightSpace, stageGeneration, syncGeneration } from "./generation.ts";
import { optionalActiveGeneration, profileDirectory } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { checkStagedApp } from "./update.ts";

/** Opens a copy of an older snapshot while leaving the newer generation intact. */
export async function recoverProfile(home: string, profile: string, snapshotName: string): Promise<{ generation: string; preserved?: string }> {
  if (snapshotName !== "original.roundbook-backup" && !/^before-(?:update|restore)-[0-9a-f-]{36}\.roundbook-backup$/.test(snapshotName)) throw new Error("Choose a retained snapshot.");
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  const id = randomUUID();
  const generation = join(profileDir, "generations", id);
  let activated = false;
  try {
    const preserved = optionalActiveGeneration(profileDir, profile);
    const selected = join(profileDir, "snapshots", snapshotName);
    preflightSpace(profileDir, [selected]);
    const workspace = stageGeneration(profileDir, profile, id, selected);
    try { await checkStagedApp(workspace); } finally { workspace.close(); }
    syncGeneration(profileDir, profile, id);
    activateGeneration(profileDir, { generation: id, release: RELEASE, ...(preserved && { preservedGeneration: preserved }), recoveredFrom: snapshotName }, () => { activated = true; });
    return { generation: id, ...(preserved && { preserved }) };
  } catch (error) {
    if (!activated) rmSync(generation, { recursive: true, force: true });
    throw error;
  } finally { guard.close(); }
}
