import type { DatabaseSync } from "node:sqlite";
import { DATED_GOAL_STEPS as DATED, dayNumber, dueDate, suggestedDates, type DatedGoalStep as Dated } from "../shared/goal.ts";
export { suggestedDates } from "../shared/goal.ts";
import { GOAL_STEPS, type GoalDetail, type GoalOwnStep, type GoalStep, type GoalTarget, type GoalTiming } from "../shared/types.ts";
import { addCompany, addRole, findRole, matchingCompanies } from "./companies.ts";
import { all, get, newId, run, tx } from "./db.ts";
import { AppError } from "./errors.ts";
import { checkDay } from "./positions.ts";

const MIN_DAYS = 5;

export interface GoalInput {
  timing: string;
  /** Read only when the timing is a start date; Anytime leaves every saved date as it is. */
  startBy: string;
  /** A step left out keeps its saved date; null resets it to the suggestion. */
  dates: Partial<Record<Dated, string | null>>;
  /** A target already saved is named by its role id and kept even when the role or company was renamed; names are for additions. */
  targets: { roleId?: string; companyId?: string; company?: string; role?: string }[];
  /** Saying so is the only way to replace a goal that was reached. */
  replace?: boolean;
}

interface GoalRow {
  set_on: string;
  timing: GoalTiming;
  start_by: string | null;
  research_by: string | null;
  apply_by: string | null;
  practice_by: string | null;
  interview_by: string | null;
  reached_on: string | null;
}

export const today = (): string => new Date().toLocaleDateString("sv-SE");

function goalRow(db: DatabaseSync): GoalRow | undefined {
  return get<GoalRow>(db, "SELECT * FROM goal WHERE id = 1");
}

function openGoal(db: DatabaseSync): GoalRow {
  const row = goalRow(db);
  if (!row) throw new AppError(409, "Set a goal first.");
  return row;
}

/** The saved goal with its targets and own steps, or null when none is set. */
export function readGoal(db: DatabaseSync): GoalDetail | null {
  const row = goalRow(db);
  if (!row) return null;
  const suggested = row.start_by === null ? null : suggestedDates(row.set_on, row.start_by);
  const dates = Object.fromEntries(
    DATED.map((step) => [step, { date: row[`${step}_by`] ?? suggested?.[step] ?? null, edited: row[`${step}_by`] !== null }]),
  ) as GoalDetail["dates"];
  dates.offer = { date: null, edited: false };
  dates.start = { date: row.start_by, edited: row.start_by !== null };
  const targets = all<GoalTarget>(
    db,
    `SELECT t.role_id AS roleId, c.id AS companyId, c.name AS company, r.name AS role
     FROM goal_targets t JOIN company_roles r ON r.id = t.role_id JOIN companies c ON c.id = r.company_id ORDER BY t.ord`,
  );
  const ownSteps = all<GoalOwnStep>(db, "SELECT id, text, step, due, done_on AS doneOn FROM goal_steps ORDER BY ord");
  return { setOn: row.set_on, timing: row.timing, startBy: row.start_by, reachedOn: row.reached_on, dates, targets, ownSteps };
}

/** The columns to write for the chosen timing. Anytime writes no date, so a new goal has none and a saved one keeps its own. */
function datesToSave(input: GoalInput, setOn: string, open: GoalRow | undefined): Record<string, string | null> {
  if (input.timing === "anytime") return { timing: input.timing };
  if (input.timing !== "start") throw new AppError(400, "Choose Anytime or By a start date.");
  if (!input.startBy) throw new AppError(400, "Choose a start date, or pick Anytime.");
  const start = checkDay(input.startBy);
  if (dayNumber(start) - dayNumber(setOn) < MIN_DAYS) throw new AppError(400, `Set the start date at least ${MIN_DAYS} days after the day the goal was set.`);
  const columns: Record<string, string | null> = { timing: input.timing, start_by: start };
  for (const step of DATED) {
    const date = input.dates[step] !== undefined ? input.dates[step]! : (open?.[`${step}_by`] ?? null);
    columns[`${step}_by`] = date === null ? null : checkDay(date);
  }
  return columns;
}
function findCompany(db: DatabaseSync, name: string): string {
  const matches = matchingCompanies(db, name);
  if (matches.length > 1) throw new AppError(409, `More than one saved company matches ${name}. Choose a company explicitly; nothing was changed.`);
  return matches[0]?.id ?? addCompany(db, name);
}

/**
 * Saves the goal and its targets in one step. A goal already reached is replaced
 * only when the request says so, so an edit made before it was reached cannot erase it,
 * and a request to start a new goal never edits one that is open.
 * A target kept by role id is never looked up by name again; a company or role named
 * for the first time is added with the company pages' own rules, or reused when listed.
 */
