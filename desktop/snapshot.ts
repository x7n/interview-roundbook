import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { chmodSync, closeSync, existsSync, fsyncSync, openSync, readSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { APPLICATION_ID, SCHEMA_VERSION } from "../server/db.ts";
import { columns, rowDigest, tables } from "./rows.ts";

function header(path: string, allowWal = true): void {
  const fd = openSync(path, "r");
  try {
    const bytes = Buffer.alloc(20);
    if (readSync(fd, bytes, 0, 20, 0) !== 20 || bytes.subarray(0, 16).toString("latin1") !== "SQLite format 3\0") {
      throw new Error("The source is not a SQLite workspace.");
    }
    if (!allowWal && (bytes[18] === 2 || bytes[19] === 2)) {
      throw new Error("The source uses SQLite WAL mode. Close the old application and use a fresh export.");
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
  const result = new Map<string, string>();
  for (const name of tables(db)) result.set(name, rowDigest(db, name, columns(db, name)));
  return result;
}

export function snapshotSource(source: string, destination: string, options: { appOwned?: boolean } = {}): { schema: number } {
  const helper = fileURLToPath(new URL("./sqlite-reservation-bin", import.meta.url));
  const worker = fileURLToPath(new URL("./snapshot-worker.ts", import.meta.url));
  const result = spawnSync(helper, [source, process.execPath, worker, source, destination, options.appOwned ? "owned" : "external"], {
    encoding: "utf8", env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_NO_WARNINGS: "1" }, maxBuffer: 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || "The snapshot worker failed.");
  return JSON.parse(result.stdout) as { schema: number };
}

/** The helper reserves SQLite's writer byte while this read-only connection verifies and copies the source. */
export function copyReservedSource(source: string, destination: string, options: { appOwned?: boolean } = {}): { schema: number } {
  if (!options.appOwned) for (const suffix of ["-journal", "-wal", "-shm"]) {
    if (existsSync(source + suffix)) throw new Error("The source has SQLite journal files. Close the old application and use a fresh export.");
  }
  header(source, options.appOwned === true);
  const db = new DatabaseSync(source, { readOnly: true });
  let created = false;
  try {
    db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;");
    if (!options.appOwned) for (const suffix of ["-journal", "-wal", "-shm"]) {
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
