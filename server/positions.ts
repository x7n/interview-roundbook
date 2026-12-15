import type { DatabaseSync } from "node:sqlite";
import {
  ANY_ROLE, STAGES, STATUSES,
  type BoardRow, type Criterion, type MatchReview, type PositionDetail, type Round, type RoundOrigin, type RoundQuestion,
  type Stage, type Status, type StepState, type Submission,
} from "../shared/types.ts";
import { roleFromTitle, templateFor } from "../shared/roles.ts";
import { all, get, newId, now, run, tx } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { postingRow } from "./discovery/search.ts";
import { employerRounds, stageForRound } from "./discovery/text.ts";
import { versionLabel, versionSummaries } from "./resumes.ts";

interface PositionRow {
  id: string;
  company_id: string;
  company: string;
  posting_id: string | null;
  title: string;
  role: string;
  location: string;
  url: string | null;
  description: string;
  status: Status;
  created_at: string;
  updated_at: string;
}

interface NewRound {
  name: string;
  stage: Stage;
  origin: RoundOrigin;
  questions: string[];
}

const POSITIONS = "SELECT p.*, c.name AS company FROM positions p JOIN companies c ON c.id = p.company_id";

export function positionRow(db: DatabaseSync, id: string): PositionRow {
  const row = get<PositionRow>(db, `${POSITIONS} WHERE p.id = ?`, id);
  if (!row) throw notFound("This position");
  return row;
}

export function touch(db: DatabaseSync, positionId: string): void {
  run(db, "UPDATE positions SET updated_at = ? WHERE id = ?", now(), positionId);
}

export function checkStage(value: string): Stage {
  if (!Object.hasOwn(STAGES, value)) throw new AppError(400, "Choose one of the listed interview stages.");
  return value as Stage;
}

/**
 * Questions for a new round: ones this person has already prepared come first,
 * then ones written for the role, then ones that suit any role.
 */
function suggestQuestions(db: DatabaseSync, stage: Stage, role: string, taken: Set<string>): string[] {
  const rows = all<{ id: string; roles: string; prepared: number }>(
    db,
    `SELECT q.id, q.roles, EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.body != '')
         OR EXISTS (SELECT 1 FROM diagrams d WHERE d.question_id = q.id)
         OR EXISTS (SELECT 1 FROM round_questions r WHERE r.question_id = q.id) AS prepared
     FROM questions q, json_each(q.stages) s WHERE s.value = ? AND q.retired = 0 ORDER BY q.rowid`,
    stage,
  );
  const ranked = rows
    .map(({ id, roles, prepared }) => {
      const fits = (JSON.parse(roles) as string[]).includes(role) ? 2 : (JSON.parse(roles) as string[]).includes(ANY_ROLE) ? 1 : 0;
      return { id, fits, rank: prepared * 4 + fits };
    })
    .filter((q) => q.fits > 0 && !taken.has(q.id))
    .sort((a, b) => b.rank - a.rank);
  const chosen = ranked.slice(0, 3).map((q) => q.id);
  for (const id of chosen) taken.add(id);
  return chosen;
}

function plannedRounds(db: DatabaseSync, role: string, description: string): NewRound[] {
  const named = employerRounds(description);
  const rounds = named.length > 0
    ? named.map((name) => ({ name, stage: stageForRound(name), origin: "employer" as const }))
    : templateFor(role).map((round) => ({ ...round, origin: "suggested" as const }));
  const taken = new Set<string>();
  return rounds.map((round) => ({ ...round, questions: suggestQuestions(db, round.stage, role, taken) }));
}

function savedProcess(db: DatabaseSync, companyId: string, role: string): { id: string; rounds: NewRound[] } | null {
  const process = get<{ id: string }>(db, "SELECT id FROM processes WHERE company_id = ? AND role = ?", companyId, role);
  if (!process) return null;
  const rounds = all<{ id: string; name: string; stage: Stage; origin: RoundOrigin }>(
    db, "SELECT id, name, stage, origin FROM process_rounds WHERE process_id = ? ORDER BY ord", process.id,
  ).map(({ id, ...round }) => ({
    ...round,
    questions: all<{ question_id: string }>(db, "SELECT question_id FROM process_round_questions WHERE process_round_id = ? ORDER BY ord", id).map((q) => q.question_id),
  }));
  return { id: process.id, rounds };
}

