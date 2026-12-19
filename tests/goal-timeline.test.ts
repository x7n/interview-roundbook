// Intent: issue #27 requires out-of-order and coincident goal dates to display coherently.
import assert from "node:assert/strict";
import { test } from "node:test";
import { timeline } from "../shared/goal.ts";
import type { GoalDetail } from "../shared/types.ts";

const goal: Pick<GoalDetail, "timing" | "setOn" | "dates"> = {
  timing: "start",
  setOn: "2027-01-01",
  dates: {
    research: { date: "2027-01-12", edited: true },
    apply: { date: "2027-01-08", edited: true },
    practice: { date: "2027-01-08", edited: true },
    interview: { date: "2027-04-20", edited: true },
    offer: { date: null, edited: false },
    start: { date: "2027-04-17", edited: true },
  },
};

// The Offer step has no date and stands just before Start (INR-11).
test("milestones follow due dates and today uses the midpoint of coincident milestones", () => {
  const result = timeline(goal, "2027-01-08");
  assert.deepEqual(result.steps, ["apply", "practice", "research", "offer", "start", "interview"]);
  assert.equal(result.position, 1 / 6);
  assert.ok(Math.abs(timeline(goal, "2027-01-10").position! - 7 / 24) < 1e-12);
  assert.equal(timeline(goal, "2026-12-30").position, 0);
  assert.equal(timeline(goal, "2027-05-01").position, 11 / 12);
});

// Intent: issue #27's coincident dates: the Offer step standing before Start must not split a shared day.
test("today sits midway across a day that Start shares with another step", () => {
  const shared = { ...goal, dates: { ...goal.dates, interview: { date: "2027-04-17", edited: true } } };
  const result = timeline(shared, "2027-04-17");
  assert.deepEqual(result.steps, ["apply", "practice", "research", "interview", "offer", "start"]);
  assert.equal(result.position, 3 / 4);
});

// Intent: INR-11's approved spec: with Anytime the six steps stand in their usual order with no Today mark.
test("an Anytime goal keeps the usual step order and has no place for today, whatever dates it keeps", () => {
  assert.deepEqual(timeline({ ...goal, timing: "anytime" }, "2027-01-08"), { steps: ["research", "apply", "practice", "interview", "offer", "start"], position: null });
});
