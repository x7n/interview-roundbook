import type { DatabaseSync } from "node:sqlite";
import { ANY_ROLE, type QuestionDetail, type QuestionSummary, type Stage } from "../shared/types.ts";
import { all, get, newId, now, run } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { checkStage } from "./rounds.ts";

interface QuestionRow {
  id: string;
  origin: "catalog" | "private";
  prompt: string;
  roles: string;
  topics: string;
  stages: string;
  companies: string;
  source: string | null;
  license: string | null;
  retired: number;
  has_answer: number;
  has_diagram: number;
}

const QUESTIONS = `
  SELECT q.*, EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.body != '') AS has_answer,
    EXISTS (SELECT 1 FROM diagrams d WHERE d.question_id = q.id) AS has_diagram
  FROM questions q`;

type Held = Omit<QuestionSummary["heldBy"][number], "rounds"> & { question_id: string; rounds?: QuestionSummary["heldBy"][number]["rounds"] };
type Use = QuestionSummary["usedIn"][number] & { question_id: string };

const USES = `
  SELECT rq.question_id, p.id AS positionId, c.name AS company, p.title, r.id AS roundId, r.name AS round,
    rq.practiced_at AS practicedAt, coalesce(n.body, '') AS note
  FROM round_questions rq JOIN rounds r ON r.id = rq.round_id JOIN positions p ON p.id = r.position_id
  JOIN companies c ON c.id = p.company_id
  LEFT JOIN position_notes n ON n.position_id = p.id AND n.question_id = rq.question_id`;

const HELD_BY = `
  SELECT cq.question_id, c.id AS companyId, c.name AS company, cq.practiced_at AS practicedAt, cq.note AS note
  FROM company_questions cq JOIN companies c ON c.id = cq.company_id`;

/** The rounds of company processes that hold a question, with the roles that share each process. */
const PLACED = `
  SELECT prq.question_id, p.company_id AS companyId, pr.id AS roundId, pr.name AS round,
    (SELECT group_concat(cr.name, ' · ') FROM company_roles cr WHERE cr.process_id = p.id) AS roles
  FROM process_round_questions prq JOIN process_rounds pr ON pr.id = prq.process_round_id JOIN processes p ON p.id = pr.process_id`;
const PLACED_ORDER = "ORDER BY p.rowid, pr.ord";

type Placed = { question_id: string; companyId: string; roundId: string; round: string; roles: string | null };

/** Attaches each company's placed rounds, grouping the placements once rather than scanning them for every question. */
function withRounds(held: Held[], placed: Placed[]): Held[] {
  const byQuestionAndCompany = Map.groupBy(placed, (p) => `${p.question_id}\u0000${p.companyId}`);
  return held.map((h) => ({
    ...h,
    rounds: (byQuestionAndCompany.get(`${h.question_id}\u0000${h.companyId}`) ?? []).map((p) => ({ roundId: p.roundId, round: p.round, roles: p.roles ?? "" })),
  }));
}

function summary(row: QuestionRow, uses: Use[], held: Held[]): QuestionSummary {
  return {
    id: row.id, origin: row.origin, prompt: row.prompt,
    roles: JSON.parse(row.roles), topics: JSON.parse(row.topics), stages: JSON.parse(row.stages), companies: JSON.parse(row.companies),
    source: row.source ? JSON.parse(row.source) : null, license: row.license, retired: row.retired === 1,
    hasAnswer: row.has_answer === 1, hasDiagram: row.has_diagram === 1,
    usedIn: uses.map(({ question_id: _, ...use }) => use),
    heldBy: held.map(({ question_id: _, rounds, ...company }) => ({ ...company, rounds: rounds ?? [] })),
  };
}

export function listQuestions(db: DatabaseSync): QuestionSummary[] {
  const uses = Map.groupBy(all<Use>(db, USES), (use) => use.question_id);
  const held = Map.groupBy(withRounds(all<Held>(db, HELD_BY), all<Placed>(db, `${PLACED} ${PLACED_ORDER}`)), (h) => h.question_id);
  return all<QuestionRow>(db, `${QUESTIONS} ORDER BY q.origin DESC, q.rowid`).map((row) => summary(row, uses.get(row.id) ?? [], held.get(row.id) ?? []));
}

