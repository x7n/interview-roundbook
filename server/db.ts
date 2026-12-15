import { randomUUID } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";

// "RBOK": marks a file as a Roundbook workspace, so a restore can refuse any other database.
export const APPLICATION_ID = 0x52424f4b;
export const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;

CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  origin TEXT NOT NULL CHECK (origin IN ('catalog', 'private')),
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

CREATE TABLE processes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL,
  UNIQUE (company_id, role)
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
  origin TEXT NOT NULL CHECK (origin IN ('employer', 'suggested', 'own'))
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

/** Applies connection settings and creates the tables in a new file. */
export function openDatabase(db: DatabaseSync): void {
  db.exec("PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF;");
  const { user_version: version } = get<{ user_version: number }>(db, "PRAGMA user_version")!;
  if (version > SCHEMA_VERSION) {
    throw new Error("This workspace was saved by a newer version of Roundbook. Update Roundbook, then open it again.");
  }
  if (version > 0) return;
  tx(db, () => {
    db.exec(SCHEMA);
    for (const [kind, name, body] of PROMPTS) {
      run(db, "INSERT INTO prompts (id, kind, name, body) VALUES (?, ?, ?, ?)", newId(), kind, name, body);
    }
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}; PRAGMA user_version = ${SCHEMA_VERSION};`);
  });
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
