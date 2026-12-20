import type { DatabaseSync } from "node:sqlite";
import { BEHAVIORAL_CATEGORIES, type BehavioralCategory, ANY_ROLE, DESIGN_LISTS, DESIGN_PARTS, QUESTION_TYPES, legacyQuestionType, type DesignPart, type QuestionDetail, type QuestionSummary, type QuestionType, type Stage } from "../shared/types.ts";
import { all, get, HAS_ANSWER, HAS_DIAGRAM, newId, now, run } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { checkStage } from "./rounds.ts";

interface QuestionRow {
  category: BehavioralCategory | null;
  id: string;
  origin: "catalog" | "private";
  type: QuestionType;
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
  SELECT q.*, CASE WHEN q.type='behavioral' THEN (SELECT category FROM behavioral_categories WHERE question_id=q.id) END AS category, ${HAS_ANSWER} AS has_answer, ${HAS_DIAGRAM} AS has_diagram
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
    id: row.id, ...(row.category ? {category: row.category} : {}), origin: row.origin, type: row.type, prompt: row.prompt,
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
  const parts = new Map(all<{ part: string; body: string }>(db, "SELECT part, body FROM design_parts WHERE question_id = ? AND part != 'flow-diagram'", id).map((p) => [p.part, p.body]));
  const drawn = get<{ architecture: number; flow: number }>(
    db,
    `SELECT EXISTS (SELECT 1 FROM diagrams WHERE question_id = ?) AS architecture,
       EXISTS (SELECT 1 FROM design_parts WHERE question_id = ? AND part = 'flow-diagram') AS flow`,
    id, id,
  )!;
  return {
    design: Object.fromEntries(DESIGN_PARTS.map((part) => [part, parts.get(part) ?? ""])) as Record<DesignPart, string>,
    drawings: { architecture: drawn.architecture === 1, flow: drawn.flow === 1 },
    ...summary(row, all<Use>(db, `${USES} WHERE rq.question_id = ?`, id), withRounds(all<Held>(db, `${HELD_BY} WHERE cq.question_id = ?`, id), all<Placed>(db, `${PLACED} WHERE prq.question_id = ? ${PLACED_ORDER}`, id))),
    answer: answer?.body ?? "",
    answeredAt: answer?.updated_at ?? null,
    practiced: all<{ at: string; company: string; round: string }>(db, "SELECT at, company, round FROM practice_log WHERE question_id = ? ORDER BY id DESC", id),
  };
}

// Personal metadata applies to catalog and private questions alike. Changing type
// hides a prior assignment until the question returns to Behavioral.
export function assignCategory(db: DatabaseSync, id: string, category: unknown) {
  const question = get<{ type: string }>(db, "SELECT type FROM questions WHERE id=?", id);
  if (!question) throw notFound("This question");
  if (question.type !== "behavioral") throw new AppError(400, "Only behavioral questions can have a category.");
  if (category === null) {
    run(db, "DELETE FROM behavioral_categories WHERE question_id=?", id);
  } else {
    if (typeof category !== "string" || !BEHAVIORAL_CATEGORIES.some(label => label === category))
      throw new AppError(400, "Choose a behavioral category or Uncategorized.");
    run(db, "INSERT OR REPLACE INTO behavioral_categories(question_id, category) VALUES (?, ?)", id, category);
  }
}

export interface QuestionInput {
  category?: unknown;
  prompt: string;
  roles: string[];
  topics: string[];
  stages: string[];
  type?: string;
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
    db, "INSERT INTO questions (id, origin, type, prompt, roles, topics, stages, created_at) VALUES (?, 'private', ?, ?, ?, ?, ?, ?)",
    id, input.type === undefined ? legacyQuestionType(input.stages) : checkQuestionType(input.type), q.prompt, q.roles, q.topics, q.stages, now(),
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

function checkQuestionType(type: string): QuestionType {
  if (!Object.hasOwn(QUESTION_TYPES, type)) throw new AppError(400, "Choose a question type.");
  return type as QuestionType;
}

export function reclassifyQuestion(db: DatabaseSync, id: string, type: string): void {
  requirePrivate(db, id);
  run(db, "UPDATE questions SET type = ? WHERE id = ?", checkQuestionType(type), id);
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

function requirements(body: string): { text: string }[] {
  let list: unknown;
  try {
    list = JSON.parse(body);
  } catch {
    list = null;
  }
  const sound = Array.isArray(list) && list.every((r) => typeof r?.id === "string" && typeof r.text === "string" && typeof r.done === "boolean");
  if (!sound) throw new AppError(400, "The request could not be read.");
  return list as { text: string }[];
}

function savePart(db: DatabaseSync, id: string, part: DesignPart | "flow-diagram", body: string | null): void {
  if (body === null) {
    run(db, "DELETE FROM design_parts WHERE question_id = ? AND part = ?", id, part);
    return;
  }
  run(
    db,
    `INSERT INTO design_parts (question_id, part, body, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (question_id, part) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    id, part, body, now(),
  );
}

/** Saves one part as sent. A part with nothing written, or only blank requirements, is removed. */
export function saveDesignPart(db: DatabaseSync, id: string, part: string, body: string): void {
  requireQuestion(db, id);
  if (!(DESIGN_PARTS as readonly string[]).includes(part)) throw notFound("This step");
  const list = (DESIGN_LISTS as readonly string[]).includes(part);
  const empty = body.trim() === "" || (list && requirements(body).every((r) => r.text.trim() === ""));
  savePart(db, id, part as DesignPart, empty ? null : body);
}

/** architecture: the question's diagram. flow: the data flow's own one. */
export type Drawing = "architecture" | "flow";

export function readDiagram(db: DatabaseSync, id: string, drawing: Drawing): string | null {
  requireQuestion(db, id);
  const row = drawing === "flow"
    ? get<{ scene: string }>(db, "SELECT body AS scene FROM design_parts WHERE question_id = ? AND part = 'flow-diagram'", id)
    : get<{ scene: string }>(db, "SELECT scene FROM diagrams WHERE question_id = ?", id);
  return row?.scene ?? null;
}

/** Stores the editable Excalidraw scene with its images. An emptied canvas removes it. */
export function saveDiagram(db: DatabaseSync, id: string, drawing: Drawing, scene: { elements?: unknown; type?: unknown }): void {
  requireQuestion(db, id);
  if (scene.type !== "excalidraw" || !Array.isArray(scene.elements)) throw new AppError(400, "That is not an Excalidraw drawing.");
  const body = scene.elements.length === 0 ? null : JSON.stringify(scene);
  if (drawing === "flow") savePart(db, id, "flow-diagram", body);
  else if (body === null) run(db, "DELETE FROM diagrams WHERE question_id = ?", id);
  else {
    run(
      db,
      `INSERT INTO diagrams (question_id, scene, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (question_id) DO UPDATE SET scene = excluded.scene, updated_at = excluded.updated_at`,
      id, body, now(),
    );
  }
}