function writeProcess(db: DatabaseSync, companyId: string, role: string, rounds: NewRound[]): void {
  run(db, "DELETE FROM processes WHERE company_id = ? AND role = ?", companyId, role);
  const processId = newId();
  run(db, "INSERT INTO processes (id, company_id, role) VALUES (?, ?, ?)", processId, companyId, role);
  rounds.forEach((round, ord) => {
    const id = newId();
    run(db, "INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES (?, ?, ?, ?, ?, ?)", id, processId, ord, round.name, round.stage, round.origin);
    round.questions.forEach((questionId, index) => {
      run(db, "INSERT INTO process_round_questions (process_round_id, question_id, ord) VALUES (?, ?, ?)", id, questionId, index);
    });
  });
}

/** Marks a posting Interested: creates its position and, when needed, the company and its interview process. */
export function markInterested(db: DatabaseSync, postingId: string): string {
  return tx(db, () => {
    const posting = postingRow(db, postingId);
    const existing = get<{ id: string }>(db, "SELECT id FROM positions WHERE posting_id = ?", postingId);
    if (existing) return existing.id;

    let company = get<{ id: string }>(db, "SELECT id FROM companies WHERE name = ?", posting.company);
    if (!company) {
      company = { id: newId() };
      run(db, "INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)", company.id, posting.company, now());
    }
    const role = roleFromTitle(posting.title);
    const saved = savedProcess(db, company.id, role);
    const onlyGuesses = saved?.rounds.every((round) => round.origin === "suggested") ?? true;
    // Rounds the employer names replace a template guess, never a list that was confirmed or edited.
    const reuse = saved && !(onlyGuesses && employerRounds(posting.description).length > 0);
    const rounds = reuse ? saved.rounds : plannedRounds(db, role, posting.description);
    if (!reuse) writeProcess(db, company.id, role, rounds);

    const id = newId();
    const at = now();
    run(
      db,
      `INSERT INTO positions (id, company_id, posting_id, title, role, location, url, description, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Interested', ?, ?)`,
      id, company.id, postingId, posting.title, role, posting.location, posting.url, posting.description, at, at,
    );
    run(db, "INSERT INTO status_events (position_id, status, at) VALUES (?, 'Interested', ?)", id, at);
    run(db, "UPDATE postings SET triage = 'interested' WHERE id = ?", postingId);
    rounds.forEach((round, ord) => insertRound(db, id, ord, round));
    return id;
  });
}

function insertRound(db: DatabaseSync, positionId: string, ord: number, round: NewRound): string {
  const id = newId();
  run(db, "INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES (?, ?, ?, ?, ?, ?)", id, positionId, ord, round.name, round.stage, round.origin);
  round.questions.forEach((questionId, index) => {
    run(db, "INSERT INTO round_questions (round_id, question_id, ord) VALUES (?, ?, ?)", id, questionId, index);
  });
  return id;
}

/** Undoes marking Interested. A position with a submission on record is kept; it can be withdrawn instead. */
export function removePosition(db: DatabaseSync, id: string): void {
  tx(db, () => {
    const position = positionRow(db, id);
    if (get(db, "SELECT 1 FROM submissions WHERE position_id = ?", id)) {
      throw new AppError(409, "This position has a submission on record. Set its status to Withdrawn instead.");
    }
    run(db, "UPDATE resumes SET position_id = NULL WHERE position_id = ?", id);
    run(db, "DELETE FROM positions WHERE id = ?", id);
    if (position.posting_id) run(db, "UPDATE postings SET triage = 'dismissed' WHERE id = ?", position.posting_id);
  });
}