export function saveGoal(db: DatabaseSync, input: GoalInput): GoalDetail {
  return tx(db, () => {
    const existing = goalRow(db);
    const open = existing && existing.reached_on === null ? existing : undefined;
    if (existing && !open && !input.replace) {
      throw new AppError(409, "This goal was already reached. Choose Set a new goal to start another; nothing was changed.");
    }
    if (open && input.replace) {
      throw new AppError(409, "A goal is already open, perhaps started in another window. Reload to see it; nothing was changed.");
    }
    const setOn = open?.set_on ?? today();
    if (input.targets.length === 0) throw new AppError(400, "Choose at least one company and position to aim for.");
    const columns = datesToSave(input, setOn, open);
    const names = Object.keys(columns);
    if (existing && !open) run(db, "DELETE FROM goal");

    const wanted = new Set<string>();
    for (const { roleId, companyId: selectedCompanyId, company, role } of input.targets) {
      if (roleId) {
        if (!get(db, "SELECT 1 FROM company_roles WHERE id = ?", roleId)) {
          throw new AppError(409, "A position in this goal was removed from its company. Reload the goal and try again; nothing was changed.");
        }
        wanted.add(roleId);
        continue;
      }
      if (!company || !role) throw new AppError(400, "Name the company and the position for every target.");
      if (selectedCompanyId && !get(db, "SELECT 1 FROM companies WHERE id = ?", selectedCompanyId)) {
        throw new AppError(409, "A selected company was removed. Reload and choose a company; nothing was changed.");
      }
      const companyId = selectedCompanyId ?? findCompany(db, company);
      wanted.add((findRole(db, companyId, role) ?? { id: addRole(db, companyId, role) }).id);
    }

    if (open) {
      run(db, `UPDATE goal SET ${names.map((name) => `${name} = ?`).join(", ")} WHERE id = 1`, ...Object.values(columns));
    } else {
      run(db, `INSERT INTO goal (id, set_on, ${names.join(", ")}) VALUES (1, ?, ${names.map(() => "?").join(", ")})`, setOn, ...Object.values(columns));
    }
    for (const { role_id } of all<{ role_id: string }>(db, "SELECT role_id FROM goal_targets")) {
      if (!wanted.delete(role_id)) run(db, "DELETE FROM goal_targets WHERE role_id = ?", role_id);
    }
    let ord = get<{ n: number }>(db, "SELECT coalesce(max(ord), -1) + 1 AS n FROM goal_targets")!.n;
    for (const roleId of wanted) {
      if (run(db, "INSERT INTO goal_targets (role_id, ord) VALUES (?, ?)", roleId, ord) === 1) ord++;
    }
    return readGoal(db)!;
  });
}

/** Removes the goal, its targets and its own steps. Companies, roles, questions, notes and marks stay. */
export function removeGoal(db: DatabaseSync): void {
  run(db, "DELETE FROM goal");
}

export function markReached(db: DatabaseSync): GoalDetail {
  const goal = openGoal(db);
  if (goal.reached_on !== null) throw new AppError(409, "This goal is already reached.");
  run(db, "UPDATE goal SET reached_on = ? WHERE id = 1", today());
  return readGoal(db)!;
}

export function addOwnStep(db: DatabaseSync, input: { text: string; step: string; due?: string }): GoalDetail {
  return tx(db, () => {
    const goal = openGoal(db);
    if (goal.reached_on !== null) throw new AppError(409, "This goal is already reached. Set a new goal to add steps.");
    if (!input.text) throw new AppError(400, "Write what the step is.");
    if (!(GOAL_STEPS as readonly string[]).includes(input.step)) throw new AppError(400, "Choose the step it belongs to.");
    const step = input.step as GoalStep;
    const due = input.due ? checkDay(input.due) : dueDate(readGoal(db)!, step);
    const ord = get<{ n: number }>(db, "SELECT coalesce(max(ord), -1) + 1 AS n FROM goal_steps")!.n;
    run(db, "INSERT INTO goal_steps (id, ord, text, step, due) VALUES (?, ?, ?, ?, ?)", newId(), ord, input.text, step, due);
    return readGoal(db)!;
  });
}

export function tickOwnStep(db: DatabaseSync, id: string, done: boolean): GoalDetail {
  if (run(db, "UPDATE goal_steps SET done_on = ? WHERE id = ?", done ? today() : null, id) === 0) {
    throw new AppError(404, "This step was not found. It may have been removed.");
  }
  return readGoal(db)!;
}

export function removeOwnStep(db: DatabaseSync, id: string): GoalDetail | null {
  if (run(db, "DELETE FROM goal_steps WHERE id = ?", id) === 0) throw new AppError(404, "This step was not found. It may have been removed.");
  return readGoal(db);
}
