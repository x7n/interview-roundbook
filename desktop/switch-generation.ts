import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION } from "../server/db.ts";
import { lockWorkspace } from "../server/writer-lock.ts";
import { activateGeneration } from "./generation.ts";
import { optionalActiveGeneration, profileDirectory, recoverJournal } from "./profile.ts";
import { RELEASE } from "./release.ts";
import { verifyWorkspace } from "./snapshot.ts";

export function switchGeneration(home: string, profile: string, id: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new Error("Choose a saved generation.");
  const profileDir = profileDirectory(home, profile);
  const guard = lockWorkspace(profileDir, profile);
  try {
    const preserved = optionalActiveGeneration(profileDir, profile);
    const dbPath = join(profileDir, "generations", id, "profiles", profile, "roundbook.db");
    if (!existsSync(dbPath) || realpathSync(dbPath) !== dbPath) throw new Error("That saved generation is missing.");
    recoverJournal(dbPath);
    const db = new DatabaseSync(dbPath, { readOnly: true });
    try {
      if (verifyWorkspace(db) !== SCHEMA_VERSION) throw new Error("Open this saved generation with a compatible Roundbook version.");
    } finally { db.close(); }
    activateGeneration(profileDir, { generation: id, release: RELEASE, ...(preserved && { preservedGeneration: preserved }) }, () => {});
  } finally { guard.close(); }
}
