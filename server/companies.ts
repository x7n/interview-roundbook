import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  type CompanyDetail, type CompanyProcess, type CompanyRole, type CompanySummary, type RoundOrigin, type RoundQuestion, type Stage, type Status,
} from "../shared/types.ts";
import { templateFor } from "../shared/roles.ts";
import { companyName, companyNameKey } from "../shared/company-name.ts";
import { all, get, newId, now, run, tx, HAS_ANSWER, HAS_DIAGRAM } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { sameContent, sameRounds, suggestQuestions, type NewRound } from "./rounds.ts";

interface CompanyRow {
  id: string;
  name: string;
  culture: string;
  created_at: string;
}

interface RoleRow {
  id: string;
  company_id: string;
  name: string;
  process_id: string;
}

export function companyRow(db: DatabaseSync, id: string): CompanyRow {
  const row = get<CompanyRow>(db, "SELECT * FROM companies WHERE id = ?", id);
  if (!row) throw notFound("This company");
  return row;
}

function roleRow(db: DatabaseSync, id: string): RoleRow {
  const row = get<RoleRow>(db, "SELECT * FROM company_roles WHERE id = ?", id);
  if (!row) throw notFound("This role");
  return row;
}

function processCompany(db: DatabaseSync, processId: string): string {
  const row = get<{ company_id: string }>(db, "SELECT company_id FROM processes WHERE id = ?", processId);
  if (!row) throw notFound("This process");
  return row.company_id;
}

const required = (value: string, what: string): string => {
  if (!value) throw new AppError(400, `Enter a ${what}.`);
  return value;
};

// Companies

export function listCompanies(db: DatabaseSync): CompanySummary[] {
  const roles = Map.groupBy(all<{ company_id: string; name: string }>(db, "SELECT company_id, name FROM company_roles ORDER BY rowid"), (r) => r.company_id);
  return all<{ id: string; name: string; culture: string; added: number; jobs: number; questions: number; practiced: number }>(
    db,
    `SELECT c.id, c.name, c.culture, c.rowid AS added,
       (SELECT count(*) FROM positions p WHERE p.company_id = c.id) AS jobs,
       (SELECT count(*) FROM company_questions q WHERE q.company_id = c.id) AS questions,
       (SELECT count(*) FROM company_questions q WHERE q.company_id = c.id AND q.practiced_at IS NOT NULL) AS practiced
     FROM companies c ORDER BY c.name COLLATE NOCASE`,
  ).map(({ culture, ...row }) => ({ ...row, hasCulture: culture !== "", roles: (roles.get(row.id) ?? []).map((r) => r.name) }));
}

export function matchingCompanies(db: DatabaseSync, name: string): { id: string; name: string }[] {
  const key = companyNameKey(name);
  return all<{ id: string; name: string }>(db, "SELECT id, name FROM companies").filter((company) => companyNameKey(company.name) === key);
}

export function addCompany(db: DatabaseSync, name: string, culture = ""): string {
  name = companyName(name);
  required(name, "company name");
  if (matchingCompanies(db, name).length) throw new AppError(409, `${name} is already in your companies.`);
  const id = newId();
  run(db, "INSERT INTO companies (id, name, created_at, culture) VALUES (?, ?, ?, ?)", id, name, now(), culture);
  return id;
}

export function updateCompany(db: DatabaseSync, id: string, change: { name?: string; culture?: string }): void {
  tx(db, () => {
    companyRow(db, id);
    if (change.name !== undefined) {
      required(change.name, "company name");
      if (matchingCompanies(db, change.name).some((company) => company.id !== id)) throw new AppError(409, `${change.name} is already in your companies.`);
      run(db, "UPDATE companies SET name = ? WHERE id = ?", change.name, id);
    }
    if (change.culture !== undefined) run(db, "UPDATE companies SET culture = ? WHERE id = ?", change.culture, id);
  });
}

/** A company with a job is kept. Answers, diagrams and the question bank never go with it. */
export function removeCompany(db: DatabaseSync, id: string): void {
  tx(db, () => {
    const company = companyRow(db, id);
    if (get(db, "SELECT 1 FROM positions WHERE company_id = ?", id)) {
      throw new AppError(409, `${company.name} still has jobs. Remove its jobs first; a job with a submission on record stays.`);
    }
    run(db, "DELETE FROM company_research WHERE company_id = ?", id);
    run(db, "DELETE FROM company_roles WHERE company_id = ?", id);
    run(db, "DELETE FROM processes WHERE company_id = ?", id);
    run(db, "DELETE FROM company_questions WHERE company_id = ?", id);
    run(db, "DELETE FROM companies WHERE id = ?", id);
  });
}

