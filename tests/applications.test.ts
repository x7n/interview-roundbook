// Intent: the Applications page follows every job from the first match to the
// offer, and each count is the length of the list it opens (INR-7 builder's spec).
import assert from "node:assert/strict";
import { test } from "node:test";
import { path, place, tally, wasApplied } from "../shared/applications.ts";
import type { Applications, ApplicationJob, PositionDetail } from "../shared/types.ts";
import { generalResume, position, startApp, type App } from "./support.ts";
import { run, touchPosition } from "../server/db.ts";

const load = (app: App) => app.api<Applications>("GET", "/api/applications");
const detail = (app: App, id: string) => app.api<PositionDetail>("GET", `/api/positions/${id}`);
const result = (app: App, roundId: string, body: object) => app.api<PositionDetail>("PUT", `/api/rounds/${roundId}/result`, body);
const setStatus = (app: App, id: string, status: string) => app.api("PATCH", `/api/positions/${id}`, { status });
const shape = async (app: App) => {
  const counts = tally((await load(app)).applied);
  return {
    applied: counts.applied.length, past: counts.pastFirst.length, going: counts.going.length, offers: counts.offers.length,
    stages: counts.stages.map((s) => [s.stage, s.movedOn.length, s.there.length, s.ended.length]),
  };
};
/** Records a real submission, which is what moves a job to Applied. */
async function send(app: App, id: string): Promise<void> {
  const version = await generalResume(app);
  await app.api("POST", `/api/positions/${id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
}
const rounds = (...results: (null | "passed" | "ended")[]): ApplicationJob["rounds"] =>
  results.map((result, i) => ({ id: `r${i}`, name: `R${i}`, stage: i === 0 ? "screen" : "coding", result }));

test("a new workspace has no jobs and no counts", async (t) => {
  const app = await startApp(t);
  const empty = await load(app);
  assert.deepEqual(empty, { applied: [], notApplied: [] });
  const counts = tally(empty.applied);
  assert.deepEqual([counts.applied, counts.pastFirst, counts.going, counts.offers, counts.stages].map((list) => list.length), [0, 0, 0, 0, 0]);
});

test("a job goes from Interested to Offer and each press changes the counts and lists together", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];

  assert.deepEqual((await load(app)).notApplied.map((row) => row.id), [job.id]);
  assert.equal((await shape(app)).applied, 0);

  await send(app, job.id);
  assert.deepEqual(await shape(app), { applied: 1, past: 0, going: 1, offers: 0, stages: [] });
  assert.equal((await load(app)).applied[0]!.appliedOn, "2026-12-10");
  assert.deepEqual((await load(app)).notApplied, []);

  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  assert.deepEqual((await shape(app)).stages, [["screen", 0, 1, 0]]);
  await result(app, screen, { result: "passed" });
  assert.deepEqual(await shape(app), { applied: 1, past: 1, going: 1, offers: 0, stages: [["screen", 1, 0, 0], ["system-design", 0, 1, 0]] });
  await result(app, design, { result: "passed" });
  // The last pass alone is not an offer: the person still chooses how the process ended.
  await result(app, team, { result: "passed" });
  assert.deepEqual([(await shape(app)).going, (await shape(app)).offers], [1, 0]);
  await setStatus(app, job.id, "Offer");
  const done = await shape(app);
  assert.deepEqual([done.going, done.offers, done.past], [0, 1, 1]);
  assert.deepEqual(done.stages.map((s) => s.slice(2)), [[0, 0], [0, 0], [0, 0]]);
});

test("a job ended at a round counts under Ended there and leaves Still going", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await send(app, job.id);
  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  await result(app, job.rounds[0]!.id, { result: "passed" });
  await result(app, job.rounds[1]!.id, { result: "ended" });
  const ended = tally((await load(app)).applied);
  assert.deepEqual([ended.going.length, ended.applied.length, ended.stages.find((s) => s.stage === job.rounds[1]!.stage)!.ended.length], [0, 1, 1]);
});

test("undo restores the whole state from before one move, including after the final pass", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await send(app, job.id);
  const state = async () => {
    const d = await detail(app, job.id);
    return { status: d.status, atRound: d.atRound, results: d.rounds.map((r) => r.result), counts: await shape(app) };
  };
  /** Takes back the move that answered `moved`, to the state the job had before it. */
  const undo = (before: { status: string; atRound: string | null }, moved: PositionDetail, roundId: string | null) =>
    app.api("POST", `/api/positions/${job.id}/undo`, { ...before, expected: moved.updatedAt, roundId });

  // Heard back, then undo.
  const applied = await state();
  const heard = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`);
  assert.equal((await state()).status, "Interviewing");
  await undo({ status: "Applied", atRound: null }, heard, null);
  assert.deepEqual(await state(), applied);

  // Pass every round, then undo only the final pass.
  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  await result(app, job.rounds[0]!.id, { result: "passed" });
  await result(app, job.rounds[1]!.id, { result: "passed" });
  const beforeLast = await state();
  const last = job.rounds[2]!.id;
  const finalPass = await result(app, last, { result: "passed" });
  assert.notDeepEqual(await state(), beforeLast);
  await undo({ status: "Interviewing", atRound: beforeLast.atRound }, finalPass, last);
  assert.deepEqual(await state(), beforeLast);

  // An outcome, then undo: back to Interviewing with nothing else touched.
  await result(app, last, { result: "passed" });
  const allPassed = await state();
  const offer = await app.api<PositionDetail>("PATCH", `/api/positions/${job.id}`, { status: "Offer" });
  assert.equal((await state()).counts.offers, 1);
  await undo({ status: "Interviewing", atRound: allPassed.atRound }, offer, null);
  assert.deepEqual(await state(), allPassed);

  // Unknown values are refused and change nothing.
  const closed = await app.api<PositionDetail>("PATCH", `/api/positions/${job.id}`, { status: "Rejected" });
  await assert.rejects(undo({ status: "Nonsense", atRound: null }, closed, null), { status: 400 });
  await assert.rejects(undo({ status: "Interviewing", atRound: null }, closed, "missing"), { status: 404 });
  assert.equal((await detail(app, job.id)).status, "Rejected");
});

