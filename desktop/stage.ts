import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { SCHEMA_VERSION } from "../server/db.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { activateGeneration, preflightSpace, stageGeneration, syncGeneration, syncPath } from "./generation.ts";
import { RELEASE } from "./release.ts";
import { snapshotSource } from "./snapshot.ts";
import { checkStagedApp } from "./update.ts";

/** An incomplete profile is never treated as an empty active workspace. */
async function createProfile(source: string | null, home: string, profile: string): Promise<{ schema: number; generation: string }> {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(profile)) throw new Error("Invalid profile name.");
  mkdirSync(resolve(home), { recursive: true, mode: 0o700 });
  const root = realpathSync(resolve(home));
  preflightSpace(root, source === null ? [] : [source]);
  const profiles = join(root, "profiles");
  mkdirSync(profiles, { recursive: true, mode: 0o700 });
  if (realpathSync(profiles) !== profiles) throw new Error("The desktop profiles directory cannot be redirected.");
  const profileDir = join(profiles, profile);
  const guard = lockWorkspace(profileDir, profile);
  let created = false;
  let activated = false;
  try {
    if (existsSync(profileDir)) throw new Error("That desktop profile already exists or needs recovery.");
    mkdirSync(profileDir, { mode: 0o700 });
    created = true;
    syncPath(profiles);
    const snapshots = join(profileDir, "snapshots");
    mkdirSync(snapshots, { mode: 0o700 });
    mkdirSync(join(profileDir, "generations"), { mode: 0o700 });
    const original = join(snapshots, "original.roundbook-backup");
    const schema = source === null ? SCHEMA_VERSION : snapshotSource(source, original).schema;
    syncPath(snapshots);
    const generation = randomUUID();
    const workspace = stageGeneration(profileDir, profile, generation, source === null ? null : original);
    try { await checkStagedApp(workspace); } finally { workspace.close(); }
    syncGeneration(profileDir, profile, generation);
    activateGeneration(profileDir, { generation, release: RELEASE }, () => { activated = true; });
    return { schema, generation };
  } catch (error) {
    if (created && !activated) { rmSync(profileDir, { recursive: true, force: true }); syncPath(profiles); }
    throw error;
  } finally { guard.close(); }
}

export const importProfile = (source: string, home: string, profile: string) => createProfile(source, home, profile);
export const createEmptyProfile = (home: string, profile: string) => createProfile(null, home, profile);