// Reading

type QuestionRow = Omit<RoundQuestion, "stages" | "retired" | "hasAnswer" | "hasDiagram"> & {
  stages: string; retired: number; hasAnswer: number; hasDiagram: number;
};

function companyQuestions(db: DatabaseSync, companyId: string): (RoundQuestion & { ord: number })[] {
  return all<QuestionRow & { ord: number }>(
    db,
    `SELECT q.id, q.prompt, q.type, CASE WHEN q.type='behavioral' THEN
       (SELECT category FROM behavioral_categories WHERE question_id=q.id) END AS category, q.origin, q.stages, q.retired, cq.practiced_at AS practicedAt, cq.note AS note, cq.ord AS ord,
       ${HAS_ANSWER} AS hasAnswer, ${HAS_DIAGRAM} AS hasDiagram
     FROM company_questions cq JOIN questions q ON q.id = cq.question_id
     WHERE cq.company_id = ? ORDER BY cq.ord`,
    companyId,
  ).map((q) => ({ ...q, stages: JSON.parse(q.stages) as Stage[], retired: q.retired === 1, hasAnswer: q.hasAnswer === 1, hasDiagram: q.hasDiagram === 1 }));
}

function autoPlacementQuestions(db: DatabaseSync, companyId: string) {
  const manual = new Set(all<{ question_id: string }>(db, "SELECT question_id FROM company_research_holds WHERE company_id = ?", companyId).map((row) => row.question_id));
  return companyQuestions(db, companyId).filter((question) => !manual.has(question.id));
}

function processRounds(db: DatabaseSync, processId: string) {
  return all<{ id: string; name: string; stage: Stage; origin: RoundOrigin }>(
    db, "SELECT id, name, stage, origin FROM process_rounds WHERE process_id = ? ORDER BY ord", processId,
  );
}

/** The saved rounds of a process with the ids of their questions, ready to copy. */
export function processPlan(db: DatabaseSync, processId: string): NewRound[] {
  return processRounds(db, processId).map(({ id, ...round }) => ({
    ...round,
    questions: all<{ question_id: string }>(db, "SELECT question_id FROM process_round_questions WHERE process_round_id = ? ORDER BY ord", id).map((q) => q.question_id),
  }));
}

export function companyDetail(db: DatabaseSync, id: string): CompanyDetail {
  const company = companyRow(db, id);
  const questions = companyQuestions(db, id).map(({ ord: _, ...q }) => q);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const roles = all<RoleRow>(db, "SELECT * FROM company_roles WHERE company_id = ? ORDER BY rowid", id);
  const prep = new Map(all<{ id: string; parallel: string; minutes: number; done: number; notes: string }>(db,
    "SELECT s.* FROM stage_prep s JOIN process_rounds r ON s.id=r.id JOIN processes p ON p.id=r.process_id WHERE p.company_id=?", id)
    .map(({ id, done, ...rest }) => [id, { ...rest, done: !!done }]));
  const processes: CompanyProcess[] = all<{ id: string; prepared: number }>(db, "SELECT id, prepared FROM processes WHERE company_id = ? ORDER BY rowid", id).map((p) => ({
    id: p.id,
    prepared: p.prepared === 1,
    roleIds: roles.filter((r) => r.process_id === p.id).map((r) => r.id),
    rounds: processRounds(db, p.id).map((round) => ({
      ...round, prep: prep.get(round.id),
      questions: all<{ question_id: string }>(db, "SELECT question_id FROM process_round_questions WHERE process_round_id = ? ORDER BY ord", round.id)
        .map((q) => byId.get(q.question_id)!),
    })),
  }));
  const placed = new Set(processes.flatMap((p) => p.rounds.flatMap((r) => r.questions.map((q) => q.id))));
  const targeted = new Set(all<{ role_id: string }>(db, "SELECT role_id FROM goal_targets").map((t) => t.role_id));
  const companyRoles: CompanyRole[] = roles.map((role) => {
    const mine = processes.find((p) => p.id === role.process_id)!;
    return {
      check: get<{ excerpt: string; feedback: string }>(db, "SELECT excerpt, feedback FROM role_checks WHERE id=?", role.id),
      id: role.id, name: role.name, processId: role.process_id, inGoal: targeted.has(role.id),
      sameRoundsAs: roles
        .filter((other) => other.id !== role.id && other.process_id !== role.process_id)
        .filter((other) => sameRounds(mine.rounds, processes.find((p) => p.id === other.process_id)!.rounds))
        .map((other) => other.id),
    };
  });
  return {
    id, name: company.name, culture: company.culture, createdAt: company.created_at,
    roles: companyRoles, processes, questions, notInRound: questions.filter((q) => !placed.has(q.id)),
    positions: all<{ id: string; title: string; role: string; status: Status }>(
      db, "SELECT id, title, role, status FROM positions WHERE company_id = ? ORDER BY updated_at DESC", id,
    ),
  };
}