test("an undo is refused once anything else has changed the job since the move", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await send(app, job.id);
  const undo = (moved: PositionDetail) => app.api("POST", `/api/positions/${job.id}/undo`, { status: "Applied", atRound: null, roundId: null, expected: moved.updatedAt });
  const heard = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`);
  // Another window picks a different round after the move.
  await new Promise((resolve) => setTimeout(resolve, 3));
  await app.api("PUT", `/api/positions/${job.id}/stage`, { roundId: job.rounds[1]!.id });
  await assert.rejects(undo(heard), { status: 409 });
  const after = await detail(app, job.id);
  assert.deepEqual([after.status, after.atRound], ["Interviewing", job.rounds[1]!.id]);
  // A pass recorded after the move is kept too.
  await new Promise((resolve) => setTimeout(resolve, 3));
  const passed = await result(app, job.rounds[0]!.id, { result: "passed" });
  await new Promise((resolve) => setTimeout(resolve, 3));
  await result(app, job.rounds[1]!.id, { result: "passed" });
  await assert.rejects(undo(passed), { status: 409 });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => r.result), ["passed", "passed", null]);
});

test("a move made from an out-of-date row is refused and changes nothing", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await send(app, job.id);
  const heard = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`, { expected: (await detail(app, job.id)).updatedAt });
  const stale = heard.updatedAt;
  // Another window records a pass; the older window then presses Ended on the same round.
  await result(app, job.rounds[0]!.id, { result: "passed", expected: stale });
  await assert.rejects(result(app, job.rounds[0]!.id, { result: "ended", expected: stale }), { status: 409 });
  await assert.rejects(app.api("PATCH", `/api/positions/${job.id}`, { status: "Rejected", expected: stale }), { status: 409 });
  await assert.rejects(app.api("PUT", `/api/positions/${job.id}/stage`, { roundId: job.rounds[1]!.id, expected: stale }), { status: 409 });
  const after = await detail(app, job.id);
  assert.deepEqual([after.status, after.rounds.map((r) => r.result)], ["Interviewing", ["passed", null, null]]);
});

