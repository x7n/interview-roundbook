import { GOAL_STEPS, type GoalDetail, type GoalStep } from "./types.ts";

export const DATED_GOAL_STEPS = ["research", "apply", "practice", "interview"] as const;
export type DatedGoalStep = (typeof DATED_GOAL_STEPS)[number];
export const GOAL_LABELS: Record<GoalStep, string> = { research: "Research", apply: "Apply", practice: "Practice", interview: "Interview", offer: "Offer", start: "Start" };

const DAY_MS = 86_400_000;
export const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
export const addDays = (day: string, count: number): string => new Date((dayNumber(day) + count) * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from);

export function timeline(goal: Pick<GoalDetail, "dates" | "setOn">, today: string): { steps: GoalStep[]; position: number } {
  const steps = [...GOAL_STEPS].sort((a, b) => goal.dates[a].date.localeCompare(goal.dates[b].date));
  const points: { date: string; position: number }[] = [];
  for (let i = 0; i < steps.length;) {
    let end = i + 1;
    const date = goal.dates[steps[i]!].date;
    while (end < steps.length && goal.dates[steps[end]!].date === date) end++;
    points.push({ date, position: (i + end) / (2 * steps.length) });
    i = end;
  }
  const first = points[0]!;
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

export function suggestedDates(setOn: string, offerBy: string): Record<DatedGoalStep, string> {
  const span = daysBetween(setOn, offerBy);
  return Object.fromEntries(DATED_GOAL_STEPS.map((step, i) => [step, addDays(setOn, Math.round(((i + 1) * span) / 5))])) as Record<DatedGoalStep, string>;
}
