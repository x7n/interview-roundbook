import { closeSync, openSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function lockWorkspace(dir: string, profile: string): DatabaseSync {
  const path = join(dirname(dir), `.${basename(dir)}.roundbook-writer-lock`);
  closeSync(openSync(path, "a", 0o600));
  const lock = new DatabaseSync(path);
  try {
    // This separate SQLite lock survives closing or replacing the workspace database.
    lock.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS owner (id INTEGER); COMMIT;");
    return lock;
  } catch {
    lock.close();
    throw new Error(`The "${profile}" profile is already open in another Roundbook. Use that window, or close it first.`);
  }
}
