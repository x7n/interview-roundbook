// Intent: each round of a job records passed or ended with its date, and that
// moves the job's status the way the company-data plan says it should.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PositionDetail } from "../shared/types.ts";
import { position, startApp, type App } from "./support.ts";

const detail = (app: App, id: string) => app.api<PositionDetail>("GET", `/api/positions/${id}`);
const result = (app: App, roundId: string, body: object) => app.api<PositionDetail>("PUT", `/api/rounds/${roundId}/result`, body);

test("a result passes the earlier rounds, moves the job to Interviewing and can be undone", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];
  assert.equal(job.status, "Interested");

  const second = await result(app, design, { result: "passed", on: "2026-12-10" });
  assert.deepEqual(second.rounds.map((r) => [r.result, r.resultOn]), [["passed", "2026-12-10"], ["passed", "2026-12-10"], [null, null]]);
  assert.equal(second.status, "Interviewing");
  assert.deepEqual(second.statusEvents.map((e) => e.status), ["Interviewing", "Interested"]);
  assert.equal(second.statusAsk, null);

  const last = await result(app, team, { result: "passed", on: "2026-12-12" });
  assert.equal(last.statusAsk, "offer");
  assert.equal(last.status, "Interviewing");
  const offer = await result(app, team, { result: "passed", on: "2026-12-12", status: "Offer" });
  assert.deepEqual([offer.status, offer.statusAsk], ["Offer", null]);

  await result(app, team, { result: null });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => [r.result, r.implied]), [["passed", true], ["passed", false], [null, false]]);
  assert.equal((await detail(app, job.id)).status, "Offer");
  // The first round has no result of its own, so there is nothing to clear on it; clearing the one that implied it does.
  assert.equal((await result(app, screen, { result: null })).rounds[0]!.resultOn, "2026-12-10");
  assert.deepEqual((await result(app, design, { result: null })).rounds.map((r) => r.result), [null, null, null]);
});

test("an ended round asks Rejected or Withdrawn and a job past that keeps its status", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  const ended = await result(app, job.rounds[1]!.id, { result: "ended", on: "2026-12-11" });
  assert.deepEqual([ended.status, ended.statusAsk, ended.rounds[0]!.result, ended.rounds[1]!.result], ["Interviewing", "ended", "passed", "ended"]);
  await assert.rejects(result(app, job.rounds[1]!.id, { result: "ended", status: "Offer" }), { status: 400 });
  await assert.rejects(result(app, job.rounds[1]!.id, { result: "passed", status: "Rejected" }), { status: 400 });
  const rejected = await result(app, job.rounds[1]!.id, { result: "ended", on: "2026-12-11", status: "Withdrawn" });
  assert.deepEqual([rejected.status, rejected.statusAsk], ["Withdrawn", null]);

  const other = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${other.id}`, { status: "Rejected" });
  assert.equal((await result(app, other.rounds[0]!.id, { result: "passed", on: "2026-12-01" })).status, "Rejected");
});

test("a result needs a real date, and today by default", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  for (const on of ["2026-13-01", "2026-02-30", "12/10/2026", "yesterday"]) {
    await assert.rejects(result(app, job.rounds[0]!.id, { result: "passed", on }), { status: 400 }, on);
  }
  await assert.rejects(result(app, job.rounds[0]!.id, { result: "won" }), { status: 400 });
  await assert.rejects(result(app, "missing", { result: "passed" }), { status: 404 });
  const today = new Date().toLocaleDateString("sv-SE");
  assert.equal((await result(app, job.rounds[0]!.id, { result: "passed" })).rounds[0]!.resultOn, today);
});

test("Offer follows the last round only, and an ended round is the last result a job can hold", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];
  await assert.rejects(result(app, design, { result: "passed", status: "Offer" }), { status: 400 });
  assert.equal((await detail(app, job.id)).rounds[1]!.result, null);

  await result(app, design, { result: "ended", on: "2026-12-10" });
  await assert.rejects(result(app, team, { result: "passed", on: "2026-12-12" }), { status: 409, message: /System design is recorded as ended/ });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => r.result), ["passed", "ended", null]);
  await result(app, design, { result: null });
  await result(app, team, { result: "passed", on: "2026-12-12" });
  await assert.rejects(result(app, screen, { result: "ended" }), { status: 409, message: /later round already has a result/ });
});

test("clearing a result undoes the passes it implied and keeps results recorded on their own and the chosen status", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];
  await result(app, design, { result: "passed", on: "2026-12-10" });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => r.result), ["passed", "passed", null]);
  assert.deepEqual((await result(app, design, { result: null })).rounds.map((r) => r.result), [null, null, null]);

  await result(app, screen, { result: "passed", on: "2026-12-08" });
  await result(app, design, { result: "passed", on: "2026-12-10" });
  await result(app, team, { result: "passed", on: "2026-12-12" });
  // A middle result cleared while a later one stays: the round still follows from the later one.
  assert.deepEqual((await result(app, design, { result: null })).rounds.map((r) => [r.result, r.resultOn, r.implied]), [
    ["passed", "2026-12-08", false], ["passed", "2026-12-12", true], ["passed", "2026-12-12", false],
  ]);
  await result(app, design, { result: "passed", on: "2026-12-10" });
  await result(app, design, { result: null });
  await result(app, team, { result: null });
  await app.api("PATCH", `/api/positions/${job.id}`, { status: "Applied" });
  const cleared = await result(app, team, { result: null });
  assert.deepEqual(cleared.rounds.map((r) => [r.result, r.resultOn]), [["passed", "2026-12-08"], [null, null], [null, null]]);
  assert.equal((await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).statusEvents[0]!.status, "Applied");
  assert.equal(cleared.status, "Applied");
});

test("rounds cannot be reordered so that one with a result follows an ended round", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];
  await result(app, design, { result: "ended", on: "2026-12-10" });
  await result(app, screen, { result: "passed", on: "2026-12-09" });
  await assert.rejects(app.api("PUT", `/api/positions/${job.id}/rounds/order`, { ids: [design, screen, team] }), { status: 409, message: /must stay after/ });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => r.id), [screen, design, team]);
  assert.deepEqual((await app.api<PositionDetail>("PUT", `/api/positions/${job.id}/rounds/order`, { ids: [screen, design, team] })).rounds.map((r) => r.result), ["passed", "ended", null]);
});

test("deleting the round that supplied a pass removes that pass and keeps results recorded on their own", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const [screen, design, team] = job.rounds.map((r) => r.id) as [string, string, string];
  await result(app, screen, { result: "passed", on: "2026-12-08" });
  await result(app, team, { result: "passed", on: "2026-12-12" });
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => [r.result, r.implied]), [["passed", false], ["passed", true], ["passed", false]]);
  await app.api("DELETE", `/api/rounds/${team}`);
  assert.deepEqual((await detail(app, job.id)).rounds.map((r) => [r.id, r.result, r.implied]), [[screen, "passed", false], [design, null, false]]);
});
