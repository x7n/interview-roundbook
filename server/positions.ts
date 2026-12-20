import type { DatabaseSync } from "node:sqlite";
import {
  STATUSES,
  type ApplicationJob, type Applications, type BoardRow, type Criterion, type MatchReview, type PositionDetail, type Round, type RoundQuestion, type RoundResult,
  type Stage, type Status, type StepState, type Submission,
} from "../shared/types.ts";
import { wasApplied } from "../shared/applications.ts";
import { roleFromTitle } from "../shared/roles.ts";
import { all, get, HAS_ANSWER, HAS_DIAGRAM, newId, now, run, touchPosition, tx } from "./db.ts";
import { companyNotes, matchingCompanies, preparedFor, replaceRoleRounds, roundsForRole } from "./companies.ts";
import { AppError, notFound } from "./errors.ts";
import { suggestQuestions, type NewRound } from "./rounds.ts";
import { postingRow } from "./discovery/search.ts";
import { employerRounds, stageForRound } from "./discovery/text.ts";
import { versionLabel, versionSummaries } from "./resumes.ts";

interface PositionRow {
  id: string;
  company_id: string;
  company: string;
  culture: string;
  posting_id: string | null;
  title: string;
  role: string;
  location: string;
  url: string | null;
  description: string;
  status: Status;
  at_round: string | null;
  created_at: string;
  updated_at: string;
}

const POSITIONS = "SELECT p.*, c.name AS company, c.culture AS culture FROM positions p JOIN companies c ON c.id = p.company_id";

export function positionRow(db: DatabaseSync, id: string): PositionRow {
  const row = get<PositionRow>(db, `${POSITIONS} WHERE p.id = ?`, id);
  if (!row) throw notFound("This position");
  return row;
}

/** Refuses a move made from a view of the job that is no longer current. */
export function assertCurrent(db: DatabaseSync, positionId: string, expected: string | undefined): void {
  if (expected !== undefined && positionRow(db, positionId).updated_at !== expected) {
    throw new AppError(409, "This job changed in another window. Reload to see where it is now.");
  }
}

export function touch(db: DatabaseSync, positionId: string): void {
  touchPosition(db, positionId);
}

/**
 * Rounds an employer lists for this job. Each gets the questions the company
 * already prepared for that kind of round; suggestions are only a fallback
 * for a round the company has nothing for.
 */
function employerPlan(db: DatabaseSync, companyId: string, role: string, names: string[]): NewRound[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const stage = stageForRound(name);
    const prepared = preparedFor(db, companyId, role, stage).filter((id) => !taken.has(id));
    prepared.forEach((id) => taken.add(id));
    return { name, stage, origin: "employer" as const, questions: prepared.length > 0 ? prepared : suggestQuestions(db, stage, role, taken) };
  });
}

/** Marks a posting Interested: creates its position and, when needed, the company and its interview process. */
export function markInterested(db: DatabaseSync, postingId: string): string {
  return tx(db, () => {
    const posting = postingRow(db, postingId);
    const existing = get<{ id: string }>(db, "SELECT id FROM positions WHERE posting_id = ?", postingId);
    if (existing) return existing.id;
    if (posting.availability === "closed") throw new AppError(409, "This posting is closed and cannot be marked Interested.");

    const matches = matchingCompanies(db, posting.company);
    let company: {id: string} | undefined = matches.length === 1 ? matches[0] : matches.find(c => c.name === posting.company);
    if (!company && matches.length) throw new AppError(409, "Multiple saved companies match this opening. Resolve their names before applying.");
    if (!company) {
      company = { id: newId() };
      run(db, "INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)", company.id, posting.company, now());
    }
    const role = roleFromTitle(posting.title);
    // The company's own rounds are only copied. Rounds the employer lists belong to this job alone.
    const fromCompany = roundsForRole(db, company.id, role);
    const listed = employerRounds(posting.description);
    const rounds = listed.length > 0 ? employerPlan(db, company.id, role, listed) : fromCompany;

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
    const notes = companyNotes(db, company.id);
    rounds.forEach((round, ord) => insertRound(db, id, ord, round, notes));
    for (const [questionId, { note }] of notes) {
      if (note && rounds.some((round) => round.questions.includes(questionId))) {
        run(db, "INSERT OR IGNORE INTO position_notes (position_id, question_id, body, updated_at) VALUES (?, ?, ?, ?)", id, questionId, note, at);
      }
    }
    return id;
  });
}

