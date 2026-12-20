import { GOAL_STEPS, type GoalDetail, type GoalStep } from "./types.ts";

export const DATED_GOAL_STEPS = ["research", "apply", "practice", "interview"] as const;
export type DatedGoalStep = (typeof DATED_GOAL_STEPS)[number];
export const GOAL_LABELS: Record<GoalStep, string> = { research: "Research", apply: "Apply", practice: "Practice", interview: "Interview", offer: "Offer", start: "Start" };

/**
 * Sent by the page on its requests. A request without it comes from a page loaded before the saved goal's format
 * changed: on Goal it would fail on a goal with no dates, sometimes after its change was already saved. Such a
 * page's Openings ignores a refused Goal read, so its company list is refused too, which it does report.
 */
export const GOAL_CLIENT_HEADER = "x-roundbook-goal-format";
export const GOAL_CLIENT = "7";

const DAY_MS = 86_400_000;
export const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
export const addDays = (day: string, count: number): string => new Date((dayNumber(day) + count) * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from);

/** The day a step is due, or none: Anytime keeps the saved dates out of sight, and Offer never has one. */
export function dueDate(goal: Pick<GoalDetail, "timing" | "dates">, step: GoalStep): string | null {
  return goal.timing === "start" ? goal.dates[step].date : null;
}

/** The steps in the order the timeline draws them, and where today falls along them; no place when nothing is dated. */
export function timeline(goal: Pick<GoalDetail, "timing" | "dates" | "setOn">, today: string): { steps: GoalStep[]; position: number | null } {
  const dated = GOAL_STEPS.flatMap((step) => { const date = dueDate(goal, step); return date === null ? [] : [{ step, date }]; });
  if (dated.length === 0) return { steps: [...GOAL_STEPS], position: null };
  const steps: GoalStep[] = dated.sort((a, b) => a.date.localeCompare(b.date)).map(({ step }) => step);
  steps.splice(steps.indexOf("start"), 0, "offer");
  // A day's marker sits midway between its first and last steps, which Offer can stand between.
  const points = [...new Set(dated.map(({ date }) => date))].map((date) => {
    const at = steps.flatMap((step, i) => dueDate(goal, step) === date ? [i] : []);
    return { date, position: (at[0]! + at[at.length - 1]! + 1) / (2 * steps.length) };
  });  const first = points[0]!;
  if (today < first.date) {
    const span = daysBetween(goal.setOn, first.date);
    return { steps, position: span > 0 ? Math.max(0, first.position * daysBetween(goal.setOn, today) / span) : 0 };
  }
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1]!, next = points[i]!;
    if (today < next.date) return { steps, position: previous.position + (next.position - previous.position) * daysBetween(previous.date, today) / daysBetween(previous.date, next.date) };
  }
  return { steps, position: points[points.length - 1]!.position };
}

/** One to four sixths of the way to the start date; the last third is left for offers and notice. */
export function suggestedDates(setOn: string, startBy: string): Record<DatedGoalStep, string> {
  const span = daysBetween(setOn, startBy);
  return Object.fromEntries(DATED_GOAL_STEPS.map((step, i) => [step, addDays(setOn, Math.round(((i + 1) * span) / 6))])) as Record<DatedGoalStep, string>;
}
