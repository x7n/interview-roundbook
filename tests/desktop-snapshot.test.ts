// Intent: the approved desktop plan imports a verified copy and leaves the source unchanged.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
  db.exec("PRAGMA user_version = 1; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT");
  const busy = hash(original);
  assert.throws(() => snapshotSource(original, copy), /locked|journal/i);
  assert.equal(hash(original), busy);
  db.close();
  assert.equal(existsSync(copy), false);
});