// Questions

function requireMember(db: DatabaseSync, companyId: string, questionId: string): void {
  if (!get(db, "SELECT 1 FROM company_questions WHERE company_id = ? AND question_id = ?", companyId, questionId)) {
    throw notFound("This question on the company");
  }
}

/** Makes the question the company's without placing it in a round. Returns whether it was new. */
export function holdCompanyQuestion(db: DatabaseSync, companyId: string, questionId: string): boolean {
  if (!get(db, "SELECT 1 FROM questions WHERE id = ?", questionId)) throw notFound("This question");
  const { last } = get<{ last: number }>(db, "SELECT coalesce(max(ord), -1) AS last FROM company_questions WHERE company_id = ?", companyId)!;
  return run(db, "INSERT OR IGNORE INTO company_questions (company_id, question_id, ord) VALUES (?, ?, ?)", companyId, questionId, last + 1) === 1;
}

function place(db: DatabaseSync, roundId: string, questionId: string): void {
  const companyId = processCompany(db, processRoundRow(db, roundId).process_id);
  run(db, "DELETE FROM company_research_holds WHERE company_id = ? AND question_id = ?", companyId, questionId);
  const { last } = get<{ last: number }>(db, "SELECT coalesce(max(ord), -1) AS last FROM process_round_questions WHERE process_round_id = ?", roundId)!;
  run(db, "INSERT OR IGNORE INTO process_round_questions (process_round_id, question_id, ord) VALUES (?, ?, ?)", roundId, questionId, last + 1);
}

/**
 * Adds a question to a company and puts it in the first round of a kind it
 * suits in each of the company's processes. With no such round it waits,
 * not in a round yet.
 */
export function addCompanyQuestion(db: DatabaseSync, companyId: string, questionId: string): void {
  tx(db, () => {
    companyRow(db, companyId);
    if (!holdCompanyQuestion(db, companyId, questionId)) return;
    const stages = JSON.parse(get<{ stages: string }>(db, "SELECT stages FROM questions WHERE id = ?", questionId)!.stages) as string[];
    for (const process of all<{ id: string }>(db, "SELECT id FROM processes WHERE company_id = ? ORDER BY rowid", companyId)) {
      const round = processRounds(db, process.id).find((r) => stages.includes(r.stage));
      if (round) place(db, round.id, questionId);
    }
  });
}

export function removeCompanyQuestion(db: DatabaseSync, companyId: string, questionId: string): void {
  tx(db, () => {
    requireMember(db, companyId, questionId);
    const rounds = `(SELECT r.id FROM process_rounds r JOIN processes p ON p.id = r.process_id WHERE p.company_id = ?)`;
    run(
      db,
      `UPDATE process_rounds SET origin = 'own' WHERE origin = 'suggested' AND id IN (SELECT process_round_id FROM process_round_questions WHERE question_id = ?)
         AND id IN ${rounds}`,
      questionId, companyId,
    );
    run(
      db,
      `DELETE FROM process_round_questions WHERE question_id = ? AND process_round_id IN
         (SELECT r.id FROM process_rounds r JOIN processes p ON p.id = r.process_id WHERE p.company_id = ?)`,
      questionId, companyId,
    );
    run(db, "DELETE FROM company_questions WHERE company_id = ? AND question_id = ?", companyId, questionId);
  });
}