export function updatePosition(
  db: DatabaseSync, id: string, change: Partial<{ title: string; role: string; location: string; description: string; status: string }>,
): void {
  tx(db, () => {
    const position = positionRow(db, id);
    if (change.status !== undefined && change.status !== position.status) {
      if (!(STATUSES as readonly string[]).includes(change.status)) throw new AppError(400, "Choose one of the listed statuses.");
      run(db, "INSERT INTO status_events (position_id, status, at) VALUES (?, ?, ?)", id, change.status, now());
      run(db, "UPDATE positions SET status = ? WHERE id = ?", change.status, id);
    }
    for (const field of ["title", "role", "location", "description"] as const) {
      const value = change[field];
      if (value === undefined) continue;
      if (value === "" && (field === "title" || field === "role")) throw new AppError(400, `Enter a ${field}.`);
      run(db, `UPDATE positions SET ${field} = ? WHERE id = ?`, value, id);
    }
    touch(db, id);
  });
}

// Rounds

function roundRow(db: DatabaseSync, id: string): { id: string; position_id: string } {
  const row = get<{ id: string; position_id: string }>(db, "SELECT id, position_id FROM rounds WHERE id = ?", id);
  if (!row) throw notFound("This round");
  return row;
}

export function addRound(db: DatabaseSync, positionId: string, name: string, stage: Stage): string {
  return tx(db, () => {
    const { role } = positionRow(db, positionId);
    if (!name) throw new AppError(400, "Name the round.");
    const { last } = get<{ last: number }>(db, "SELECT coalesce(max(ord), -1) AS last FROM rounds WHERE position_id = ?", positionId)!;
    const taken = new Set(
      all<{ question_id: string }>(
        db, "SELECT q.question_id FROM round_questions q JOIN rounds r ON r.id = q.round_id WHERE r.position_id = ?", positionId,
      ).map((q) => q.question_id),
    );
    touch(db, positionId);
    return insertRound(db, positionId, last + 1, { name, stage, origin: "own", questions: suggestQuestions(db, stage, role, taken) });
  });
}

/** Any edit by the person makes the round their own, which also clears the "suggested" label. */
export function updateRound(db: DatabaseSync, id: string, change: { name?: string; stage?: Stage }): void {
  const round = roundRow(db, id);
  if (change.name === "") throw new AppError(400, "Name the round.");
  run(
    db, "UPDATE rounds SET name = coalesce(?, name), stage = coalesce(?, stage), origin = 'own' WHERE id = ?",
    change.name ?? null, change.stage ?? null, id,
  );
  touch(db, round.position_id);
}

export function removeRound(db: DatabaseSync, id: string): void {
  const round = roundRow(db, id);
  run(db, "DELETE FROM rounds WHERE id = ?", id);
  touch(db, round.position_id);
}

export function orderRounds(db: DatabaseSync, positionId: string, ids: string[]): void {
  tx(db, () => {
    const current = all<{ id: string }>(db, "SELECT id FROM rounds WHERE position_id = ?", positionId).map((round) => round.id);
    if (ids.length !== current.length || !current.every((id) => ids.includes(id))) {
      throw new AppError(409, "The rounds changed in another window. Reload and try again.");
    }
    ids.forEach((id, ord) => run(db, "UPDATE rounds SET ord = ? WHERE id = ?", ord, id));
    touch(db, positionId);
  });
}

/** Makes this position's rounds the starting point for the next opening with the same company and role. */
export function saveAsCompanyProcess(db: DatabaseSync, positionId: string): void {
  tx(db, () => {
    const position = positionRow(db, positionId);
    const rounds = readRounds(db, positionId).map(({ name, stage, origin, questions }) => ({ name, stage, origin, questions: questions.map((q) => q.id) }));
    writeProcess(db, position.company_id, position.role, rounds);
  });
}

export function linkQuestion(db: DatabaseSync, roundId: string, questionId: string): void {
  const round = roundRow(db, roundId);
  if (!get(db, "SELECT 1 FROM questions WHERE id = ?", questionId)) throw notFound("This question");
  const { last } = get<{ last: number }>(db, "SELECT coalesce(max(ord), -1) AS last FROM round_questions WHERE round_id = ?", roundId)!;
  run(db, "INSERT INTO round_questions (round_id, question_id, ord) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", roundId, questionId, last + 1);
  touch(db, round.position_id);
}

export function unlinkQuestion(db: DatabaseSync, roundId: string, questionId: string): void {
  const round = roundRow(db, roundId);
  run(db, "DELETE FROM round_questions WHERE round_id = ? AND question_id = ?", roundId, questionId);
  touch(db, round.position_id);
}

