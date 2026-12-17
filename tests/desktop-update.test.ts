// Intent: the approved desktop plan preserves records and attachment bytes across updates and failed activation.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { openProfile, UpdateRequired } from "../desktop/profile.ts";
import { recoverProfile } from "../desktop/recover.ts";
import { importProfile } from "../desktop/stage.ts";
import { switchGeneration } from "../desktop/switch-generation.ts";
import { updateProfile } from "../desktop/update.ts";
import { tempHome } from "./support.ts";

const fixture = readFileSync(fileURLToPath(new URL("./fixtures/workspace-v1.sql", import.meta.url)), "utf8");
const attachmentHash = (db: DatabaseSync) => {
  const row = db.prepare("SELECT bytes FROM files LIMIT 1").get() as { bytes: Uint8Array };
  return createHash("sha256").update(row.bytes).digest("hex");
};

function interruptWriter(database: string, question: string) {
  const digest = () => createHash("sha256").update(readFileSync(database)).digest("hex");
  const before = digest();
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { DatabaseSync } from 'node:sqlite';
    const db = new DatabaseSync(process.env.FIXTURE_DB);
    db.exec('PRAGMA cache_size = 1; BEGIN IMMEDIATE');
    db.prepare('UPDATE answers SET body = ? WHERE question_id = ?').run('Uncommitted edit', process.env.QUESTION);
    db.prepare('UPDATE positions SET description = ? WHERE id = (SELECT id FROM positions ORDER BY id LIMIT 1)').run('Extended job description. '.repeat(100000));
    process.kill(process.pid, 'SIGKILL');
  `], { env: { ...process.env, FIXTURE_DB: database, QUESTION: question } });
  assert.equal(child.signal, "SIGKILL");
  assert.equal(readFileSync(database + "-journal")[0], 0xd9);
  assert.notEqual(digest(), before);
}

test("an update retains its prior generation and a failed activation leaves newer edits active", async (t) => {
  const root = tempHome(t);
  const original = join(root, "original.db");
  const source = new DatabaseSync(original);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const initial = await importProfile(original, home, "maya");
  const first = openProfile(home, "maya");
  const attachment = attachmentHash(first.workspace.db);
  const answer = first.workspace.db.prepare("SELECT question_id, body FROM answers LIMIT 1").get() as { question_id: string; body: string };
  first.close();
  const updated = await updateProfile(home, "maya", () => {
    const module = new URL("../desktop/profile.ts", import.meta.url).href;
    const script = `import { openProfile } from ${JSON.stringify(module)}; try { const opened = openProfile(process.argv[1], 'maya'); opened.close(); } catch (error) { console.error(error.message); process.exit(2); }`;
    const competing = spawnSync(process.execPath, ["--input-type=module", "-e", script, home], { encoding: "utf8" });
    assert.equal(competing.status, 2);
    assert.match(competing.stderr, /already open/);
  });
  assert.equal(updated.previous, initial.generation);
  const current = openProfile(home, "maya");
  assert.equal(attachmentHash(current.workspace.db), attachment);
  assert.equal((current.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  current.workspace.db.prepare("UPDATE answers SET body = ? WHERE question_id = ?").run("An edit after the update", answer.question_id);
  current.close();
  const pointer = join(home, "profiles", "maya", "active.json");
  const beforeFailure = readFileSync(pointer, "utf8");
  await assert.rejects(updateProfile(home, "maya", () => { throw new Error("fixture activation interruption"); }), /fixture activation interruption/);
  assert.equal(readFileSync(pointer, "utf8"), beforeFailure);
  const afterFailure = openProfile(home, "maya");
  assert.equal((afterFailure.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, "An edit after the update");
  assert.equal(attachmentHash(afterFailure.workspace.db), attachment);
  afterFailure.close();
  const prior = new DatabaseSync(join(home, "profiles", "maya", "generations", initial.generation, "profiles", "maya", "roundbook.db"), { readOnly: true });
  assert.equal((prior.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  assert.equal(attachmentHash(prior), attachment);
  prior.close();
  const newerPath = join(home, "profiles", "maya", "generations", updated.generation, "profiles", "maya", "roundbook.db");
  const recovery = await recoverProfile(home, "maya", updated.snapshot);
  assert.equal(recovery.preserved, updated.generation);
  const recovered = openProfile(home, "maya");
  assert.equal((recovered.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  recovered.close();
  switchGeneration(home, "maya", recovery.preserved!);
  const reopened = openProfile(home, "maya");
  assert.equal((reopened.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, "An edit after the update");
  assert.equal(attachmentHash(reopened.workspace.db), attachment);
  reopened.close();
  const newer = new DatabaseSync(newerPath);
  newer.exec("PRAGMA user_version = 999");
  newer.close();
  assert.throws(() => openProfile(home, "maya"), /compatible/);
  const secondRecovery = await recoverProfile(home, "maya", updated.snapshot);
  assert.equal(secondRecovery.preserved, updated.generation);
  const preserved = new DatabaseSync(newerPath, { readOnly: true });
  assert.equal((preserved.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 999);
  assert.equal((preserved.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, "An edit after the update");
  preserved.close();
  assert.throws(() => switchGeneration(home, "maya", secondRecovery.preserved!), /compatible/);
});

test("the original import can recover a profile whose active pointer is missing", async (t) => {
  const root = tempHome(t);
  const sourcePath = join(root, "original.db");
  const source = new DatabaseSync(sourcePath);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  await importProfile(sourcePath, home, "maya");
  rmSync(join(home, "profiles", "maya", "active.json"));
  const recovered = await recoverProfile(home, "maya", "original.roundbook-backup");
  assert.equal(recovered.preserved, undefined);
  const opened = openProfile(home, "maya");
  assert.equal((opened.workspace.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  opened.close();
  writeFileSync(join(home, "profiles", "maya", "active.json"), "null");
  await recoverProfile(home, "maya", "original.roundbook-backup");
  const reopened = openProfile(home, "maya");
  assert.equal((reopened.workspace.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  reopened.close();
});

test("a recovery cannot replace an unreadable active pointer", async (t) => {
  const root = tempHome(t);
  const sourcePath = join(root, "original.db");
  const source = new DatabaseSync(sourcePath);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  await importProfile(sourcePath, home, "maya");
  const pointer = join(home, "profiles", "maya", "active.json");
  const before = readFileSync(pointer, "utf8");
  chmodSync(pointer, 0);
  try { await assert.rejects(recoverProfile(home, "maya", "original.roundbook-backup"), /permission|EACCES/i); }
  finally { chmodSync(pointer, 0o600); }
  assert.equal(readFileSync(pointer, "utf8"), before);
});

test("an older active schema requires a staged update and keeps saved answers", async (t) => {
  const root = tempHome(t);
  const source = join(root, "version-4.db");
  const old = new DatabaseSync(source);
  old.exec(readFileSync(fileURLToPath(new URL("./fixtures/workspace-v4.sql", import.meta.url)), "utf8"));
  const answers = old.prepare("SELECT question_id, body FROM answers ORDER BY question_id").all();
  old.close();
  const home = join(root, "desktop");
  const created = await importProfile(source, home, "maya");
  const database = join(home, "profiles", "maya", "generations", created.generation, "profiles", "maya", "roundbook.db");
  copyFileSync(source, database);
  assert.throws(() => openProfile(home, "maya"), UpdateRequired);
  const result = await updateProfile(home, "maya");
  assert.notEqual(result.generation, created.generation);
  const opened = openProfile(home, "maya");
  try { assert.deepEqual(opened.workspace.db.prepare("SELECT question_id, body FROM answers ORDER BY question_id").all(), answers); }
  finally { opened.close(); }
  const snapshot = new DatabaseSync(join(home, "profiles", "maya", "snapshots", result.snapshot), { readOnly: true });
  try { assert.equal((snapshot.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 4); }
  finally { snapshot.close(); }
});

test("a compatible release keeps the same generation and first retains a verified snapshot", async (t) => {
  const root = tempHome(t);
  const sourcePath = join(root, "original.db");
  const source = new DatabaseSync(sourcePath);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const created = await importProfile(sourcePath, home, "maya");
  const profile = join(home, "profiles", "maya");
  const pointerPath = join(profile, "active.json");
  const oldPointer = JSON.parse(readFileSync(pointerPath, "utf8"));
  writeFileSync(pointerPath, JSON.stringify({ ...oldPointer, release: "fixture-older" }));
  const opened = openProfile(home, "maya");
  assert.equal((opened.workspace.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  opened.close();
  const current = JSON.parse(readFileSync(pointerPath, "utf8"));
  assert.equal(current.generation, created.generation);
  assert.match(current.snapshot, /^before-update-/);
  const snapshot = new DatabaseSync(join(profile, "snapshots", current.snapshot), { readOnly: true });
  assert.equal((snapshot.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n, 3);
  snapshot.close();
});

test("an interrupted writer is rolled back before opening an app-owned generation", async (t) => {
  const root = tempHome(t);
  const original = join(root, "original.db");
  const source = new DatabaseSync(original);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const created = await importProfile(original, home, "maya");
  const database = join(home, "profiles", "maya", "generations", created.generation, "profiles", "maya", "roundbook.db");
  const before = new DatabaseSync(database, { readOnly: true });
  const answer = before.prepare("SELECT question_id, body FROM answers LIMIT 1").get() as { question_id: string; body: string };
  const position = before.prepare("SELECT id, description FROM positions ORDER BY id LIMIT 1").get() as { id: string; description: string };
  before.close();
  interruptWriter(database, answer.question_id);
  const reopened = openProfile(home, "maya");
  assert.equal((reopened.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  assert.equal((reopened.workspace.db.prepare("SELECT description FROM positions WHERE id = ?").get(position.id) as { description: string }).description, position.description);
  reopened.close();
});

test("an interrupted writer is rolled back before updating an app-owned generation", async (t) => {
  const root = tempHome(t);
  const original = join(root, "original.db");
  const source = new DatabaseSync(original);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const created = await importProfile(original, home, "maya");
  const database = join(home, "profiles", "maya", "generations", created.generation, "profiles", "maya", "roundbook.db");
  const before = new DatabaseSync(database, { readOnly: true });
  const answer = before.prepare("SELECT question_id, body FROM answers LIMIT 1").get() as { question_id: string; body: string };
  const position = before.prepare("SELECT id, description FROM positions ORDER BY id LIMIT 1").get() as { id: string; description: string };
  before.close();
  interruptWriter(database, answer.question_id);
  await updateProfile(home, "maya");
  const updated = openProfile(home, "maya");
  assert.equal((updated.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  assert.equal((updated.workspace.db.prepare("SELECT description FROM positions WHERE id = ?").get(position.id) as { description: string }).description, position.description);
  updated.close();
});

test("an interrupted writer is rolled back before switching to a saved generation", async (t) => {
  const root = tempHome(t);
  const original = join(root, "original.db");
  const source = new DatabaseSync(original);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const created = await importProfile(original, home, "maya");
  await updateProfile(home, "maya");
  const database = join(home, "profiles", "maya", "generations", created.generation, "profiles", "maya", "roundbook.db");
  const before = new DatabaseSync(database, { readOnly: true });
  const answer = before.prepare("SELECT question_id, body FROM answers LIMIT 1").get() as { question_id: string; body: string };
  before.close();
  interruptWriter(database, answer.question_id);
  switchGeneration(home, "maya", created.generation);
  const reopened = openProfile(home, "maya");
  assert.equal((reopened.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  reopened.close();
});

test("a cold SQLite journal does not block an app-owned generation update", async (t) => {
  const root = tempHome(t);
  const original = join(root, "original.db");
  const source = new DatabaseSync(original);
  source.exec(fixture);
  source.close();
  const home = join(root, "desktop");
  const created = await importProfile(original, home, "maya");
  const database = join(home, "profiles", "maya", "generations", created.generation, "profiles", "maya", "roundbook.db");
  const before = new DatabaseSync(database, { readOnly: true });
  const answer = before.prepare("SELECT question_id, body FROM answers LIMIT 1").get() as { question_id: string; body: string };
  before.close();
  const committed = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { DatabaseSync } from 'node:sqlite';
    const db = new DatabaseSync(process.env.FIXTURE_DB);
    db.exec('PRAGMA journal_mode = PERSIST; BEGIN IMMEDIATE');
    db.prepare('UPDATE answers SET body = ? WHERE question_id = ?').run('Temporary edit', process.env.QUESTION);
    db.prepare('UPDATE answers SET body = ? WHERE question_id = ?').run(process.env.ORIGINAL, process.env.QUESTION);
    db.exec('COMMIT');
    process.kill(process.pid, 'SIGKILL');
  `], { env: { ...process.env, FIXTURE_DB: database, QUESTION: answer.question_id, ORIGINAL: answer.body } });
  assert.equal(committed.signal, "SIGKILL");
  assert.equal(existsSync(database + "-journal"), true);
  await updateProfile(home, "maya");
  const updated = openProfile(home, "maya");
  assert.equal((updated.workspace.db.prepare("SELECT body FROM answers WHERE question_id = ?").get(answer.question_id) as { body: string }).body, answer.body);
  updated.close();
});