test("a job's revision never repeats, even when the clock has not moved past the last write", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  // A revision in the future stands in for a clock that has not advanced since the last write.
  const ahead = new Date(Date.now() + 60_000).toISOString();
  run(app.workspace.db, "UPDATE positions SET updated_at = ? WHERE id = ?", ahead, job.id);
  touchPosition(app.workspace.db, job.id);
  const first = (await detail(app, job.id)).updatedAt;
  touchPosition(app.workspace.db, job.id);
  const second = (await detail(app, job.id)).updatedAt;
  assert.deepEqual([first, second], [new Date(Date.parse(ahead) + 1).toISOString(), new Date(Date.parse(ahead) + 2).toISOString()]);
});

test("a job still waiting for an answer can be Rejected or Withdrawn without crediting a round", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await send(app, job.id);
  await setStatus(app, job.id, "Rejected");
  const view = (await load(app)).applied[0]!;
  assert.deepEqual(view.rounds.map((r) => r.result), [null, null, null]);
  const at = place(view.status, view.rounds, view.atRound);
  assert.deepEqual([at.state, at.endedAt, at.at], ["ended", null, null]);
  assert.deepEqual((await shape(app)).stages, []);
});

test("a job already Interviewing says Stage not set until a round is picked, and a pick is refused once results exist", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await setStatus(app, job.id, "Interviewing");
  const unset = (await load(app)).applied[0]!;
  assert.equal(place(unset.status, unset.rounds, unset.atRound).stageNotSet, true);
  assert.equal(tally([unset]).stages.length, 0);

  const picked = await app.api<PositionDetail>("PUT", `/api/positions/${job.id}/stage`, { roundId: job.rounds[1]!.id });
  assert.equal(picked.atRound, job.rounds[1]!.id);
  const placed = (await load(app)).applied[0]!;
  assert.equal(place(placed.status, placed.rounds, placed.atRound).at, 1);
  assert.deepEqual(tally([placed]).stages.map((s) => [s.stage, s.there.length]), [["system-design", 1]]);

  await result(app, job.rounds[0]!.id, { result: "passed" });
  await assert.rejects(app.api("PUT", `/api/positions/${job.id}/stage`, { roundId: job.rounds[2]!.id }), { status: 409 });
  await assert.rejects(app.api("PUT", `/api/positions/${job.id}/stage`, { roundId: "missing" }), { status: 404 });
});

test("a job with no rounds that heard back is Interviewing with no stage, and Heard back needs Applied", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await assert.rejects(app.api("POST", `/api/positions/${job.id}/heard-back`), { status: 409 });
  await assert.rejects(app.api("POST", "/api/positions/missing/heard-back"), { status: 404 });
  for (const round of job.rounds) await app.api("DELETE", `/api/rounds/${round.id}`);
  await send(app, job.id);
  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  const bare = (await load(app)).applied[0]!;
  assert.deepEqual([bare.status, bare.rounds.length, place(bare.status, bare.rounds, bare.atRound).stageNotSet], ["Interviewing", 0, true]);
});

test("two rounds of one kind count the job once, by the last of them it reached", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await send(app, job.id);
  await app.api("POST", `/api/positions/${job.id}/rounds`, { name: "Second screen", stage: "screen" });
  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  const kinds = (await detail(app, job.id)).rounds.map((r) => r.stage);
  assert.deepEqual(kinds, ["screen", "system-design", "behavioral", "screen"]);
  await result(app, job.rounds[0]!.id, { result: "passed" });
  assert.deepEqual((await shape(app)).stages, [["screen", 1, 0, 0], ["system-design", 0, 1, 0]]);
  await result(app, job.rounds[2]!.id, { result: "passed" });
  assert.deepEqual((await shape(app)).stages, [["screen", 0, 1, 0], ["system-design", 1, 0, 0], ["behavioral", 1, 0, 0]]);
});