export function setCompanyPracticed(db: DatabaseSync, companyId: string, questionId: string, practiced: boolean): void {
  tx(db, () => {
    const company = companyRow(db, companyId);
    requireMember(db, companyId, questionId);
    const at = practiced ? now() : null;
    run(db, "UPDATE company_questions SET practiced_at = ? WHERE company_id = ? AND question_id = ?", at, companyId, questionId);
    if (at) run(db, "INSERT INTO practice_log (question_id, company, round, at) VALUES (?, ?, ?, ?)", questionId, company.name, "Company prep", at);
  });
}

export function saveCompanyNote(db: DatabaseSync, companyId: string, questionId: string, body: string): void {
  tx(db, () => {
    companyRow(db, companyId);
    requireMember(db, companyId, questionId);
    run(db, "UPDATE company_questions SET note = ? WHERE company_id = ? AND question_id = ?", body, companyId, questionId);
  });
}

// Rounds

function processRoundRow(db: DatabaseSync, id: string): { id: string; process_id: string } {
  const row = get<{ id: string; process_id: string }>(db, "SELECT id, process_id FROM process_rounds WHERE id = ?", id);
  if (!row) throw notFound("This round");
  return row;
}

/** Replaces every round of a process, holding each question for the company. */
export function writeRounds(db: DatabaseSync, processId: string, rounds: NewRound[]): void {
  const companyId = processCompany(db, processId);
  run(db, "DELETE FROM process_rounds WHERE process_id = ?", processId);
  rounds.forEach((round, ord) => {
    const id = newId();
    run(db, "INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES (?, ?, ?, ?, ?, ?)", id, processId, ord, round.name, round.stage, round.origin);
    round.questions.forEach((questionId) => {
      holdCompanyQuestion(db, companyId, questionId);
      place(db, id, questionId);
    });
  });
}

/** Usual rounds place eligible company questions; research holds wait for deliberate placement. */
function suggestedPlan(db: DatabaseSync, companyId: string, role: string): NewRound[] {
  const rounds = templateFor(role).map((round) => ({ ...round, origin: "suggested" as const, questions: [] as string[] }));
  for (const q of autoPlacementQuestions(db, companyId)) rounds.find((round) => q.stages.includes(round.stage))?.questions.push(q.id);
  return rounds;
}

export function addProcessRound(db: DatabaseSync, processId: string, name: string, stage: Stage): string {
  return tx(db, () => {
    const companyId = processCompany(db, processId);
    required(name, "round name");
    const { last } = get<{ last: number }>(db, "SELECT coalesce(max(ord), -1) AS last FROM process_rounds WHERE process_id = ?", processId)!;
    const id = newId();
    run(db, "INSERT INTO process_rounds (id, process_id, ord, name, stage, origin) VALUES (?, ?, ?, ?, ?, 'own')", id, processId, last + 1, name, stage);
    // Eligible waiting questions join this round; research holds require deliberate placement.
    for (const q of autoPlacementQuestions(db, companyId)) {
      const placed = get(
        db,
        `SELECT 1 FROM process_round_questions x JOIN process_rounds r ON r.id = x.process_round_id WHERE r.process_id = ? AND x.question_id = ?`,
        processId, q.id,
      );
      if (!placed && q.stages.includes(stage)) place(db, id, q.id);
    }
    return id;
  });
}

/** Any edit makes the round the person's own, which also clears its "suggested" label. confirm does that alone. */
export function updateProcessRound(db: DatabaseSync, id: string, change: { name?: string; stage?: Stage; confirm?: boolean }): void {
  processRoundRow(db, id);
  if (change.name === "") throw new AppError(400, "Name the round.");
  run(
    db, "UPDATE process_rounds SET name = coalesce(?, name), stage = coalesce(?, stage), origin = 'own' WHERE id = ?",
    change.name ?? null, change.stage ?? null, id,
  );
}

export function removeProcessRound(db: DatabaseSync, id: string): void {
  processRoundRow(db, id);
  run(db, "DELETE FROM process_rounds WHERE id = ?", id);
}