export function questionDetail(db: DatabaseSync, id: string): QuestionDetail {
  const row = get<QuestionRow>(db, `${QUESTIONS} WHERE q.id = ?`, id);
  if (!row) throw notFound("This question");
  const answer = get<{ body: string; updated_at: string }>(db, "SELECT body, updated_at FROM answers WHERE question_id = ?", id);
  return {
    ...summary(row, all<Use>(db, `${USES} WHERE rq.question_id = ?`, id), withRounds(all<Held>(db, `${HELD_BY} WHERE cq.question_id = ?`, id), all<Placed>(db, `${PLACED} WHERE prq.question_id = ? ${PLACED_ORDER}`, id))),
    answer: answer?.body ?? "",
    answeredAt: answer?.updated_at ?? null,
    practiced: all<{ at: string; company: string; round: string }>(db, "SELECT at, company, round FROM practice_log WHERE question_id = ? ORDER BY id DESC", id),
  };
}

export interface QuestionInput {
  prompt: string;
  roles: string[];
  topics: string[];
  stages: string[];
}

function checked(input: QuestionInput): { prompt: string; roles: string; topics: string; stages: string } {
  const prompt = input.prompt.trim();
  if (!prompt) throw new AppError(400, "Write the question.");
  const stages: Stage[] = input.stages.map(checkStage);
  if (stages.length === 0) throw new AppError(400, "Choose an interview stage.");
  return {
    prompt,
    roles: JSON.stringify(input.roles.length > 0 ? input.roles : [ANY_ROLE]),
    topics: JSON.stringify(input.topics),
    stages: JSON.stringify(stages),
  };
}

export function addQuestion(db: DatabaseSync, input: QuestionInput): string {
  const q = checked(input);
  // The colon keeps a private ID out of the catalog's ID alphabet, so a later release can never claim it.
  const id = `own:${newId()}`;
  run(
    db, "INSERT INTO questions (id, origin, prompt, roles, topics, stages, created_at) VALUES (?, 'private', ?, ?, ?, ?, ?)",
    id, q.prompt, q.roles, q.topics, q.stages, now(),
  );
  return id;
}

function requirePrivate(db: DatabaseSync, id: string): void {
  const row = get<{ origin: string }>(db, "SELECT origin FROM questions WHERE id = ?", id);
  if (!row) throw notFound("This question");
  if (row.origin !== "private") throw new AppError(403, "Catalog questions are read-only. Add your own version instead.");
}

export function updateQuestion(db: DatabaseSync, id: string, input: QuestionInput): void {
  requirePrivate(db, id);
  const q = checked(input);
  run(db, "UPDATE questions SET prompt = ?, roles = ?, topics = ?, stages = ? WHERE id = ?", q.prompt, q.roles, q.topics, q.stages, id);
}

export function removeQuestion(db: DatabaseSync, id: string): void {
  requirePrivate(db, id);
  run(db, "DELETE FROM questions WHERE id = ?", id);
}

function requireQuestion(db: DatabaseSync, id: string): void {
  if (!get(db, "SELECT 1 FROM questions WHERE id = ?", id)) throw notFound("This question");
}

export function saveAnswer(db: DatabaseSync, id: string, body: string): void {
  requireQuestion(db, id);
  run(
    db,
    `INSERT INTO answers (question_id, body, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (question_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    id, body, now(),
  );
}

export function readDiagram(db: DatabaseSync, id: string): string | null {
  requireQuestion(db, id);
  return get<{ scene: string }>(db, "SELECT scene FROM diagrams WHERE question_id = ?", id)?.scene ?? null;
}

/** Stores the editable Excalidraw scene with its images. An emptied canvas removes it. */
export function saveDiagram(db: DatabaseSync, id: string, scene: { elements?: unknown; type?: unknown }): void {
  requireQuestion(db, id);
  if (scene.type !== "excalidraw" || !Array.isArray(scene.elements)) throw new AppError(400, "That is not an Excalidraw drawing.");
  if (scene.elements.length === 0) {
    run(db, "DELETE FROM diagrams WHERE question_id = ?", id);
    return;
  }
  run(
    db,
    `INSERT INTO diagrams (question_id, scene, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (question_id) DO UPDATE SET scene = excluded.scene, updated_at = excluded.updated_at`,
    id, JSON.stringify(scene), now(),
  );
}
