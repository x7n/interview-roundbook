// Intent: each saved-data upgrade runs one version at a time, copies the workspace
// first, loses no count, and also applies to an older backup that is restored.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { Applications, BoardRow, CompanyDetail, GoalDetail, PositionDetail, QuestionDetail } from "../shared/types.ts";
import { SCHEMA_VERSION } from "../server/db.ts";
import { today } from "../server/goal.ts";
import { Workspace } from "../server/workspace.ts";
import { position, startApp, tempHome } from "./support.ts";

// A real version 1 workspace, written by the version 1 code: three openings at two
// companies, answers, a diagram, notes, a practiced question, a submission and a PDF.
const V1_SQL = fileURLToPath(new URL("./fixtures/workspace-v1.sql", import.meta.url));
const COUNTED = [
  "companies", "answers", "diagrams", "positions", "status_events", "rounds", "round_questions", "position_notes", "practice_log",
  "process_rounds", "process_round_questions", "submissions", "files", "resumes", "resume_versions", "match_reviews", "criteria", "postings",
];

/** Public questions are left out: they may change when the bundled catalog does. */
const SOURCES: [name: string, from: string][] = [
  ["private_questions", "questions WHERE origin = 'private'"], ...COUNTED.map((table): [string, string] => [table, table]),
];
const counts = (db: DatabaseSync) => Object.fromEntries(SOURCES.map(([name, from]) => [name, (db.prepare(`SELECT count(*) AS n FROM ${from}`).get() as { n: number }).n]));

/** Every saved process with its rounds and the questions placed in them, as rows. */
const processRows = (db: DatabaseSync) => ({
  rounds: db.prepare("SELECT id, process_id, ord, name, stage, origin FROM process_rounds ORDER BY id").all(),
  placed: db.prepare("SELECT process_round_id, question_id, ord FROM process_round_questions ORDER BY process_round_id, question_id").all(),
  processes: db.prepare("SELECT id, company_id FROM processes ORDER BY id").all(),
});

/** Builds the version 1 workspace file the dump describes. */
function writeV1(path: string): void {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(V1_SQL, "utf8"));
  db.close();
}