export function orderProcessRounds(db: DatabaseSync, processId: string, ids: string[]): void {
  tx(db, () => {
    processCompany(db, processId);
    const current = processRounds(db, processId).map((round) => round.id);
    if (ids.length !== current.length || !current.every((id) => ids.includes(id))) {
      throw new AppError(409, "The rounds changed in another window. Reload and try again.");
    }
    ids.forEach((id, ord) => run(db, "UPDATE process_rounds SET ord = ? WHERE id = ?", ord, id));
  });
}

export function setPrepared(db: DatabaseSync, processId: string, prepared: boolean): void {
  processCompany(db, processId);
  run(db, "UPDATE processes SET prepared = ? WHERE id = ?", prepared ? 1 : 0, processId);
}

export function linkProcessQuestion(db: DatabaseSync, roundId: string, questionId: string): void {
  tx(db, () => {
    const round = processRoundRow(db, roundId);
    holdCompanyQuestion(db, processCompany(db, round.process_id), questionId);
    place(db, roundId, questionId);
  });
}

export function unlinkProcessQuestion(db: DatabaseSync, roundId: string, questionId: string): void {
  processRoundRow(db, roundId);
  // Taking a question out of a template round is an edit: a round left empty on purpose is no longer a template to refill.
  // Employer-listed and own rounds keep their origin, and nothing changes when no link was there.
  if (run(db, "DELETE FROM process_round_questions WHERE process_round_id = ? AND question_id = ?", roundId, questionId) > 0) {
    run(db, "UPDATE process_rounds SET origin = 'own' WHERE id = ? AND origin = 'suggested'", roundId);
  }
}

// Roles

function newProcess(db: DatabaseSync, companyId: string, rounds: NewRound[], prepared: boolean): string {
  const id = newId();
  run(db, "INSERT INTO processes (id, company_id, prepared) VALUES (?, ?, ?)", id, companyId, prepared ? 1 : 0);
  writeRounds(db, id, rounds);
  return id;
}

/** Deletes a process once no role uses it. */
function dropIfUnused(db: DatabaseSync, processId: string): void {
  if (!get(db, "SELECT 1 FROM company_roles WHERE process_id = ?", processId)) run(db, "DELETE FROM processes WHERE id = ?", processId);
}

export function findRole(db: DatabaseSync, companyId: string, name: string): RoleRow | undefined {
  return get<RoleRow>(db, "SELECT * FROM company_roles WHERE company_id = ? AND name = ? COLLATE NOCASE ORDER BY name = ? DESC", companyId, name, name);
}

/** A new role starts with the usual rounds for it, not employer-confirmed. */
export function addRole(db: DatabaseSync, companyId: string, name: string): string {
  return tx(db, () => {
    companyRow(db, companyId);
    required(name, "role name");
    if (findRole(db, companyId, name)) throw new AppError(409, `${name} is already listed for this company.`);
    const id = newId();
    run(db, "INSERT INTO company_roles (id, company_id, name, process_id) VALUES (?, ?, ?, ?)", id, companyId, name, newProcess(db, companyId, suggestedPlan(db, companyId, name), false));
    return id;
  });
}

export function renameRole(db: DatabaseSync, id: string, name: string): void {
  const role = roleRow(db, id);
  required(name, "role name");
  const other = findRole(db, role.company_id, name);
  if (other && other.id !== id) throw new AppError(409, `${name} is already listed for this company.`);
  run(db, "UPDATE company_roles SET name = ? WHERE id = ?", name, id);
}

export function removeRole(db: DatabaseSync, id: string): void {
  tx(db, () => {
    const role = roleRow(db, id);
    run(db, "DELETE FROM company_roles WHERE id = ?", id);
    dropIfUnused(db, role.process_id);
  });
}

/**
 * A short code for what a confirmation is about: the rounds and prepared
 * questions on both sides and the roles that use them. If any of it changes
 * before the person confirms, the code no longer matches and they are asked again.
 */
function stageSettings(db: DatabaseSync, processId: string) {
  return all(db, "SELECT r.ord, s.parallel, s.done, s.minutes, s.notes FROM stage_prep s JOIN process_rounds r ON r.id=s.id WHERE r.process_id=? ORDER BY r.ord", processId);
}