function insertRound(
  db: DatabaseSync, positionId: string, ord: number, round: NewRound, marks: Map<string, { practicedAt: string | null }> = new Map(),
): string {
  const id = newId();
  run(db, "INSERT INTO rounds (id, position_id, ord, name, stage, origin) VALUES (?, ?, ?, ?, ?, ?)", id, positionId, ord, round.name, round.stage, round.origin);
  round.questions.forEach((questionId, index) => {
    run(db, "INSERT INTO round_questions (round_id, question_id, ord, practiced_at) VALUES (?, ?, ?, ?)", id, questionId, index, marks.get(questionId)?.practicedAt ?? null);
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
    // An ended round is the last result, so no order may put a recorded round after one.
    const order = all<{ result: string | null }>(db, "SELECT result FROM rounds WHERE position_id = ? ORDER BY ord", positionId).map((r) => r.result);
    const stop = order.indexOf("ended");
    if (stop >= 0 && order.slice(stop + 1).some((result) => result !== null)) {
      throw new AppError(409, "A round that ended must stay after the rounds that passed. Clear its result before moving it.");
    }
    touch(db, positionId);
  });
}

/**
 * Makes this position's rounds the company's rounds for its role, the starting
 * point for the next opening there. Prepared rounds that differ are replaced
 * only when asked.
 */