function copyOf(home: string): string {
  const dir = join(home, "profiles", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeV1(join(dir, "roundbook.db"));
  return dir;
}

test("a version 1 workspace is copied, then upgraded with every count unchanged", (t) => {
  const reference = join(tempHome(t), "v1.db");
  writeV1(reference);
  const old = new DatabaseSync(reference, { readOnly: true });
  const before = countsV2(old);
  const oldAll = rowsV2(old);
  const oldPrivate = privateRows(old);
  assert.ok(oldPrivate.length > 0);
  const processes = old.prepare("SELECT id, company_id, role FROM processes ORDER BY rowid").all() as { id: string; company_id: string; role: string }[];
  const oldRows = processRows(old);
  const held = (old.prepare(
    `SELECT count(*) AS n FROM (SELECT DISTINCT p.company_id, q.question_id FROM process_round_questions q
       JOIN process_rounds r ON r.id = q.process_round_id JOIN processes p ON p.id = r.process_id)`,
  ).get() as { n: number }).n;
  old.close();
  assert.equal(before.positions, 3);
  assert.equal(processes.length, 3);

  const home = tempHome(t);
  const dir = copyOf(home);
  const workspace = new Workspace(home, "default");
  t.after(() => workspace.close());

  const db = workspace.db;
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
  assert.deepEqual(Object.fromEntries(Object.keys(before).map((k) => [k, countsV2(db)[k]!])), before);
  const roles = db.prepare("SELECT company_id, name, process_id FROM company_roles ORDER BY rowid").all() as { company_id: string; name: string; process_id: string }[];
  assert.deepEqual(roles.map((r) => [r.company_id, r.name, r.process_id]), processes.map((p) => [p.company_id, p.role, p.id]));
  assert.deepEqual(processRows(db), oldRows);
  assert.deepEqual(privateRows(db), oldPrivate);
  assert.equal(noGoal(db), 0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal((db.prepare("SELECT min(prepared) AS p FROM processes").get() as { p: number }).p, 1);
  assert.equal((db.prepare("SELECT count(*) AS n FROM company_questions").get() as { n: number }).n, held);

  const kept = readdirSync(dir).filter((name) => name.startsWith("before-upgrade-v1-"));
  assert.equal(kept.length, 1);
  assert.equal(statSync(join(dir, kept[0]!)).mode & 0o077, 0);
  const copy = new DatabaseSync(join(dir, kept[0]!), { readOnly: true });
  assert.equal((copy.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  assert.deepEqual(countsV2(copy), before);
  assert.deepEqual(rowsV2(copy), oldAll);
  assert.deepEqual(copy.prepare("SELECT id, company_id, role FROM processes ORDER BY rowid").all(), processes);
  copy.close();
});

test("an upgraded workspace keeps working and is not copied again on the next start", async (t) => {
  const home = tempHome(t);
  const dir = copyOf(home);
  const app = await startApp(t, { home });
  const board = await app.api<BoardRow[]>("GET", "/api/board");
  assert.deepEqual(board.map((r) => r.company).sort(), ["Alder Labs", "Alder Labs", "Reed Health"]);
  const alder = (await app.api<{ id: string; name: string }[]>("GET", "/api/companies")).find((c) => c.name === "Alder Labs")!;
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${alder.id}`);
  assert.deepEqual(detail.roles.map((r) => r.name).sort(), ["Backend Engineer", "Data Engineer"]);
  assert.equal(detail.positions.length, 2);
  await app.api("POST", `/api/companies/${alder.id}/roles`, { name: "Engineering Manager" });
  await app.stop();

  const again = await startApp(t, { home });
  assert.equal((await again.api<CompanyDetail>("GET", `/api/companies/${alder.id}`)).roles.length, 3);
  assert.equal(readdirSync(dir).filter((name) => name.startsWith("before-upgrade-")).length, 1);
});

test("restoring a version 1 backup upgrades it and keeps a copy of the file as it was", async (t) => {
  const app = await startApp(t);
  const file = join(tempHome(t), "v1.db");
  writeV1(file);
  const old = new DatabaseSync(file, { readOnly: true });
  const oldRows = processRows(old);
  const before = countsV2(old);
  const oldAll = rowsV2(old);
  const oldPrivate = privateRows(old);
  const roleRows = old.prepare("SELECT company_id, role, id FROM processes ORDER BY rowid").all() as { company_id: string; role: string; id: string }[];
  old.close();
  const response = await app.raw("POST", "/api/restore", { body: new Uint8Array(readFileSync(file)) });
  assert.equal(response.status, 200);
  assert.deepEqual(processRows(app.workspace.db), oldRows);
  assert.deepEqual(privateRows(app.workspace.db), oldPrivate);
  assert.equal(noGoal(app.workspace.db), 0);
  assert.deepEqual(
    app.workspace.db.prepare("SELECT company_id, name, process_id FROM company_roles ORDER BY rowid").all().map((r) => Object.values(r)),
    roleRows.map((r) => [r.company_id, r.role, r.id]),
  );
  assert.equal((await app.api<BoardRow[]>("GET", "/api/board")).length, 3);
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 2);
  const names = readdirSync(app.workspace.dir);
  const copies = names.filter((name) => name.startsWith("before-upgrade-v1-"));
  assert.equal(copies.length, 1);
  assert.equal(names.filter((name) => name.startsWith("before-restore-")).length, 1);
  const copy = new DatabaseSync(join(app.workspace.dir, copies[0]!), { readOnly: true });
  assert.equal((copy.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  assert.deepEqual(countsV2(copy), before);
  assert.deepEqual(rowsV2(copy), oldAll);
  copy.close();
  const after = countsV2(app.workspace.db);
  assert.deepEqual(Object.fromEntries(Object.keys(before).map((k) => [k, after[k]!])), before);
  assert.equal((app.workspace.db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, SCHEMA_VERSION);
});

test("an upgrade that cannot finish leaves the file exactly as it was", (t) => {
  const home = tempHome(t);
  const dir = copyOf(home);
  const file = join(dir, "roundbook.db");
  const broken = new DatabaseSync(file);
  broken.exec("PRAGMA foreign_keys = OFF");
  broken.prepare("INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES ('missing-round', 'missing-question', 0)").run();
  broken.close();
  const bytes = readFileSync(file);

  assert.throws(() => new Workspace(home, "default"), /inconsistent/);
  assert.deepEqual(readFileSync(file), bytes);
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  db.close();
});

// A real version 6 workspace, written by the version 6 code: a goal with an offer and a start date, two step
// dates a person set, two left suggested, and own steps.
const V6_SQL = fileURLToPath(new URL("./fixtures/workspace-v6.sql", import.meta.url));
/** The version 6 layout of one goal table, as that code wrote it. */
const v6Table = (name: string) => new RegExp(`^CREATE TABLE ${name} \\([\\s\\S]*?\\) STRICT;`, "m").exec(readFileSync(V6_SQL, "utf8"))![0];

/** Takes a current file back to the layout an earlier version saved: no picked-round column, before version 3 no goal, and a goal with both dates required. */
function asVersion(file: string, to: 2 | 3): void {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = OFF");
  const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'positions'").get() as { sql: string };
  const old = sql.replace(/\n[^\n]*\n\s*at_round TEXT[^\n]*,/, "").replace("CREATE TABLE positions", "CREATE TABLE positions_old");
  assert.ok(!old.includes("at_round"));
  db.exec("DROP TABLE company_research_holds; DROP TABLE company_research; DROP TABLE design_parts; ALTER TABLE questions DROP COLUMN type");
  if (to === 2) db.exec("DROP TABLE goal_steps; DROP TABLE goal_targets; DROP TABLE goal;");
  else {
    // Version 6 and earlier required an offer date; the start date stands in for one here.
    db.exec(`CREATE TABLE kept_goal AS SELECT * FROM goal; CREATE TABLE kept_steps AS SELECT * FROM goal_steps; DROP TABLE goal; DROP TABLE goal_steps;
      ${v6Table("goal")} ${v6Table("goal_steps")}
      INSERT INTO goal SELECT id, set_on, start_by, start_by, research_by, apply_by, practice_by, interview_by, reached_on FROM kept_goal;
      INSERT INTO goal_steps SELECT * FROM kept_steps; DROP TABLE kept_goal; DROP TABLE kept_steps;`);
  }
  db.exec(`${old}; INSERT INTO positions_old SELECT id, company_id, posting_id, title, role, location, url, description, status, created_at, updated_at FROM positions;
    DROP TABLE positions; ALTER TABLE positions_old RENAME TO positions; PRAGMA user_version = ${to};`);
  db.close();
}

test("a version 2 workspace keeps its jobs, dated results and status history when it gains the picked-round column", async (t) => {
  const home = tempHome(t);
  const first = await startApp(t, { home });
  const job = await position(first, { company: "Alder Labs", title: "Backend Engineer" });
  await first.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  await first.api("PUT", `/api/rounds/${job.rounds[0]!.id}/result`, { result: "passed", on: "2026-12-10" });
  await first.api("PUT", `/api/rounds/${job.rounds[1]!.id}/result`, { result: "ended", on: "2026-12-12" });
  const keep = async (app: typeof first) => {
    const { rounds, statusEvents, status, title } = await app.api<PositionDetail>("GET", `/api/positions/${job.id}`);
    return { rounds: rounds.map((r) => [r.name, r.result, r.resultOn, r.implied]), statusEvents, status, title };
  };
  const before = await keep(first);
  assert.deepEqual(before.rounds.slice(0, 2), [[job.rounds[0]!.name, "passed", "2026-12-10", false], [job.rounds[1]!.name, "ended", "2026-12-12", false]]);
  const file = first.workspace.path;
  await first.stop();

  asVersion(file, 2);

  const again = await startApp(t, { home });
  assert.deepEqual(await keep(again), before);
  assert.equal(version(again.workspace.db), SCHEMA_VERSION);
  const view = await again.api<Applications>("GET", "/api/applications");
  assert.deepEqual(view.applied.map((j) => [j.id, j.atRound]), [[job.id, null]]);
});

// Intent: moving the Applications upgrade after the job goal's loses neither: a saved goal survives it, on opening and on restore.
test("a version 3 workspace keeps its job goal and applications when it is opened or restored", async (t) => {
  const home = tempHome(t);
  const first = await startApp(t, { home });
  const job = await position(first, { company: "Alder Labs", title: "Backend Engineer" });
  await first.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  await first.api("PUT", `/api/rounds/${job.rounds[0]!.id}/result`, { result: "passed", on: "2026-12-10" });
  const day = (days: number) => new Date(Date.parse(`${today()}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  // Every step date is set, so the upgrade has no suggestion to write down and the goal reads back exactly.
  await first.api("PUT", "/api/goal", { timing: "start", startBy: day(100), dates: { research: day(10), apply: day(20), practice: day(30), interview: day(40) }, targets: [{ company: "Alder Labs", role: "Backend Engineer" }] });
  await first.api("POST", "/api/goal/steps", { text: "Ask a friend for a mock interview", step: "practice" });
  const keep = async (app: typeof first) => ({
    goal: await app.api("GET", "/api/goal"),
    rounds: (await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).rounds.map((r) => [r.name, r.result, r.resultOn]),
    applied: (await app.api<Applications>("GET", "/api/applications")).applied.map((j) => [j.id, j.status, j.atRound]),
  });
  const before = await keep(first);
  assert.deepEqual(before.applied, [[job.id, "Interviewing", null]]);
  const file = first.workspace.path;
  await first.stop();
  asVersion(file, 3);
  const saved = readFileSync(file);

  const opened = await startApp(t, { home });
  assert.equal(version(opened.workspace.db), SCHEMA_VERSION);
  assert.deepEqual(await keep(opened), before);
  assert.equal(readdirSync(opened.workspace.dir).filter((name) => name.startsWith("before-upgrade-v3-")).length, 1);

  const other = await startApp(t);
  assert.equal((await other.raw("POST", "/api/restore", { body: new Uint8Array(saved) })).status, 200);
  assert.equal(version(other.workspace.db), SCHEMA_VERSION);
  assert.deepEqual(await keep(other), before);
});

test("an upgrade whose last step fails undoes the earlier step too", (t) => {
  const home = tempHome(t);
  const dir = copyOf(home);
  const file = join(dir, "roundbook.db");
  const blocked = new DatabaseSync(file);
  // The last step adds this table, so it cannot run on a file that already has one.
  blocked.exec("CREATE TABLE design_parts (x TEXT)");
  blocked.close();
  const bytes = readFileSync(file);

  assert.throws(() => new Workspace(home, "default"), /already exists/);
  assert.deepEqual(readFileSync(file), bytes);
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 1);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'company_roles'").get()!.n, 0);
  db.close();
});

test("opening a workspace saved at a later version is refused and leaves the file and its folder as they were", (t) => {
  const home = tempHome(t);
  const first = new Workspace(home, "default");
  const file = first.path;
  first.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  first.close();
  const bytes = readFileSync(file);
  const before = readdirSync(first.dir).sort();

  assert.throws(() => new Workspace(home, "default"), /newer version of Roundbook/);
  assert.deepEqual(readFileSync(file), bytes);
  assert.deepEqual(readdirSync(first.dir).sort(), before);
});

const V2_SQL = fileURLToPath(new URL("./fixtures/workspace-v2.sql", import.meta.url));
// The version 2 tables are skipped on a version 1 file. The catalog version is left out of meta
// because opening a workspace may refresh the public catalog.
const PRIVATE_TABLES = [...COUNTED, "company_roles", "company_questions", "processes", "prompts", "sources"];
const present = (db: DatabaseSync) => PRIVATE_TABLES.filter((t) => db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t));
const countsV2 = (db: DatabaseSync): Record<string, number> => ({
  ...counts(db),
  ...Object.fromEntries(present(db).map((t) => [t, (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n])),
  settings: (db.prepare("SELECT count(*) AS n FROM meta WHERE key NOT LIKE 'catalog%'").get() as { n: number }).n,
});
const rowsV2 = (db: DatabaseSync) => [
  ...present(db).map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()),
  privateRows(db),
  db.prepare("SELECT * FROM meta WHERE key NOT LIKE 'catalog%' ORDER BY key").all(),
];
const privateRows = (db: DatabaseSync) => db.prepare("SELECT id, origin, prompt, roles, topics, stages, companies, source, license, retired, created_at FROM questions WHERE origin = 'private' ORDER BY id").all();
/** The version 2 rows as they should read after upgrading: each job gains an empty picked round and nothing else changes. */
const upgradedRows = (db: DatabaseSync) => rowsV2(db).map((table) => table.map((row) => {
  const { at_round, ...rest } = row as Record<string, unknown>;
  assert.equal(at_round ?? null, null);
  return Object.assign(Object.create(null), rest) as typeof row;
}));
const noGoal = (db: DatabaseSync) => (db.prepare("SELECT (SELECT count(*) FROM goal) + (SELECT count(*) FROM goal_targets) + (SELECT count(*) FROM goal_steps) AS n").get() as { n: number }).n;
const version = (db: DatabaseSync) => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

function writeV2(path: string): void {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(V2_SQL, "utf8"));
  db.close();
}

test("a version 2 workspace is copied, then upgraded to the current version with every row unchanged and no goal", (t) => {
  const reference = join(tempHome(t), "v2.db");
  writeV2(reference);
  const old = new DatabaseSync(reference, { readOnly: true });
  const before = countsV2(old);
  const rows = rowsV2(old);
  old.close();
  assert.equal(before.company_roles, 4);
  assert.ok(before.company_questions! > 0);

  const home = tempHome(t);
  const dir = join(home, "profiles", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeV2(join(dir, "roundbook.db"));
  const workspace = new Workspace(home, "default");
  t.after(() => workspace.close());

  assert.equal(version(workspace.db), SCHEMA_VERSION);
  assert.deepEqual(countsV2(workspace.db), before);
  assert.deepEqual(upgradedRows(workspace.db), rows);
  assert.equal((workspace.db.prepare("SELECT count(*) AS n FROM goal").get() as { n: number }).n, 0);
  assert.deepEqual(workspace.db.prepare("PRAGMA foreign_key_check").all(), []);
  const kept = readdirSync(dir).filter((name) => name.startsWith("before-upgrade-v2-"));
  assert.equal(kept.length, 1);
  const copy = new DatabaseSync(join(dir, kept[0]!), { readOnly: true });
  assert.equal(version(copy), 2);
  assert.deepEqual(rowsV2(copy), rows);
  copy.close();
});

test("restoring a version 2 backup upgrades it to the current version and keeps every count", async (t) => {
  const app = await startApp(t);
  const file = join(tempHome(t), "v2.db");
  writeV2(file);
  const old = new DatabaseSync(file, { readOnly: true });
  const before = countsV2(old);
  const rows = rowsV2(old);
  old.close();
  const response = await app.raw("POST", "/api/restore", { body: new Uint8Array(readFileSync(file)) });
  assert.equal(response.status, 200);
  assert.equal(version(app.workspace.db), SCHEMA_VERSION);
  assert.deepEqual(countsV2(app.workspace.db), before);
  assert.deepEqual(upgradedRows(app.workspace.db), rows);
  const kept = readdirSync(app.workspace.dir).filter((name) => name.startsWith("before-upgrade-v2-"));
  const copy = new DatabaseSync(join(app.workspace.dir, kept[0]!), { readOnly: true });
  assert.equal(version(copy), 2);
  assert.deepEqual(rowsV2(copy), rows);
  copy.close();
  assert.deepEqual(await app.api("GET", "/api/goal"), { goal: null });
  assert.equal(readdirSync(app.workspace.dir).filter((name) => name.startsWith("before-upgrade-v2-")).length, 1);
});

test("a version 2 upgrade that fails after its first table was written leaves the file at version 2", (t) => {
  const home = tempHome(t);
  const dir = join(home, "profiles", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "roundbook.db");
  writeV2(file);
  const broken = new DatabaseSync(file);
  broken.exec("CREATE TABLE goal_targets (x TEXT)");
  broken.close();

  assert.throws(() => new Workspace(home, "default"), /already exists/);
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(version(db), 2);
  assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'goal'").get()!.n, 0);
  db.close();
});

// A real version 4 workspace, written by the version 4 code: two jobs, a design
// question's answer and drawing, a job note, a behavioral answer and a goal.
const V4_SQL = fileURLToPath(new URL("./fixtures/workspace-v4.sql", import.meta.url));

function writeV4(path: string): void {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(V4_SQL, "utf8"));
  db.close();
}

/** Every saved row. The public catalog and its version are left out: opening may refresh them. */
function everyRow(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('questions', 'meta') ORDER BY name").all().map((r) => r.name as string);
  const rows = Object.fromEntries(names.map((name) => [name, db.prepare(`SELECT * FROM ${name} ORDER BY rowid`).all()]));
  db.close();
  return rows;
}

test("a version 4 workspace keeps its design answer and drawing exactly, with a copy made first", (t) => {
  const home = tempHome(t);
  const dir = join(home, "profiles", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "roundbook.db");
  writeV4(file);
  const before = everyRow(file);
  assert.equal(before.answers!.length, 2);
  assert.equal(before.diagrams!.length, 1);

  new Workspace(home, "default").close();

  const { design_parts: added, company_research: research, company_research_holds: holds, goal, behavioral_categories, stage_prep, role_checks, application_changes, ...kept } = everyRow(file);
  assert.deepEqual([behavioral_categories, stage_prep, role_checks, application_changes], [[], [], [], []]);
  const { goal: savedGoal, ...others } = before;
  assert.deepEqual(kept, others);
  // The goal was set on Dec 16 with an offer date 75 days on, so version 6 showed its steps every 15 days.
  assert.equal(savedGoal!.length, 1);
  assert.deepEqual({ ...goal![0] }, {
    id: 1, set_on: "2026-12-16", timing: "start", offer_by: "2027-03-01", start_by: "2027-04-01",
    research_by: "2026-12-31", apply_by: "2027-01-15", practice_by: "2027-01-30", interview_by: "2027-02-14", reached_on: null,
  });
  assert.deepEqual(added, []);
  assert.deepEqual(research, []);
  assert.deepEqual(holds, []);
  const copy = readdirSync(dir).filter((name) => name.startsWith("before-upgrade-v4-"));
  assert.equal(copy.length, 1);
  assert.deepEqual(everyRow(join(dir, copy[0]!)), before);
});

test("restoring a version 4 backup upgrades it and keeps its design answer and drawing", async (t) => {
  const app = await startApp(t);
  const file = join(tempHome(t), "v4.db");
  writeV4(file);
  const before = everyRow(file);
  assert.equal((await app.raw("POST", "/api/restore", { body: new Uint8Array(readFileSync(file)) })).status, 200);
  assert.equal(version(app.workspace.db), SCHEMA_VERSION);
  const detail = await app.api<QuestionDetail>("GET", "/api/questions/design-webhook-delivery");
  assert.match(detail.answer, /^Accept events through an API and store them\./);
  assert.deepEqual(detail.drawings, { architecture: true, flow: false });
  assert.deepEqual(app.workspace.db.prepare("SELECT * FROM diagrams").all(), before.diagrams);
});

test("a version 4 upgrade that fails leaves the file at version 4", (t) => {
  const home = tempHome(t);
  const dir = join(home, "profiles", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "roundbook.db");
  writeV4(file);
  const broken = new DatabaseSync(file);
  broken.exec("CREATE TABLE design_parts (x TEXT)");
  broken.close();

  assert.throws(() => new Workspace(home, "default"), /already exists/);
  const db = new DatabaseSync(file, { readOnly: true });
  assert.equal(version(db), 4);
  db.close();
});

// Intent: INR-11's approved spec: every saved goal becomes a start-date goal with its own start date; the offer
// date is kept and never shown or used as another date; no step date moves; on opening and on restore.
const V6_DATES = {
  research: { date: "2027-01-12", edited: true }, apply: { date: "2027-01-24", edited: true },
  practice: { date: "2027-02-10", edited: true }, interview: { date: "2027-03-01", edited: true },
  offer: { date: null, edited: false }, start: { date: "2027-04-18", edited: true },
};

function writeV6(path: string, reachedOn: string | null): void {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(V6_SQL, "utf8"));
  db.prepare("UPDATE goal SET reached_on = ?").run(reachedOn);
  db.close();
}