function fingerprint(db: DatabaseSync, ...processIds: string[]): string {
  const state = processIds.map((id) => ({
    plan: processPlan(db, id), settings: stageSettings(db, id),
    prepared: get<{ prepared: number }>(db, "SELECT prepared FROM processes WHERE id = ?", id)?.prepared,
    roles: all<{ id: string; name: string }>(db, "SELECT id, name FROM company_roles WHERE process_id = ? ORDER BY id", id),
  }));
  return createHash("sha256").update(JSON.stringify(state)).digest("hex").slice(0, 24);
}

/**
 * Makes two roles share one process. Rounds that differ need a choice of which
 * to keep, confirmed with the code the refusal sent for exactly what was on
 * screen; the role whose rounds are not kept moves onto the other's process.
 */
export function shareRole(db: DatabaseSync, id: string, withId: string, keep?: "this" | "with", confirm?: string): void {
  tx(db, () => {
    const role = roleRow(db, id);
    const other = roleRow(db, withId);
    if (role.id === other.id || role.company_id !== other.company_id) throw new AppError(400, "Choose another role at the same company.");
    if (role.process_id === other.process_id) throw new AppError(409, `${role.name} and ${other.name} already share one process.`);
    const mine = processPlan(db, role.process_id);
    const theirs = processPlan(db, other.process_id);
    const identical = sameContent(mine, theirs) && JSON.stringify(stageSettings(db, role.process_id)) === JSON.stringify(stageSettings(db, other.process_id));
    if (!identical) {
      const code = fingerprint(db, role.process_id, other.process_id);
      if (keep === undefined || confirm !== code) {
        const named = (processId: string) => all<{ name: string }>(db, "SELECT name FROM company_roles WHERE process_id = ? ORDER BY rowid", processId).map((r) => r.name).join(", ");
        throw new AppError(409, `${named(role.process_id)} and ${named(other.process_id)} have different rounds or prepared questions. Choose which to keep.`, { confirm: code });
      }
    }
    const [moved, kept] = keep === "this" ? [other, role] : [role, other];
    // Only identical processes pool their Prepared mark; a chosen process keeps its own.
    if (identical && get<{ prepared: number }>(db, "SELECT prepared FROM processes WHERE id = ?", moved.process_id)!.prepared === 1) setPrepared(db, kept.process_id, true);
    run(db, "UPDATE company_roles SET process_id = ? WHERE id = ?", kept.process_id, moved.id);
    dropIfUnused(db, moved.process_id);
  });
}

/** Gives a role its own copy of a process it shares, questions included. */
export function separateRole(db: DatabaseSync, id: string): void {
  tx(db, () => {
    const role = roleRow(db, id);
    const sharing = get<{ n: number }>(db, "SELECT count(*) AS n FROM company_roles WHERE process_id = ?", role.process_id)!.n;
    if (sharing < 2) throw new AppError(409, `${role.name} already has a process of its own.`);
    const prepared = get<{ prepared: number }>(db, "SELECT prepared FROM processes WHERE id = ?", role.process_id)!.prepared === 1;
    const copy = newProcess(db, role.company_id, processPlan(db, role.process_id), prepared);
    run(db, `INSERT INTO stage_prep SELECT b.id, s.parallel, s.done, s.minutes, s.notes
      FROM stage_prep s JOIN process_rounds a ON a.id=s.id JOIN process_rounds b ON b.ord=a.ord
      WHERE a.process_id=? AND b.process_id=?`, role.process_id, copy);
    run(db, "UPDATE company_roles SET process_id = ? WHERE id = ?", copy, id);
  });
}

/** A process still exactly as a new role started: not prepared, the usual rounds in order, holding no questions. */
function untouched(db: DatabaseSync, processId: string): boolean {
  const process = get<{ prepared: number }>(db, "SELECT prepared FROM processes WHERE id = ?", processId)!;
  const plan = processPlan(db, processId);
  const roles = all<{ name: string }>(db, "SELECT name FROM company_roles WHERE process_id = ?", processId);
  return process.prepared === 0 && plan.every((round) => round.origin === "suggested" && round.questions.length === 0)
    && roles.every((role) => sameRounds(plan, templateFor(role.name)));
}

/**
 * Replaces the rounds a role uses with a job's. Anything the person has
 * prepared there, including questions placed in rounds that keep the same
 * names, is only replaced after they confirm with the code the refusal sent,
 * which names the rounds, questions and roles they were shown.
 */
