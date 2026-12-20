import { randomUUID } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { addDays, daysBetween } from "../shared/goal.ts";
import { legacyQuestionType } from "../shared/types.ts";

// "RBOK": marks a file as a Roundbook workspace, so a restore can refuse any other database.
export const APPLICATION_ID = 0x52424f4b;
export const SCHEMA_VERSION = 8;

// One open goal at most. A step date left null is a suggestion that follows start_by; a saved one stays put.
// Anytime keeps any saved dates. offer_by is what a goal saved before version 7 held: kept for the upgrade and
// its preservation check, and never a deadline.
const goalTable = (name: string) => `
CREATE TABLE ${name} (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  set_on TEXT NOT NULL,
  timing TEXT NOT NULL CHECK (timing IN ('anytime', 'start')),
  offer_by TEXT,
  start_by TEXT,
  research_by TEXT,
  apply_by TEXT,
  practice_by TEXT,
  interview_by TEXT,
  reached_on TEXT,
  CHECK (timing = 'anytime' OR start_by IS NOT NULL)
) STRICT;`;

const ownStepTable = (name: string) => `
CREATE TABLE ${name} (
  id TEXT PRIMARY KEY,
  goal_id INTEGER NOT NULL DEFAULT 1 REFERENCES goal(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  text TEXT NOT NULL,
  step TEXT NOT NULL CHECK (step IN ('research', 'apply', 'practice', 'interview', 'offer', 'start')),
  due TEXT,
  done_on TEXT
) STRICT;`;

const GOAL_TABLES = `
${goalTable("goal")}
-- A target is a company's role. Deleting a role or company deletes its target row here; deleting the goal or a target deletes only goal rows.
CREATE TABLE goal_targets (
  role_id TEXT PRIMARY KEY REFERENCES company_roles(id) ON DELETE CASCADE,
  goal_id INTEGER NOT NULL DEFAULT 1 REFERENCES goal(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL
) STRICT;

${ownStepTable("goal_steps")}`;

const RESEARCH_HOLDS = `
CREATE TABLE company_research_holds (
  company_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  PRIMARY KEY (company_id, question_id),
  FOREIGN KEY (company_id, question_id) REFERENCES company_questions(company_id, question_id) ON DELETE CASCADE
) STRICT;`;

const RESEARCH_TABLES = `
CREATE TABLE company_research (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  identity TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('value', 'reference', 'question')),
  data TEXT NOT NULL,
  question_id TEXT REFERENCES questions(id) ON DELETE SET NULL,
  UNIQUE (company_id, identity)
) STRICT;`;

// A system design question's steps, one row for each part that holds something. "flow-diagram" is the data flow's
// Excalidraw scene; the architecture drawing stays in diagrams.
const DESIGN_TABLES = `
CREATE TABLE design_parts (
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  part TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (question_id, part)
) STRICT;`;

/** SQL for whether question `q` holds written work: its answer or any design step. */
export const HAS_ANSWER = `(EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.body != '')
  OR EXISTS (SELECT 1 FROM design_parts p WHERE p.question_id = q.id AND p.part != 'flow-diagram'))`;
/** SQL for whether question `q` holds a drawing. */
export const HAS_DIAGRAM = `(EXISTS (SELECT 1 FROM diagrams d WHERE d.question_id = q.id)
  OR EXISTS (SELECT 1 FROM design_parts p WHERE p.question_id = q.id AND p.part = 'flow-diagram'))`;

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL,
  culture TEXT NOT NULL DEFAULT ''
) STRICT;

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL CHECK (origin IN ('catalog', 'private')),
  type TEXT NOT NULL DEFAULT 'unclassified' CHECK (type IN ('behavioral', 'system-design', 'coding', 'ai-coding', 'unclassified')),
  prompt TEXT NOT NULL,
  roles TEXT NOT NULL,
  topics TEXT NOT NULL,
  stages TEXT NOT NULL,
  companies TEXT NOT NULL DEFAULT '[]',
  source TEXT,
  license TEXT,
  retired INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE answers (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE diagrams (
  question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
  scene TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- A process is a company's list of rounds. Several roles may point at one process.
CREATE TABLE processes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  prepared INTEGER NOT NULL DEFAULT 0 CHECK (prepared IN (0, 1))
) STRICT;

CREATE TABLE company_roles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  process_id TEXT NOT NULL REFERENCES processes(id),
  UNIQUE (company_id, name)
) STRICT;

