import type { DatabaseSync } from "node:sqlite";
import { GOAL_STEPS, type GoalDetail, type GoalOwnStep, type GoalStep, type GoalTarget } from "../shared/types.ts";
import { addCompany, addRole, findRole } from "./companies.ts";
import { all, get, newId, run, tx } from "./db.ts";
import { AppError } from "./errors.ts";
import { checkDay } from "./positions.ts";

/** The steps whose dates can be set on their own; Offer and Start use the goal's two dates. */
const DATED = ["research", "apply", "practice", "interview"] as const;
type Dated = (typeof DATED)[number];

const MIN_DAYS = 5;
const DAY_MS = 86_400_000;

export interface GoalInput {
  offerBy: string;
  startBy: string;
  /** A step left out keeps its saved date; null resets it to the suggestion. */
  dates: Partial<Record<Dated, string | null>>;
  /** A target already saved is named by its role id and kept even when the role or company was renamed; names are for additions. */
  targets: { roleId?: string; company?: string; role?: string }[];
  /** Saying so is the only way to replace a goal that was reached. */
  replace?: boolean;
}

interface GoalRow {
  set_on: string;
  offer_by: string;
  start_by: string;
  research_by: string | null;
  apply_by: string | null;
  practice_by: string | null;
  interview_by: string | null;
  reached_on: string | null;
}

export const today = (): string => new Date().toLocaleDateString("sv-SE");

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const dayOf = (number: number): string => new Date(number * DAY_MS).toISOString().slice(0, 10);

/** The set day plus one to four fifths of the days to the offer date, rounded. */
export function suggestedDates(setOn: string, offerBy: string): Record<Dated, string> {
  const span = dayNumber(offerBy) - dayNumber(setOn);
  return Object.fromEntries(DATED.map((step, i) => [step, dayOf(dayNumber(setOn) + Math.round(((i + 1) * span) / 5))])) as Record<Dated, string>;
}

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
  const suggested = suggestedDates(row.set_on, row.offer_by);
  const dates = Object.fromEntries(
    DATED.map((step) => [step, { date: row[`${step}_by`] ?? suggested[step], edited: row[`${step}_by`] !== null }]),
  ) as GoalDetail["dates"];
  dates.offer = { date: row.offer_by, edited: true };
  dates.start = { date: row.start_by, edited: true };
  const targets = all<GoalTarget>(
    db,
    `SELECT t.role_id AS roleId, c.id AS companyId, c.name AS company, r.name AS role
     FROM goal_targets t JOIN company_roles r ON r.id = t.role_id JOIN companies c ON c.id = r.company_id ORDER BY t.ord`,
  );
  const ownSteps = all<GoalOwnStep>(db, "SELECT id, text, step, due, done_on AS doneOn FROM goal_steps ORDER BY ord");
  return { setOn: row.set_on, offerBy: row.offer_by, startBy: row.start_by, reachedOn: row.reached_on, dates, targets, ownSteps };
}

function checkInput(input: GoalInput, setOn: string, saved: (string | null)[]): void {
  if (input.targets.length === 0) throw new AppError(400, "Choose at least one company and position to aim for.");
  const offer = checkDay(input.offerBy);
  const start = checkDay(input.startBy);
  if (dayNumber(offer) - dayNumber(setOn) < MIN_DAYS) throw new AppError(400, `Set the offer date at least ${MIN_DAYS} days after the day the goal was set, so each step has a day.`);
  if (dayNumber(start) < dayNumber(offer)) throw new AppError(400, "Start by must be on or after the offer date.");
  const suggested = suggestedDates(setOn, offer);
  const chosen = DATED.map((step, i) => (saved[i] === null ? suggested[step] : checkDay(saved[i]!)));
  const sequence = [...chosen, offer];
  for (let i = 1; i < sequence.length; i++) {
    if (dayNumber(sequence[i]!) < dayNumber(sequence[i - 1]!)) throw new AppError(400, "Step dates must run in order: Research, Apply, Practice, Interview, then the offer date.");
  }
}

function findCompany(db: DatabaseSync, name: string): string {
  return get<{ id: string }>(db, "SELECT id FROM companies WHERE name = ?", name)?.id ?? addCompany(db, name);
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
    const dates = DATED.map((step) => (input.dates[step] !== undefined ? input.dates[step]! : (open?.[`${step}_by`] ?? null)));
    checkInput(input, setOn, dates);
    if (existing && !open) run(db, "DELETE FROM goal");

    const wanted = new Set<string>();
    for (const { roleId, company, role } of input.targets) {
      if (roleId) {
        if (!get(db, "SELECT 1 FROM company_roles WHERE id = ?", roleId)) {
          throw new AppError(409, "A position in this goal was removed from its company. Reload the goal and try again; nothing was changed.");
        }
        wanted.add(roleId);
        continue;
      }
      if (!company || !role) throw new AppError(400, "Name the company and the position for every target.");
      const companyId = findCompany(db, company);
      wanted.add((findRole(db, companyId, role) ?? { id: addRole(db, companyId, role) }).id);
    }

    if (open) {
      run(db, "UPDATE goal SET offer_by = ?, start_by = ?, research_by = ?, apply_by = ?, practice_by = ?, interview_by = ? WHERE id = 1", input.offerBy, input.startBy, ...dates);
    } else {
      run(db, "INSERT INTO goal (id, set_on, offer_by, start_by, research_by, apply_by, practice_by, interview_by) VALUES (1, ?, ?, ?, ?, ?, ?, ?)", setOn, input.offerBy, input.startBy, ...dates);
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
    const due = input.due ? checkDay(input.due) : readGoal(db)!.dates[step].date;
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
