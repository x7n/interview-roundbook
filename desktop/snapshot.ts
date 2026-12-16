import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { APPLICATION_ID, SCHEMA_VERSION } from "../server/db.ts";

const quote = (identifier: string) => `"${identifier.replaceAll('"', '""')}"`;

function header(path: string): void {
  const fd = openSync(path, "r");
  try {
    const bytes = Buffer.alloc(16);
    if (readSync(fd, bytes, 0, 16, 0) !== 16 || bytes.toString("latin1") !== "SQLite format 3\0") {
      throw new Error("The source is not a SQLite workspace.");
    }
  } finally {
    closeSync(fd);
  }
}

export function verifyWorkspace(db: DatabaseSync): number {
  db.exec("PRAGMA trusted_schema = OFF;");
  const application = db.prepare("PRAGMA application_id").get() as { application_id: number };
  const version = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (application.application_id !== APPLICATION_ID || version.user_version < 1 || version.user_version > SCHEMA_VERSION) {
    throw new Error("The source is not a compatible Roundbook workspace.");
  }
  const integrity = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").get()) {
    throw new Error("The source workspace is damaged or inconsistent.");
  }
  for (const row of db.prepare("SELECT id, sha256, bytes FROM files").iterate() as Iterable<{ id: string; sha256: string; bytes: Uint8Array }>) {
    if (createHash("sha256").update(row.bytes).digest("hex") !== row.sha256) {
      throw new Error("An attachment does not match its saved hash.");
    }
  }
  return version.user_version;
}

function fingerprints(db: DatabaseSync): Map<string, string> {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
  const result = new Map<string, string>();
  for (const { name } of tables) {
    const columns = db.prepare(`PRAGMA table_info(${quote(name)})`).all() as { name: string }[];
    const sql = `SELECT * FROM ${quote(name)} ORDER BY ${columns.map(({ name: column }) => quote(column)).join(", ")}`;
    const statement = db.prepare(sql);
    statement.setReadBigInts(true);
    const digest = createHash("sha256");
    for (const row of statement.iterate()) {
      for (const column of columns) {
        const value = row[column.name];
        const type = value === null ? "null" : value instanceof Uint8Array ? "blob" : typeof value;
        const bytes = value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(String(value));
        digest.update(`${type}:${bytes.length}:`);
        digest.update(bytes);
      }
      digest.update("\n");
    }
    result.set(name, digest.digest("hex"));
  }
  return result;
}

/** Makes a verified, original-schema snapshot while a read-only exclusive lock protects the source. */
export function snapshotSource(source: string, destination: string): { schema: number } {
  for (const suffix of ["-journal", "-wal", "-shm"]) {
    if (existsSync(source + suffix)) throw new Error("The source has SQLite journal files. Close the old application and use a fresh export.");
  }
  header(source);
  const db = new DatabaseSync(source, { readOnly: true });
  let created = false;
  try {
    db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;");
    for (const suffix of ["-journal", "-wal", "-shm"]) {
      if (existsSync(source + suffix)) throw new Error("The source has SQLite journal files. Close the old application and use a fresh export.");
    }
    const schema = verifyWorkspace(db);
    const before = fingerprints(db);
    closeSync(openSync(destination, "wx", 0o600));
    created = true;
    db.prepare("VACUUM INTO ?").run(destination);
    chmodSync(destination, 0o600);
    header(destination);
    const copy = new DatabaseSync(destination, { readOnly: true });
    try {
      if (verifyWorkspace(copy) !== schema) throw new Error("The snapshot schema did not match the source.");
      const after = fingerprints(copy);
      if (before.size !== after.size || [...before].some(([table, hash]) => after.get(table) !== hash)) {
        throw new Error("The snapshot did not match the source workspace.");
      }
    } finally {
      copy.close();
    }
    const fd = openSync(destination, "r");
    try { fsyncSync(fd); } finally { closeSync(fd); }
    return { schema };
  } catch (error) {
    if (created) rmSync(destination, { force: true });
    throw error;
  } finally {
    db.close();
  }
}