-- A question that belongs to a company whether or not any round holds it.
CREATE TABLE company_questions (
  company_id TEXT NOT NULL REFERENCES companies(id),
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  practiced_at TEXT,
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (company_id, question_id)
) STRICT;

CREATE TABLE process_rounds (
  id TEXT PRIMARY KEY,
  process_id TEXT NOT NULL REFERENCES processes(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own'))
) STRICT;

CREATE TABLE process_round_questions (
  process_round_id TEXT NOT NULL REFERENCES process_rounds(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  PRIMARY KEY (process_round_id, question_id)
) STRICT;

CREATE TABLE postings (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  external_id TEXT,
  url TEXT,
  company TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  remote INTEGER NOT NULL,
  description TEXT NOT NULL,
  posted_at TEXT,
  first_seen_at TEXT NOT NULL,
  last_checked_at TEXT NOT NULL,
  availability TEXT NOT NULL CHECK (availability IN ('open', 'closed', 'unverified')),
  triage TEXT NOT NULL CHECK (triage IN ('new', 'reviewing', 'interested', 'dismissed')),
  search_id TEXT
) STRICT;
CREATE UNIQUE INDEX postings_by_source ON postings (source, external_id) WHERE external_id IS NOT NULL;
CREATE UNIQUE INDEX postings_by_url ON postings (url) WHERE url IS NOT NULL;

CREATE TABLE positions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  posting_id TEXT UNIQUE REFERENCES postings(id),
  title TEXT NOT NULL,
  role TEXT NOT NULL,
  location TEXT NOT NULL,
  url TEXT,
  description TEXT NOT NULL,
  status TEXT NOT NULL,
  /** The round the person says the job is at, used only while no round has a result. */
  at_round TEXT REFERENCES rounds(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE status_events (
  id INTEGER PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;

CREATE TABLE rounds (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own')),
  result TEXT CHECK (result IN ('passed', 'ended')),
  result_on TEXT
) STRICT;

CREATE TABLE round_questions (
  round_id TEXT NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  practiced_at TEXT,
  PRIMARY KEY (round_id, question_id)
) STRICT;

CREATE TABLE position_notes (
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (position_id, question_id)
) STRICT;

CREATE TABLE practice_log (
  id INTEGER PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  company TEXT NOT NULL,
  round TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;

CREATE TABLE files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE resumes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('general', 'tailored')),
  position_id TEXT UNIQUE REFERENCES positions(id),
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE resume_versions (
  id TEXT PRIMARY KEY,
  resume_id TEXT NOT NULL REFERENCES resumes(id),
  number INTEGER NOT NULL,
  body TEXT NOT NULL,
  parent_id TEXT REFERENCES resume_versions(id),
  file_id TEXT REFERENCES files(id),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (resume_id, number)
) STRICT;

CREATE TABLE criteria (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  ord INTEGER NOT NULL,
  name TEXT NOT NULL,
  detail TEXT NOT NULL,
  weight INTEGER NOT NULL CHECK (weight BETWEEN 1 AND 10)
) STRICT;

CREATE TABLE match_reviews (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  resume_version_id TEXT NOT NULL REFERENCES resume_versions(id),
  method TEXT NOT NULL CHECK (method IN ('manual', 'local-ai')),
  model TEXT,
  prompt TEXT,
  description TEXT NOT NULL,
  results TEXT NOT NULL,
  points INTEGER NOT NULL,
  out_of INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE submissions (
  id TEXT PRIMARY KEY,
  position_id TEXT NOT NULL REFERENCES positions(id),
  resume_version_id TEXT REFERENCES resume_versions(id),
  file_id TEXT NOT NULL REFERENCES files(id),
  submitted_on TEXT NOT NULL,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE prompts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('match', 'edit')),
  name TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;

CREATE TABLE sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  custom INTEGER NOT NULL,
  enabled INTEGER NOT NULL
) STRICT;

-- A saved résumé version and a stored document never change: match reviews and
-- submission records point at them as the exact text or bytes that were used.
CREATE TRIGGER resume_versions_frozen BEFORE UPDATE ON resume_versions
BEGIN SELECT RAISE(ABORT, 'A saved résumé version cannot be changed'); END;
CREATE TRIGGER files_frozen BEFORE UPDATE ON files
BEGIN SELECT RAISE(ABORT, 'A stored document cannot be changed'); END;
CREATE TRIGGER submissions_frozen BEFORE UPDATE ON submissions
BEGIN SELECT RAISE(ABORT, 'A submission record cannot be changed'); END;
`;

const PROMPTS: [kind: string, name: string, body: string][] = [
  ["match", "Strict evidence", "Award points only for work the résumé describes directly. A listed skill with no example earns at most half of the points."],
  ["match", "Transferable experience", "Accept closely related work as partial evidence, and say in the gap what is still missing."],
  ["edit", "Lead with the closest experience", "Reorder and tighten the wording so the experience closest to this posting comes first. Keep every fact unchanged."],
  ["edit", "Shorter, stronger bullets", "Make each bullet one line that starts with a verb and states the outcome already written there."],
  ["edit", "Match the posting's vocabulary", "Where the résumé and the posting describe the same thing in different words, use the posting's words."],
];

/** Applies connection settings, creates the tables in a new file and upgrades an older one. */
export function openDatabase(db: DatabaseSync): void {
  openCore(db);
  // Additive side tables keep older clients able to open the same workspace.
  db.exec(`
    CREATE TABLE IF NOT EXISTS behavioral_categories (
      question_id TEXT PRIMARY KEY REFERENCES questions(id) ON DELETE CASCADE,
      category TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS stage_prep (
      id TEXT PRIMARY KEY REFERENCES process_rounds(id) ON DELETE CASCADE,
      parallel TEXT NOT NULL, done INTEGER NOT NULL, minutes INTEGER NOT NULL, notes TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS role_checks (
      id TEXT PRIMARY KEY REFERENCES company_roles(id) ON DELETE CASCADE,
      excerpt TEXT NOT NULL, feedback TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS application_changes (
      id INTEGER PRIMARY KEY, position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
      at TEXT NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL, due TEXT NOT NULL
    ) STRICT;
  `);
}

function openCore(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;");
  const { user_version: version } = get<{ user_version: number }>(db, "PRAGMA user_version")!;
  if (version > SCHEMA_VERSION) {
    throw new Error("This workspace was saved by a newer version of Roundbook. Update Roundbook, then open it again.");
  }
  if (version === SCHEMA_VERSION) return;
  if (version > 0) {
    upgrade(db, version);
    return;
  }
  tx(db, () => {
    db.exec(SCHEMA);
    db.exec(GOAL_TABLES);
    db.exec(DESIGN_TABLES);
    db.exec(RESEARCH_TABLES);
    db.exec(RESEARCH_HOLDS);
    for (const [kind, name, body] of PROMPTS) {
      run(db, "INSERT INTO prompts (id, kind, name, body) VALUES (?, ?, ?, ?)", newId(), kind, name, body);
    }
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${SCHEMA_VERSION};`);
  });
}

/** Each entry upgrades a workspace saved at that version to the next one. */
const UPGRADES: Record<number, (db: DatabaseSync) => void> = { 1: upgradeFrom1, 2: upgradeFrom2, 3: upgradeFrom3, 4: upgradeFrom4, 5: upgradeFrom5, 6: upgradeFrom6, 7: upgradeFrom7 };

function upgradeFrom7(db: DatabaseSync): void {
  db.exec("ALTER TABLE questions ADD COLUMN type TEXT NOT NULL DEFAULT 'unclassified' CHECK (type IN ('behavioral', 'system-design', 'coding', 'ai-coding', 'unclassified'))");
  for (const row of all<{ id: string; stages: string }>(db, "SELECT id, stages FROM questions")) {
    run(db, "UPDATE questions SET type = ? WHERE id = ?", legacyQuestionType(JSON.parse(row.stages)), row.id);
  }
  db.exec("PRAGMA user_version = 8");
}

function upgradeFrom5(db: DatabaseSync): void {
  db.exec(RESEARCH_TABLES);
  db.exec(RESEARCH_HOLDS);
  db.exec("PRAGMA user_version = 6");
}

/** The step dates version 6 showed for those a person had not set: one to four fifths of the way to the offer date. */
export function version6Dates(setOn: string, offerBy: string) {
  const span = daysBetween(setOn, offerBy);
  const date = (part: number) => addDays(setOn, Math.round((part * span) / 5));
  return { research_by: date(1), apply_by: date(2), practice_by: date(3), interview_by: date(4) };
}

/**
 * Version 6 to 7: a goal can be for any time, so its dates and an own step's date may be empty. SQLite
 * cannot drop NOT NULL, so both tables are rebuilt; foreign keys are off, so dropping goal deletes no target.
 * A saved goal keeps its start date, and its suggested step dates are written down as its own, because
 * suggestions are now counted to the start date and would otherwise move.
 */
function upgradeFrom6(db: DatabaseSync): void {
  db.exec(`${goalTable("goal_v7")}
    INSERT INTO goal_v7 (id, set_on, timing, offer_by, start_by, research_by, apply_by, practice_by, interview_by, reached_on)
      SELECT id, set_on, 'start', offer_by, start_by, research_by, apply_by, practice_by, interview_by, reached_on FROM goal;
    DROP TABLE goal;
    ALTER TABLE goal_v7 RENAME TO goal;
    ${ownStepTable("goal_steps_v7")}
    INSERT INTO goal_steps_v7 (id, goal_id, ord, text, step, due, done_on) SELECT id, goal_id, ord, text, step, due, done_on FROM goal_steps;
    DROP TABLE goal_steps;
    ALTER TABLE goal_steps_v7 RENAME TO goal_steps;
  `);
  const goal = get<{ set_on: string; offer_by: string | null }>(db, "SELECT set_on, offer_by FROM goal");
  if (goal?.offer_by) {
    for (const [column, date] of Object.entries(version6Dates(goal.set_on, goal.offer_by))) {
      run(db, `UPDATE goal SET ${column} = coalesce(${column}, ?)`, date);
    }
  }
  db.exec("PRAGMA user_version = 7");
}

/**
 * Runs the steps one version at a time inside one transaction, so a failure in a
 * later step undoes the earlier ones and leaves the file as it was. Foreign keys
 * are off around it because the version 1 step rebuilds the process table, and
 * dropping the old table would otherwise delete every round that points at it.
 * SQLite ignores that setting inside a transaction.
 */
function upgrade(db: DatabaseSync, from: number): void {
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    tx(db, () => {
      for (let version = from; version < SCHEMA_VERSION; version++) {
        const step = UPGRADES[version];
        if (!step) throw new Error("This workspace is too old to open. Restore it from a backup made by Roundbook.");
        step(db);
      }
    });
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

/** Version 1 to 2: moves each process's role to the company and gathers each company's questions. */
function upgradeFrom1(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE companies ADD COLUMN culture TEXT NOT NULL DEFAULT '';
    ALTER TABLE rounds ADD COLUMN result TEXT CHECK (result IN ('passed', 'ended'));
    ALTER TABLE rounds ADD COLUMN result_on TEXT;
    CREATE TABLE processes_v2 (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      prepared INTEGER NOT NULL DEFAULT 0 CHECK (prepared IN (0, 1))
    ) STRICT;
    CREATE TABLE company_roles (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      name TEXT NOT NULL,
      process_id TEXT NOT NULL REFERENCES processes(id),
      UNIQUE (company_id, name)
    ) STRICT;
    CREATE TABLE company_questions (
      company_id TEXT NOT NULL REFERENCES companies(id),
      question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      ord INTEGER NOT NULL,
      practiced_at TEXT,
      note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (company_id, question_id)
    ) STRICT;
    -- A process that existed before counts as prepared, so nothing is treated as a guess.
    INSERT INTO processes_v2 (id, company_id, prepared) SELECT id, company_id, 1 FROM processes;
  `);
  for (const { id, company_id, role } of all<{ id: string; company_id: string; role: string }>(db, "SELECT id, company_id, role FROM processes ORDER BY rowid")) {
    run(db, "INSERT INTO company_roles (id, company_id, name, process_id) VALUES (?, ?, ?, ?)", newId(), company_id, role, id);
  }
  const counts = new Map<string, number>();
  for (const row of all<{ company_id: string; question_id: string }>(
    db,
    `SELECT p.company_id, q.question_id FROM process_round_questions q JOIN process_rounds r ON r.id = q.process_round_id
     JOIN processes p ON p.id = r.process_id ORDER BY p.rowid, r.ord, q.ord`,
  )) {
    const ord = counts.get(row.company_id) ?? 0;
    if (run(db, "INSERT OR IGNORE INTO company_questions (company_id, question_id, ord) VALUES (?, ?, ?)", row.company_id, row.question_id, ord) === 1) {
      counts.set(row.company_id, ord + 1);
    }
  }
  db.exec("DROP TABLE processes; ALTER TABLE processes_v2 RENAME TO processes;");
  if (get(db, "PRAGMA foreign_key_check")) throw new Error("The workspace could not be upgraded because its saved data is inconsistent. It was left as it was.");
  db.exec("PRAGMA user_version = 2");
}

/** Version 2 to 3: adds the job goal, which starts empty. */
function upgradeFrom2(db: DatabaseSync): void {
  db.exec(GOAL_TABLES);
  db.exec("PRAGMA user_version = 3");
}

/** Version 3 to 4: adds the round a person picked for a job already interviewing. */
function upgradeFrom3(db: DatabaseSync): void {
  db.exec("ALTER TABLE positions ADD COLUMN at_round TEXT REFERENCES rounds(id) ON DELETE SET NULL; PRAGMA user_version = 4");
}

/**
 * Marks a job as edited. The time moves forward by at least a millisecond on every
 * call, so two edits never leave the same value; a client holding an older value
 * can tell something changed.
 */
export function touchPosition(db: DatabaseSync, positionId: string): void {
  const current = get<{ updated_at: string }>(db, "SELECT updated_at FROM positions WHERE id = ?", positionId)?.updated_at;
  const at = new Date();
  const last = current ? Date.parse(current) : Number.NEGATIVE_INFINITY;
  const next = at.getTime() > last ? at : new Date(last + 1);
  run(db, "UPDATE positions SET updated_at = ? WHERE id = ?", next.toISOString(), positionId);
}

/** Version 4 to 5: adds the design steps, which start empty. Answers and drawings are not touched. */
function upgradeFrom4(db: DatabaseSync): void {
  db.exec(DESIGN_TABLES);
  db.exec("PRAGMA user_version = 5");
}

export const newId = (): string => randomUUID();
export const now = (): string => new Date().toISOString();

export function all<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function get<T>(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function run(db: DatabaseSync, sql: string, ...params: SQLInputValue[]): number {
  return Number(db.prepare(sql).run(...params).changes);
}

export function tx<T>(db: DatabaseSync, work: () => T): T {
  if (db.isTransaction) return work();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function getMeta(db: DatabaseSync, key: string): string | undefined {
  return get<{ value: string }>(db, "SELECT value FROM meta WHERE key = ?", key)?.value;
}

export function setMeta(db: DatabaseSync, key: string, value: string): void {
  run(db, "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", key, value);
}
