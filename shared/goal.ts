import type { GoalStep } from "./types.ts";

export const DATED_GOAL_STEPS = ["research", "apply", "practice", "interview"] as const;
export type DatedGoalStep = (typeof DATED_GOAL_STEPS)[number];
export const GOAL_LABELS: Record<GoalStep, string> = { research: "Research", apply: "Apply", practice: "Practice", interview: "Interview", offer: "Offer", start: "Start" };

const DAY_MS = 86_400_000;
export const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
export const addDays = (day: string, count: number): string => new Date((dayNumber(day) + count) * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from);

export function suggestedDates(setOn: string, offerBy: string): Record<DatedGoalStep, string> {
  const span = daysBetween(setOn, offerBy);
  return Object.fromEntries(DATED_GOAL_STEPS.map((step, i) => [step, addDays(setOn, Math.round(((i + 1) * span) / 5))])) as Record<DatedGoalStep, string>;
}