async function assertUpgradedV6(app: Awaited<ReturnType<typeof startApp>>, before: ReturnType<typeof everyRow>, reachedOn: string | null) {
  assert.equal(version(app.workspace.db), SCHEMA_VERSION);
  const { goal } = await app.api<{ goal: GoalDetail }>("GET", "/api/goal");
  assert.deepEqual([goal.timing, goal.setOn, goal.startBy, goal.reachedOn], ["start", "2026-12-19", "2027-04-18", reachedOn]);
  assert.deepEqual(goal.dates, V6_DATES);
  assert.equal("offerBy" in goal, false);
  assert.deepEqual(goal.targets.map((x) => [x.company, x.role]), [["Alder Labs", "Backend Engineer"], ["Finch Works", "Product Designer"]]);
  assert.deepEqual(goal.ownSteps.map((x) => [x.text, x.step, x.due, x.doneOn]), [
    ["Ask a former teammate for a referral", "apply", "2027-01-05", "2026-12-19"],
    ["Compare the offers with a friend", "offer", "2027-03-19", null],
    ["Book a mock interview", "interview", "2027-03-01", null],
  ]);
  assert.equal((app.workspace.db.prepare("SELECT offer_by FROM goal").get() as { offer_by: string }).offer_by, "2027-03-19");
  assert.deepEqual(app.workspace.db.prepare("SELECT * FROM goal_targets ORDER BY rowid").all(), before.goal_targets);
  assert.deepEqual(app.workspace.db.prepare("SELECT * FROM goal_steps ORDER BY rowid").all(), before.goal_steps);
  assert.deepEqual(app.workspace.db.prepare("PRAGMA foreign_key_check").all(), []);
  const copy = readdirSync(app.workspace.dir).filter((name) => name.startsWith("before-upgrade-v6-"));
  assert.equal(copy.length, 1);
  assert.deepEqual(everyRow(join(app.workspace.dir, copy[0]!)), before);
}

for (const reachedOn of [null, "2026-12-19"]) {
  const which = reachedOn ? "a reached version 6 goal" : "a version 6 goal";

  test(`${which} keeps every date and its offer date when the workspace is opened`, async (t) => {
    const home = tempHome(t);
    const dir = join(home, "profiles", "default");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, "roundbook.db");
    writeV6(file, reachedOn);
    const before = everyRow(file);
    await assertUpgradedV6(await startApp(t, { home }), before, reachedOn);
  });

  test(`${which} keeps every date and its offer date when a backup is restored`, async (t) => {
    const app = await startApp(t);
    const file = join(tempHome(t), "v6.db");
    writeV6(file, reachedOn);
    const before = everyRow(file);
    assert.equal((await app.raw("POST", "/api/restore", { body: new Uint8Array(readFileSync(file)) })).status, 200);
    await assertUpgradedV6(app, before, reachedOn);
  });
}
