// Intent: the approved desktop plan imports a verified copy and leaves the source unchanged.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { snapshotSource } from "../desktop/snapshot.ts";
import { APPLICATION_ID } from "../server/db.ts";
import { tempHome } from "./support.ts";

const fixture = readFileSync(fileURLToPath(new URL("./fixtures/workspace-v1.sql", import.meta.url)), "utf8");
const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
function source(path: string): void {
  const db = new DatabaseSync(path);
  db.exec(fixture);
  db.close();
}

test("a version 1 source is snapshotted without changing its records or attachment bytes", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const before = hash(original);
  assert.deepEqual(snapshotSource(original, copy), { schema: 1 });
  assert.equal(hash(original), before);
  const db = new DatabaseSync(copy, { readOnly: true });
  t.after(() => db.close());
  assert.equal((db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  const attachment = db.prepare("SELECT sha256, bytes FROM files").get() as { sha256: string; bytes: Uint8Array };
  assert.equal(createHash("sha256").update(attachment.bytes).digest("hex"), attachment.sha256);
});

test("bad attachment bytes and pending journals never activate a snapshot", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const db = new DatabaseSync(original, { readOnly: true });
  const stored = (db.prepare("SELECT sha256 FROM files").get() as { sha256: string }).sha256;
  db.close();
  const damaged = readFileSync(original);
  const at = damaged.indexOf(Buffer.from(stored));
  assert.notEqual(at, -1);
  damaged.fill(0x30, at, at + stored.length);
  writeFileSync(original, damaged);
  const before = hash(original);
  assert.throws(() => snapshotSource(original, copy), /attachment/);
  assert.equal(hash(original), before);
  assert.equal(existsSync(copy), false);
  writeFileSync(original + "-journal", "pending");
  assert.throws(() => snapshotSource(original, copy), /journal/);
  assert.equal(hash(original), before);
  assert.equal(existsSync(copy), false);
});

test("a direct snapshot refuses WAL mode without creating sidecar files", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const db = new DatabaseSync(original);
  db.exec("PRAGMA journal_mode = WAL");
  db.close();
  const before = hash(original);
  assert.equal(existsSync(original + "-wal"), false);
  assert.throws(() => snapshotSource(original, copy), /WAL/);
  assert.equal(hash(original), before);
  assert.equal(existsSync(original + "-wal"), false);
  assert.equal(existsSync(original + "-shm"), false);
  assert.equal(existsSync(copy), false);
});

test("a direct snapshot refuses a writer holding an uncommitted transaction", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const before = hash(original);
  const writer = new DatabaseSync(original);
  try {
    writer.exec("BEGIN IMMEDIATE");
    assert.throws(() => snapshotSource(original, copy), /busy/i);
    assert.equal(existsSync(copy), false);
  } finally { writer.exec("ROLLBACK"); writer.close(); }
  assert.equal(hash(original), before);
});

test("the snapshot reservation blocks a writer that starts after it", async (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  source(original);
  const helper = fileURLToPath(new URL("../desktop/sqlite-reservation-bin", import.meta.url));
  const child = spawn(helper, [original, process.execPath, "-e", "process.stdout.write('ready'); process.stdin.resume()"], { stdio: ["pipe", "pipe", "pipe"] });
  const exited = new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", resolve);
  });
  try {
    await Promise.race([
      new Promise<void>((resolve) => child.stdout.once("data", () => resolve())),
      exited.then(() => { throw new Error("The reservation exited before it was ready."); }),
    ]);
    const writer = new DatabaseSync(original);
    try { assert.throws(() => writer.exec("BEGIN IMMEDIATE"), /locked|busy/i); }
    finally { writer.close(); }
  } finally {
    child.stdin.end();
    assert.equal(await exited, 0);
  }
  const writer = new DatabaseSync(original);
  writer.exec("BEGIN IMMEDIATE; ROLLBACK");
  writer.close();
});

test("an unreadable source is refused without creating a snapshot", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const before = hash(original);
  chmodSync(original, 0);
  try { assert.throws(() => snapshotSource(original, copy), /permission|EACCES/i); }
  finally { chmodSync(original, 0o600); }
  assert.equal(hash(original), before);
  assert.equal(existsSync(copy), false);
});

test("foreign, newer and busy workspaces are refused without changing the source", (t) => {
  const dir = tempHome(t);
  const original = join(dir, "original.db");
  const copy = join(dir, "copy.db");
  source(original);
  const db = new DatabaseSync(original);
  db.exec("PRAGMA application_id = 0");
  const foreign = hash(original);
  assert.throws(() => snapshotSource(original, copy), /compatible/);
  assert.equal(hash(original), foreign);
  db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = 999`);
  const newer = hash(original);
  assert.throws(() => snapshotSource(original, copy), /compatible/);
  assert.equal(hash(original), newer);
  db.exec("PRAGMA user_version = 1");
  const busy = hash(original);
  db.exec("PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT");
  assert.throws(() => snapshotSource(original, copy), /busy|locked|journal/i);
  db.close();
  assert.equal(hash(original), busy);
  assert.equal(existsSync(copy), false);
});
