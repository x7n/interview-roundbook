import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function lockWorkspace(dir: string, profile: string): DatabaseSync {
  const path = join(dirname(dir), `.${basename(dir)}.roundbook-writer-lock`);
  const lock = new DatabaseSync(path);
  try {
    // This separate SQLite lock survives closing or replacing the workspace database.
    lock.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;");
    return lock;
  } catch (error) {
    lock.close();
    const code = (error as { errcode?: number }).errcode;
    if (code !== undefined && ((code & 0xff) === 5 || (code & 0xff) === 6)) {
      throw new Error(`The "${profile}" profile is already open in another Roundbook. Use that window, or close it first.`);
    }
    throw error;
  }
}