export function replaceRoleRounds(db: DatabaseSync, companyId: string, name: string, rounds: NewRound[], confirm?: string): void {
  tx(db, () => {
    const role = findRole(db, companyId, name);
    if (!role) {
      // A Replace confirmed against a role that has since been renamed or removed must not create the old one.
      if (confirm) throw new AppError(409, `${name} is no longer a role at this company. Review the job's rounds, then ask again.`);
      run(db, "INSERT INTO company_roles (id, company_id, name, process_id) VALUES (?, ?, ?, ?)", newId(), companyId, name, newProcess(db, companyId, rounds, true));
      return;
    }
    if (sameContent(processPlan(db, role.process_id), rounds)) {
      setPrepared(db, role.process_id, true);
      return;
    }
    if (!untouched(db, role.process_id) || stageSettings(db, role.process_id).length) {
      const code = createHash("sha256").update(fingerprint(db, role.process_id) + JSON.stringify(rounds)).digest("hex").slice(0, 24);
      if (confirm !== code) {
        const sharing = all<{ name: string }>(db, "SELECT name FROM company_roles WHERE process_id = ? ORDER BY rowid", role.process_id).map((r) => r.name);
        throw new AppError(
          409,
          `${role.name} already has prepared rounds at this company${sharing.length > 1 ? `, shared by ${sharing.join(", ")}` : ""}. Replace them with this job's rounds?`,
          { confirm: code },
        );
      }
    }
    writeRounds(db, role.process_id, rounds);
    setPrepared(db, role.process_id, true);
  });
}

/**
 * The rounds a new job starts with: its own role's first, then Any role's,
 * then the usual ones for the role, which are saved as a new role. Rounds that
 * are still an untouched template get suggested questions for this job alone.
 */
export function roundsForRole(db: DatabaseSync, companyId: string, role: string): NewRound[] {
  const found = findRole(db, companyId, role) ?? findRole(db, companyId, "Any role") ?? roleRow(db, (addRole(db, companyId, role), findRole(db, companyId, role)!.id));
  const rounds = processPlan(db, found.process_id);
  if (get<{ prepared: number }>(db, "SELECT prepared FROM processes WHERE id = ?", found.process_id)!.prepared === 1) return rounds;
  // Only an untouched template is filled in; a round the person confirmed or edited is copied as saved, even when empty.
  const taken = new Set(rounds.flatMap((round) => round.questions));
  return rounds.map((round) => (round.origin === "suggested" && round.questions.length === 0
    ? { ...round, questions: suggestQuestions(db, round.stage, role, taken) } : round));
}

/**
 * Questions the company holds for this kind of round: those in its rounds, the
 * role's own first, then eligible waiting questions; research holds require placement first.
 */
export function preparedFor(db: DatabaseSync, companyId: string, role: string, stage: Stage): string[] {
  const own = findRole(db, companyId, role);
  const placed = all<{ question_id: string }>(
    db,
    `SELECT x.question_id FROM process_round_questions x JOIN process_rounds r ON r.id = x.process_round_id JOIN processes p ON p.id = r.process_id
     WHERE p.company_id = ? AND r.stage = ? ORDER BY p.id = ? DESC, p.rowid, r.ord, x.ord`,
    companyId, stage, own?.process_id ?? "",
  ).map((row) => row.question_id);
  const waiting = autoPlacementQuestions(db, companyId).filter((q) => q.stages.includes(stage) && !q.retired && !isPlaced(db, companyId, q.id)).map((q) => q.id);
  return [...placed, ...waiting].filter((id, index, ids) => ids.indexOf(id) === index);
}

function isPlaced(db: DatabaseSync, companyId: string, questionId: string): boolean {
  return !!get(
    db,
    `SELECT 1 FROM process_round_questions x JOIN process_rounds r ON r.id = x.process_round_id JOIN processes p ON p.id = r.process_id
     WHERE p.company_id = ? AND x.question_id = ?`,
    companyId, questionId,
  );
}

export function companyNotes(db: DatabaseSync, companyId: string): Map<string, { note: string; practicedAt: string | null }> {
  return new Map(
    all<{ question_id: string; note: string; practiced_at: string | null }>(
      db, "SELECT question_id, note, practiced_at FROM company_questions WHERE company_id = ?", companyId,
    ).map((row) => [row.question_id, { note: row.note, practicedAt: row.practiced_at }]),
  );
}