test("place and path read results the way the server saves them", () => {
  assert.deepEqual(place("Interviewing", rounds("passed", "passed", null), null), { state: "going", passed: 2, at: 2, endedAt: null, stageNotSet: false, waiting: false, allPassed: false, pastFirst: true });
  assert.equal(place("Interviewing", rounds("passed", "passed"), null).allPassed, true);
  // A job set back to Interested with no pass is never asked for an outcome.
  assert.equal(place("Interested", rounds(null, null), null).allPassed, false);
  assert.equal(place("Interviewing", rounds("passed", "ended"), null).endedAt, 1);
  assert.equal(place("Interviewing", rounds("passed", "passed"), null).stageNotSet, false);
  assert.equal(place("Rejected", rounds("passed", null), null).endedAt, 1);
  // An Offer set by hand is not a recorded pass.
  assert.equal(place("Offer", rounds(null, null), null).pastFirst, false);

  const steps = (status: Parameters<typeof place>[0], r: ApplicationJob["rounds"], atRound: string | null, workflow: Record<number, "done" | "now" | "todo" | "skipped">) =>
    path({ status, rounds: r, atRound, steps: { 3: "done", 4: "todo", 5: "todo", 6: "todo", 7: "todo", ...workflow } }, status !== "Interested");
  const current = (list: ReturnType<typeof path>) => list.filter((s) => s.state === "now").map((s) => s.name);
  // Interviewing by status alone: prep steps are skipped, not current, and no step claims to be current.
  assert.deepEqual(current(steps("Interviewing", rounds(null, null), null, { 4: "now" })), []);
  assert.deepEqual(steps("Interviewing", rounds(null, null), null, { 4: "now" }).slice(0, 4).map((s) => s.state), ["skipped", "skipped", "skipped", "done"]);
  // A direct submission keeps its skipped prep steps skipped and waits at Applied.
  assert.deepEqual(current(steps("Applied", rounds(null, null), null, { 4: "skipped", 5: "skipped", 6: "done", 7: "now" })), ["Applied"]);
  assert.deepEqual(current(steps("Interested", rounds(null), null, { 4: "now" })), ["Match"]);
  // A job set back to Interested keeps its saved round but is at no round and no Offer.
  const back = rounds("passed", null);
  assert.deepEqual(current(steps("Interested", back, back[1]!.id, { 4: "now" })), ["Match"]);
  assert.deepEqual(current(steps("Interested", rounds("passed", "passed"), null, { 4: "now" })), ["Match"]);
  assert.deepEqual(current(steps("Interviewing", rounds("passed", null), null, { 4: "done", 5: "done", 6: "done" })), ["R1"]);
  assert.deepEqual(current(steps("Interviewing", rounds("passed", "passed"), null, { 4: "done", 5: "done", 6: "done" })), ["Offer"]);
});

test("a closed job counts as applied only with evidence it went past Interested", async (t) => {
  assert.equal(wasApplied({ status: "Rejected", history: ["Interested", "Rejected"], sent: false, results: 0 }), false);
  assert.equal(wasApplied({ status: "Withdrawn", history: ["Interested", "Withdrawn"], sent: false, results: 0 }), false);
  assert.equal(wasApplied({ status: "Rejected", history: ["Interested", "Applied", "Rejected"], sent: false, results: 0 }), true);
  assert.equal(wasApplied({ status: "Rejected", history: ["Interested", "Rejected"], sent: false, results: 1 }), true);
  assert.equal(wasApplied({ status: "Withdrawn", history: ["Interested", "Withdrawn"], sent: true, results: 0 }), true);
  assert.equal(wasApplied({ status: "Interested", history: ["Interested"], sent: false, results: 0 }), false);

  const app = await startApp(t);
  const closed = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const sent = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await setStatus(app, closed.id, "Rejected");
  await setStatus(app, sent.id, "Applied");
  await setStatus(app, sent.id, "Rejected");
  const view = await load(app);
  assert.deepEqual(view.applied.map((j) => j.company), ["Finch Works"]);
  assert.deepEqual(view.notApplied.map((row) => [row.company, row.status]), [["Alder Labs", "Rejected"]]);
  assert.equal((await shape(app)).applied, 1);
  const steps = path(await detail(app, closed.id), false);
  assert.equal(steps.find((s) => s.name === "Applied")!.state, "todo");
});