export function saveAsCompanyProcess(db: DatabaseSync, positionId: string, confirm?: string): void {
  tx(db, () => {
    const position = positionRow(db, positionId);
    const rounds = readRounds(db, positionId).map(({ name, stage, origin, questions }) => ({ name, stage, origin, questions: questions.map((q) => q.id) }));
    replaceRoleRounds(db, position.company_id, position.role, rounds, confirm);
  });
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function checkDay(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (!DAY.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new AppError(400, "Enter the date as year-month-day, for example 2026-12-10.");
  }
  return value;
}

function setStatus(db: DatabaseSync, positionId: string, status: Status): void {
  run(db, "INSERT INTO status_events (position_id, status, at) VALUES (?, ?, ?)", positionId, status, now());
  run(db, "UPDATE positions SET status = ? WHERE id = ?", status, positionId);
}

/**
 * Records how a round went. Only results the person records are saved; a round
 * with none counts as passed while a later round has one, so clearing a result
 * takes away exactly the progress that no longer follows from what is left.
 * The first result moves a job that was Interested or Applied to Interviewing;
 * every other status stays unless the person picks one with it. Clearing a
 * result changes no status.
 */
export function setResult(
  db: DatabaseSync, roundId: string,
  change: { result: RoundResult | null; on?: string; status?: "Offer" | "Rejected" | "Withdrawn" },
): void {
  tx(db, () => {
    const round = get<{ position_id: string; ord: number }>(db, "SELECT position_id, ord FROM rounds WHERE id = ?", roundId);
    if (!round) throw notFound("This round");
    if (change.result === null) {
      run(db, "UPDATE rounds SET result = NULL, result_on = NULL WHERE id = ?", roundId);
      touch(db, round.position_id);
      return;
    }
    const on = change.on ? checkDay(change.on) : new Date().toLocaleDateString("sv-SE");
    const { last } = get<{ last: number }>(db, "SELECT max(ord) AS last FROM rounds WHERE position_id = ?", round.position_id)!;
    if (change.status === "Offer" && (change.result !== "passed" || round.ord !== last)) throw new AppError(400, "Offer follows the last round once it has passed.");
    if ((change.status === "Rejected" || change.status === "Withdrawn") && change.result !== "ended") {
      throw new AppError(400, `${change.status} follows a round that ended.`);
    }
    // An ended round is where the process stopped, so nothing after it can have a result.
    const ended = get<{ name: string }>(db, "SELECT name FROM rounds WHERE position_id = ? AND result = 'ended' AND ord < ? AND id != ?", round.position_id, round.ord, roundId);
    if (ended) throw new AppError(409, `${ended.name} is recorded as ended. Clear that result before recording a later round.`);
    if (change.result === "ended" && get(db, "SELECT 1 FROM rounds WHERE position_id = ? AND ord > ? AND result IS NOT NULL", round.position_id, round.ord)) {
      throw new AppError(409, "A later round already has a result. Clear it before recording that the process ended here.");
    }
    run(db, "UPDATE rounds SET result = ?, result_on = ? WHERE id = ?", change.result, on, roundId);
    const { status } = positionRow(db, round.position_id);
    if (status === "Interested" || status === "Applied") setStatus(db, round.position_id, "Interviewing");
    if (change.status && change.status !== positionRow(db, round.position_id).status) setStatus(db, round.position_id, change.status);
    touch(db, round.position_id);
  });
}

/**
 * The employer answered an application. The job moves to Interviewing at its
 * first round; with no rounds it still moves and has no round to name. The
 * person can pick a different round while no round has a result.
 */
export function heardBack(db: DatabaseSync, positionId: string): void {
  tx(db, () => {
    const position = positionRow(db, positionId);
    if (position.status !== "Applied") throw new AppError(409, "Only a job that is Applied can be marked as heard back.");
    const first = get<{ id: string }>(db, "SELECT id FROM rounds WHERE position_id = ? ORDER BY ord LIMIT 1", positionId);
    setStatus(db, positionId, "Interviewing");
    run(db, "UPDATE positions SET at_round = ? WHERE id = ?", first?.id ?? null, positionId);
    touch(db, positionId);
  });
}

/** Names the round a job is at. Results decide that once any exist, so the pick is refused then. */
export function setStage(db: DatabaseSync, positionId: string, roundId: string | null): void {
  tx(db, () => {
    positionRow(db, positionId);
    if (roundId !== null && !get(db, "SELECT 1 FROM rounds WHERE id = ? AND position_id = ?", roundId, positionId)) throw notFound("This round");
    if (get(db, "SELECT 1 FROM rounds WHERE position_id = ? AND result IS NOT NULL", positionId)) {
      throw new AppError(409, "A round already has a result, so the next round without one is where this job is. Clear a result to move it back.");
    }
    const stage = roundId ? get<{ name: string }>(db, "SELECT name FROM rounds WHERE id=?", roundId)!.name : "Stage cleared";
    run(db, "INSERT INTO application_changes(position_id, at, kind, detail, due) VALUES (?, ?, 'Stage', ?, '')", positionId, now(), stage);
    run(db, "UPDATE positions SET at_round = ? WHERE id = ?", roundId, positionId);
    touch(db, positionId);
  });
}

/**
 * Every job, split into those applied for and those not yet. An applied job
 * needs only its rounds' results and what was sent, so no practice questions
 * are read for it; the rest are read as the board reads them.
 */
export function applications(db: DatabaseSync): Applications {
  const applied: ApplicationJob[] = [];
  const notApplied: BoardRow[] = [];
  for (const position of all<PositionRow>(db, `${POSITIONS} ORDER BY p.updated_at DESC`)) {
    const first = get<{ sent_on: string; version: string | null; document: string }>(
      db,
      `SELECT s.submitted_on AS sent_on, s.resume_version_id AS version, f.name AS document FROM submissions s JOIN files f ON f.id = s.file_id
       WHERE s.position_id = ? ORDER BY s.submitted_on, s.rowid LIMIT 1`,
      position.id,
    );
    const rounds = roundResults(db, position.id);
    const history = all<{ status: Status }>(db, "SELECT status FROM status_events WHERE position_id = ?", position.id).map((event) => event.status);
    if (!wasApplied({ status: position.status, history, sent: !!first, results: rounds.filter((round) => round.result).length })) {
      notApplied.push(boardRow(db, position));
      continue;
    }
    applied.push({
      id: position.id, companyId: position.company_id, company: position.company, title: position.title, role: position.role,
      status: position.status, appliedOn: first?.sent_on ?? null, sent: first ? (first.version ? versionLabel(db, first.version) : first.document) : null,
      updatedAt: position.updated_at,
      rounds: rounds.map(({ id, name, stage, result }) => ({ id, name, stage, result })),
      atRound: position.at_round,
    });
  }
  return { applied, notApplied: [...notApplied, ...postingRows(db)] };
}

/**
 * Takes back one move on the Applications page: the status and picked round the
 * job had before it, and the round the move gave a result to. All of it or none,
 * and refused unless nothing has touched the job since the move's own answer.
 */
export function undoMove(
  db: DatabaseSync, positionId: string,
  before: { status: string; atRound: string | null; roundId: string | null; expected: string },
): void {
  tx(db, () => {
    const position = positionRow(db, positionId);
    if (!(STATUSES as readonly string[]).includes(before.status)) throw new AppError(400, "Choose one of the listed statuses.");
    if (position.updated_at !== before.expected) throw new AppError(409, "This job changed since that move, so it cannot be undone. Change it from the job page.");
    if (before.atRound !== null && !get(db, "SELECT 1 FROM rounds WHERE id = ? AND position_id = ?", before.atRound, positionId)) throw notFound("This round");
    if (before.roundId !== null) {
      if (!get(db, "SELECT 1 FROM rounds WHERE id = ? AND position_id = ?", before.roundId, positionId)) throw notFound("This round");
      run(db, "UPDATE rounds SET result = NULL, result_on = NULL WHERE id = ?", before.roundId);
    }
    if (before.status !== position.status) setStatus(db, positionId, before.status as Status);
    run(db, "UPDATE positions SET at_round = ? WHERE id = ?", before.atRound, positionId);
    touch(db, positionId);
  });
}

function statusAsk(status: Status, rounds: Round[]): PositionDetail["statusAsk"] {
  if (status === "Interviewing" && rounds.length > 0 && rounds.at(-1)!.result === "passed") return "offer";
  if (status === "Interviewing" && rounds.some((round) => round.result === "ended")) return "ended";
  return null;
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

/** A round without a result of its own counts as passed when a later round has one, dated like the nearest of those. */
function roundResults(db: DatabaseSync, positionId: string) {
  let later: { on: string | null } | null = null;
  const own = all<Omit<Round, "questions" | "resultOn" | "implied"> & { result_on: string | null }>(
    db, "SELECT id, name, stage, origin, result, result_on FROM rounds WHERE position_id = ? ORDER BY ord", positionId,
  );
  return own.toReversed().map((round) => {
    if (round.result) {
      later = { on: round.result_on };
      return { ...round, implied: false };
    }
    return later ? { ...round, result: "passed" as const, result_on: later.on, implied: true } : { ...round, implied: false };
  }).toReversed();
}

export function readRounds(db: DatabaseSync, positionId: string): Round[] {
  const questions = all<Omit<RoundQuestion, "stages" | "retired" | "hasAnswer" | "hasDiagram"> & {
    roundId: string; stages: string; retired: number; hasAnswer: number; hasDiagram: number;
  }>(
    db,
    `SELECT rq.round_id AS roundId, q.id, q.prompt, q.origin, q.stages, q.retired, rq.practiced_at AS practicedAt,
       ${HAS_ANSWER} AS hasAnswer, ${HAS_DIAGRAM} AS hasDiagram, coalesce(n.body, '') AS note
     FROM round_questions rq JOIN rounds r ON r.id = rq.round_id JOIN questions q ON q.id = rq.question_id
     LEFT JOIN position_notes n ON n.question_id = q.id AND n.position_id = r.position_id
     WHERE r.position_id = ? ORDER BY rq.ord`,
    positionId,
  );
  const derived = roundResults(db, positionId);
  return derived.map(({ result_on, ...round }) => ({
    ...round,
    resultOn: result_on,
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

function boardRow(db: DatabaseSync, position: PositionRow): BoardRow {
  const read = readRounds(db, position.id);
  const review = readReviews(db, position.id)[0];
  const submission = readSubmissions(db, position.id)[0];
  const tailored = tailoredVersions(db, position.id).at(-1);
  return {
    kind: "position", id: position.id, company: position.company, title: position.title, role: position.role,
    location: position.location, status: position.status,
    ...workflow({ match: !!review, tailor: !!tailored, submit: !!submission }),
    rounds: read.map(({ id, name, stage, origin, questions }) => ({
      id, name, stage, origin, total: questions.length, practiced: questions.filter((q) => q.practicedAt).length,
    })),
    ask: statusAsk(position.status, read),
    score: review ? { points: review.points, outOf: review.outOf, version: review.version } : null,
    tailored: tailored?.label ?? null,
    submitted: submission ? { on: submission.submittedOn, document: submission.document } : null,
    knownCompany: true, updatedAt: position.updated_at,
  };
}

function postingRows(db: DatabaseSync): BoardRow[] {
  return all<{ id: string; company: string; title: string; location: string; first_seen_at: string; known: number }>(
    db,
    `SELECT id, company, title, location, first_seen_at, EXISTS (SELECT 1 FROM companies c WHERE c.name = company) AS known
     FROM postings WHERE triage = 'reviewing' ORDER BY first_seen_at DESC`,
  ).map((posting): BoardRow => ({
    kind: "posting", id: posting.id, company: posting.company, title: posting.title, role: roleFromTitle(posting.title),
    location: posting.location, status: "Discovered", stage: 3, steps: { 3: "now", 4: "todo", 5: "todo", 6: "todo", 7: "todo" },
    rounds: [], ask: null, score: null, tailored: null, submitted: null, knownCompany: posting.known === 1, updatedAt: posting.first_seen_at,
  }));
}

export function board(db: DatabaseSync): BoardRow[] {
  return [...all<PositionRow>(db, `${POSITIONS} ORDER BY p.updated_at DESC`).map((position) => boardRow(db, position)), ...postingRows(db)];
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
  const rounds = readRounds(db, id);
  return {
    id, company: position.company, companyId: position.company_id, companyCulture: position.culture, title: position.title, role: position.role, location: position.location,
    url: position.url, description: position.description, status: position.status, createdAt: position.created_at,
    ...workflow({ match: reviews.length > 0, tailor: tailored.length > 0, submit: submissions.length > 0 }),
    statusEvents: all<{ status: Status; at: string }>(db, "SELECT status, at FROM status_events WHERE position_id = ? ORDER BY id DESC", id),
    rounds, atRound: position.at_round, updatedAt: position.updated_at, statusAsk: statusAsk(position.status, rounds),
    criteria: readCriteria(db, id),
    reviews, submissions, tailored,
    posting: posting && { id: posting.id, source: posting.source, availability: posting.availability, lastCheckedAt: posting.last_checked_at },
  };
}