export function setPracticed(db: DatabaseSync, roundId: string, questionId: string, practiced: boolean): void {
  tx(db, () => {
    const round = get<{ name: string; position_id: string; company: string }>(
      db,
      `SELECT r.name, r.position_id, c.name AS company FROM rounds r JOIN positions p ON p.id = r.position_id
       JOIN companies c ON c.id = p.company_id WHERE r.id = ?`,
      roundId,
    );
    if (!round) throw notFound("This round");
    const at = practiced ? now() : null;
    if (run(db, "UPDATE round_questions SET practiced_at = ? WHERE round_id = ? AND question_id = ?", at, roundId, questionId) === 0) {
      throw notFound("This question");
    }
    if (at) run(db, "INSERT INTO practice_log (question_id, company, round, at) VALUES (?, ?, ?, ?)", questionId, round.company, round.name, at);
    touch(db, round.position_id);
  });
}

export function saveNote(db: DatabaseSync, positionId: string, questionId: string, body: string): void {
  positionRow(db, positionId);
  run(
    db,
    `INSERT INTO position_notes (position_id, question_id, body, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (position_id, question_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    positionId, questionId, body, now(),
  );
}

export function readRounds(db: DatabaseSync, positionId: string): Round[] {
  const questions = all<Omit<RoundQuestion, "stages" | "retired" | "hasAnswer" | "hasDiagram"> & {
    roundId: string; stages: string; retired: number; hasAnswer: number; hasDiagram: number;
  }>(
    db,
    `SELECT rq.round_id AS roundId, q.id, q.prompt, q.origin, q.stages, q.retired, rq.practiced_at AS practicedAt,
       coalesce(a.body, '') != '' AS hasAnswer, d.question_id IS NOT NULL AS hasDiagram, coalesce(n.body, '') AS note
     FROM round_questions rq JOIN rounds r ON r.id = rq.round_id JOIN questions q ON q.id = rq.question_id
     LEFT JOIN answers a ON a.question_id = q.id LEFT JOIN diagrams d ON d.question_id = q.id
     LEFT JOIN position_notes n ON n.question_id = q.id AND n.position_id = r.position_id
     WHERE r.position_id = ? ORDER BY rq.ord`,
    positionId,
  );
  return all<Omit<Round, "questions">>(db, "SELECT id, name, stage, origin FROM rounds WHERE position_id = ? ORDER BY ord", positionId).map((round) => ({
    ...round,
    questions: questions.filter((q) => q.roundId === round.id).map(({ roundId: _, ...q }) => ({
      ...q, stages: JSON.parse(q.stages) as Stage[], retired: q.retired === 1, hasAnswer: q.hasAnswer === 1, hasDiagram: q.hasDiagram === 1,
    })),
  }));
}

// Board

/**
 * The next step follows the furthest one recorded, so recording a submission
 * without a match review moves straight on and leaves the earlier step marked skipped.
 */
export function workflow(done: { match: boolean; tailor: boolean; submit: boolean }): Pick<BoardRow, "stage" | "steps"> {
  const stage = done.submit ? 7 : done.tailor ? 6 : done.match ? 5 : 4;
  const state = (step: number, finished: boolean): StepState => (step === stage ? "now" : finished ? "done" : step < stage ? "skipped" : "todo");
  return { stage, steps: { 3: "done", 4: state(4, done.match), 5: state(5, done.tailor), 6: state(6, done.submit), 7: state(7, false) } };
}

function readReviews(db: DatabaseSync, positionId: string): MatchReview[] {
  return all<{
    id: string; resume_version_id: string; method: "manual" | "local-ai"; model: string | null; prompt: string | null;
    results: string; points: number; out_of: number; created_at: string;
  }>(db, "SELECT * FROM match_reviews WHERE position_id = ? ORDER BY created_at DESC, rowid DESC", positionId).map((row) => ({
    id: row.id, resumeVersionId: row.resume_version_id, version: versionLabel(db, row.resume_version_id), method: row.method, model: row.model,
    prompt: row.prompt, results: JSON.parse(row.results), points: row.points, outOf: row.out_of, createdAt: row.created_at,
  }));
}

function readSubmissions(db: DatabaseSync, positionId: string): Submission[] {
  return all<{
    id: string; resume_version_id: string | null; file_id: string; submitted_on: string; note: string; created_at: string;
    name: string; sha256: string; size: number;
  }>(
    db,
    `SELECT s.*, f.name, f.sha256, length(f.bytes) AS size FROM submissions s JOIN files f ON f.id = s.file_id
     WHERE s.position_id = ? ORDER BY s.submitted_on DESC, s.rowid DESC`,
    positionId,
  ).map((row) => ({
    id: row.id, submittedOn: row.submitted_on, note: row.note, document: row.name, fileId: row.file_id, sha256: row.sha256, size: row.size,
    version: row.resume_version_id ? versionLabel(db, row.resume_version_id) : null, createdAt: row.created_at,
  }));
}

function tailoredVersions(db: DatabaseSync, positionId: string) {
  return versionSummaries(db, "r.position_id = ?", positionId);
}

export function board(db: DatabaseSync): BoardRow[] {
  const positions = all<PositionRow>(db, `${POSITIONS} ORDER BY p.updated_at DESC`).map((position): BoardRow => {
    const review = readReviews(db, position.id)[0];
    const submission = readSubmissions(db, position.id)[0];
    const tailored = tailoredVersions(db, position.id).at(-1);
    return {
      kind: "position", id: position.id, company: position.company, title: position.title, role: position.role,
      location: position.location, status: position.status,
      ...workflow({ match: !!review, tailor: !!tailored, submit: !!submission }),
      rounds: readRounds(db, position.id).map(({ id, name, stage, origin, questions }) => ({
        id, name, stage, origin, total: questions.length, practiced: questions.filter((q) => q.practicedAt).length,
      })),
      score: review ? { points: review.points, outOf: review.outOf, version: review.version } : null,
      tailored: tailored?.label ?? null,
      submitted: submission ? { on: submission.submittedOn, document: submission.document } : null,
      knownCompany: true, updatedAt: position.updated_at,
    };
  });
  const postings = all<{ id: string; company: string; title: string; location: string; first_seen_at: string; known: number }>(
    db,
    `SELECT id, company, title, location, first_seen_at, EXISTS (SELECT 1 FROM companies c WHERE c.name = company) AS known
     FROM postings WHERE triage = 'reviewing' ORDER BY first_seen_at DESC`,
  ).map((posting): BoardRow => ({
    kind: "posting", id: posting.id, company: posting.company, title: posting.title, role: roleFromTitle(posting.title),
    location: posting.location, status: "Discovered", stage: 3, steps: { 3: "now", 4: "todo", 5: "todo", 6: "todo", 7: "todo" },
    rounds: [], score: null, tailored: null, submitted: null, knownCompany: posting.known === 1, updatedAt: posting.first_seen_at,
  }));
  return [...positions, ...postings];
}

export function readCriteria(db: DatabaseSync, positionId: string): Criterion[] {
  return all<Criterion>(db, "SELECT id, name, detail, weight FROM criteria WHERE position_id = ? ORDER BY ord", positionId);
}

export function positionDetail(db: DatabaseSync, id: string): PositionDetail {
  const position = positionRow(db, id);
  const reviews = readReviews(db, id);
  const submissions = readSubmissions(db, id);
  const tailored = tailoredVersions(db, id);
  const posting = position.posting_id ? postingRow(db, position.posting_id) : null;
  return {
    id, company: position.company, companyId: position.company_id, title: position.title, role: position.role, location: position.location,
    url: position.url, description: position.description, status: position.status, createdAt: position.created_at,
    ...workflow({ match: reviews.length > 0, tailor: tailored.length > 0, submit: submissions.length > 0 }),
    statusEvents: all<{ status: Status; at: string }>(db, "SELECT status, at FROM status_events WHERE position_id = ? ORDER BY id DESC", id),
    rounds: readRounds(db, id),
    criteria: readCriteria(db, id),
    reviews, submissions, tailored,
    posting: posting && { id: posting.id, source: posting.source, availability: posting.availability, lastCheckedAt: posting.last_checked_at },
  };
}
