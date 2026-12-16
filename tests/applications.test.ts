// Intent: the Applications page follows every job from the first match to the
// offer, and each count is the length of the list it opens (INR-7 builder's spec).
import assert from "node:assert/strict";
import { test } from "node:test";
import { place, tally } from "../shared/applications.ts";
import type { Applications, ApplicationJob, PositionDetail } from "../shared/types.ts";
import { position, startApp, type App } from "./support.ts";

const load = (app: App) => app.api<Applications>("GET", "/api/applications");
const result = (app: App, roundId: string, body: object) => app.api<PositionDetail>("PUT", `/api/rounds/${roundId}/result`, body);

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
  const shape = async () => {
    const counts = tally((await load(app)).applied);
    return { applied: counts.applied.length, past: counts.pastFirst.length, going: counts.going.length, offers: counts.offers.length,
      stages: counts.stages.map((s) => [s.stage, s.movedOn.length, s.there.length, s.ended.length]) };
  };

  assert.deepEqual((await load(app)).notApplied.map((row) => row.id), [job.id]);
  assert.equal((await shape()).applied, 0);

  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  assert.deepEqual(await shape(), { applied: 1, past: 0, going: 1, offers: 0, stages: [] });
  const waiting = (await load(app)).applied[0]!;
  assert.equal(place(waiting.status, waiting.rounds, waiting.atRound).waiting, true);

  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  assert.deepEqual((await shape()).stages, [["screen", 0, 1, 0]]);

  await result(app, screen, { result: "passed" });
  assert.deepEqual(await shape(), { applied: 1, past: 1, going: 1, offers: 0, stages: [["screen", 1, 0, 0], ["system-design", 0, 1, 0]] });
  await result(app, design, { result: "passed" });
  await result(app, team, { result: "passed", status: "Offer" });
  const done = await shape();
  assert.equal(done.offers, 1);
  assert.equal(done.going, 0);
  assert.deepEqual(done.stages.map((s) => s.slice(2)), [[0, 0], [0, 0], [0, 0]]);
  assert.deepEqual((await load(app)).notApplied, []);
});

test("a job ended at a round counts under Ended there, leaves Still going, and undoing restores it", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  await app.api("POST", `/api/positions/${job.id}/heard-back`);
  const before = tally((await load(app)).applied);
  await result(app, job.rounds[0]!.id, { result: "passed" });
  await result(app, job.rounds[1]!.id, { result: "ended" });
  const ended = tally((await load(app)).applied);
  assert.deepEqual([ended.going.length, ended.applied.length, ended.stages.find((s) => s.stage === job.rounds[1]!.stage)!.ended.length], [0, 1, 1]);
  await result(app, job.rounds[1]!.id, { result: null });
  await result(app, job.rounds[0]!.id, { result: null });
  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  await app.api("PUT", `/api/positions/${job.id}/stage`, { roundId: null });
  const [back, now] = [await load(app), tally((await load(app)).applied)];
  assert.equal(place(back.applied[0]!.status, back.applied[0]!.rounds, back.applied[0]!.atRound).waiting, true);
  assert.deepEqual([now.going.length, now.stages.length], [1, 0]);
  assert.equal(before.going.length, 1);
});

test("a job already Interviewing says Stage not set until a round is picked, and a pick is refused once results exist", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Interviewing" });
  const unset = (await load(app)).applied[0]!;
  const at = place(unset.status, unset.rounds, unset.atRound);
  assert.equal(at.stageNotSet, true);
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

test("Heard back is refused unless the job is Applied", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await assert.rejects(app.api("POST", `/api/positions/${job.id}/heard-back`), { status: 409 });
  await assert.rejects(app.api("POST", "/api/positions/missing/heard-back"), { status: 404 });
});

test("place reads results the way the server saves them", () => {
  const rounds = (...results: (null | "passed" | "ended")[]): ApplicationJob["rounds"] =>
    results.map((result, i) => ({ id: `r${i}`, name: `R${i}`, stage: i === 0 ? "screen" : "coding", result }));
  assert.deepEqual(place("Interviewing", rounds(null, "passed", null), null), { state: "going", passed: 2, at: 2, endedAt: null, stageNotSet: false, waiting: false, pastFirst: true });
  assert.equal(place("Interviewing", rounds("passed", "ended"), null).endedAt, 1);
  assert.equal(place("Interviewing", rounds("passed", "passed"), null).stageNotSet, false);
  assert.equal(place("Rejected", rounds("passed", null), null).endedAt, 1);
  assert.equal(place("Offer", rounds(null, null), null).pastFirst, true);
});
