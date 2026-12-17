// Intent: the approved desktop plan activates a verified staged copy and never silently starts empty after a failed import.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync, existsSync, ftruncateSync, openSync, readFileSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { preflightSpace } from "../desktop/generation.ts";
import { openProfile } from "../desktop/profile.ts";
import { createEmptyProfile, importProfile } from "../desktop/stage.ts";
import { SCHEMA_VERSION } from "../server/db.ts";
import { tempHome } from "./support.ts";

const fixture = readFileSync(fileURLToPath(new URL("./fixtures/workspace-v1.sql", import.meta.url)), "utf8");
const hash = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

test("a verified version 1 import retains its original snapshot and activates a migrated generation", async (t) => {
  const root = tempHome(t);
  const source = join(root, "source.db");
  const db = new DatabaseSync(source);
  db.exec(fixture);
  db.close();
  const original = hash(source);
  const home = join(root, "desktop");
  const result = await importProfile(source, home, "maya");
  const profile = join(home, "profiles", "maya");
  const pointer = JSON.parse(readFileSync(join(profile, "active.json"), "utf8"));
  assert.equal(pointer.generation, result.generation);
  assert.equal(result.schema, 1);
  assert.equal(hash(source), original);
  const snapshot = new DatabaseSync(join(profile, "snapshots", "original.roundbook-backup"), { readOnly: true });
  assert.equal((snapshot.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  snapshot.close();
  const active = new DatabaseSync(join(profile, "generations", pointer.generation, "profiles", "maya", "roundbook.db"), { readOnly: true });
  assert.equal((active.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  assert.equal((active.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  active.close();
  await assert.rejects(importProfile(source, home, "maya"), /already exists/);
  assert.equal(hash(source), original);
  const opened = openProfile(home, "maya");
  assert.equal((opened.workspace.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  assert.throws(() => openProfile(home, "maya"), /already open/);
  opened.close();
});

for (const version of [2, 4]) {
  test(`a version ${version} fixture imports without changing saved answers`, async (t) => {
    const root = tempHome(t);
    const source = join(root, "source.db");
    const db = new DatabaseSync(source);
    db.exec(readFileSync(fileURLToPath(new URL(`./fixtures/workspace-v${version}.sql`, import.meta.url)), "utf8"));
    const answers = db.prepare("SELECT question_id, body FROM answers ORDER BY question_id").all();
    db.close();
    const original = hash(source);
    const home = join(root, "desktop");
    const result = await importProfile(source, home, "maya");
    assert.equal(result.schema, version);
    assert.equal(hash(source), original);
    const opened = openProfile(home, "maya");
    try { assert.deepEqual(opened.workspace.db.prepare("SELECT question_id, body FROM answers ORDER BY question_id").all(), answers); }
    finally { opened.close(); }
  });
}

test("preflight refuses a workspace larger than available staging space", (t) => {
  const root = tempHome(t);
  const space = statfsSync(root, { bigint: true });
  const path = join(root, "large-source.db");
  const fd = openSync(path, "wx", 0o600);
  try { ftruncateSync(fd, Number(space.bavail * space.bsize + 1n)); }
  finally { closeSync(fd); }
  assert.throws(() => preflightSpace(root, [path]), /not enough space/);
});

test("a new fixture profile opens only after its generation is active", async (t) => {
  const home = join(tempHome(t), "desktop");
  await createEmptyProfile(home, "new-profile");
  const opened = openProfile(home, "new-profile");
  assert.equal(opened.workspace.profile, "new-profile");
  assert.equal((opened.workspace.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 0);
  opened.close();
});

test("an invalid import leaves no active pointer and allows an explicit retry", async (t) => {
  const root = tempHome(t);
  const source = join(root, "foreign.db");
  const db = new DatabaseSync(source);
  db.exec("CREATE TABLE notes (body TEXT)");
  db.close();
  const home = join(root, "desktop");
  const original = hash(source);
  await assert.rejects(importProfile(source, home, "maya"), /compatible/);
  assert.equal(hash(source), original);
  assert.equal(existsSync(join(home, "profiles", "maya", "active.json")), false);
  assert.throws(() => openProfile(home, "maya"));
  await assert.rejects(importProfile(source, home, "maya"), /compatible/);
  await createEmptyProfile(home, "maya");
  const opened = openProfile(home, "maya");
  opened.close();
});
