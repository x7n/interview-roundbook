// Intent: the captain's goal-data spec. One open job goal holds target companies with positions, an offer-by date,
// a start-by date, four step dates and own steps. It survives a restart, a backup and a restore, reuses the company
// pages' companies and roles, and removing any part of it never removes a company, role, question, note or mark.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyDetail, GoalDetail } from "../shared/types.ts";
import { suggestedDates, today } from "../server/goal.ts";
import { position, startApp, tempHome, type App } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const plus = (days: number, from = today()): string => new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const goalOf = async (app: App) => (await app.api<{ goal: GoalDetail | null }>("GET", "/api/goal")).goal;
const save = (app: App, body: Record<string, unknown>) => app.api<{ goal: GoalDetail }>("PUT", "/api/goal", body);
const refused = async (call: Promise<unknown>, status: number, message: RegExp) => {
  await assert.rejects(call, (error: Error & { status: number }) => error.status === status && message.test(error.message));
};
const A = { offerBy: plus(70), startBy: plus(100) };

async function existing(app: App) {
  const { id } = await app.api("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Software Engineer" });
  return id as string;
}

test("a goal with an existing and a new company is saved, read back in the order added and starts as suggestions", async (t) => {
  const app = await startApp(t);
  const alder = await existing(app);
  const before = await app.api<CompanyDetail>("GET", `/api/companies/${alder}`);
  const { goal } = await save(app, { ...A, targets: [{ company: "alder labs", role: "software engineer" }, { company: "Juniper Maps", role: "Engineering Manager" }] });
  assert.deepEqual(goal.targets.map((x) => [x.company, x.role]), [["Alder Labs", "Software Engineer"], ["Juniper Maps", "Engineering Manager"]]);
  assert.equal(goal.targets[0]!.roleId, before.roles[0]!.id);
  assert.equal(goal.setOn, today());
  const suggested = suggestedDates(today(), plus(70));
  assert.deepEqual(Object.values(suggested), [plus(14), plus(28), plus(42), plus(56)]);
  assert.deepEqual(goal.dates.research, { date: plus(14), edited: false });
  assert.deepEqual(goal.dates.interview, { date: plus(56), edited: false });
  assert.deepEqual(goal.dates.offer, { date: plus(70), edited: true });
  assert.deepEqual(goal.dates.start, { date: plus(100), edited: true });
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 2);
  assert.deepEqual(await app.api("GET", `/api/companies/${alder}`), before);
});

test("an edited step date stays put when the offer date moves, and a suggestion moves with it", async (t) => {
  const app = await startApp(t);
  await save(app, { ...A, dates: { apply: plus(20) }, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const { goal } = await save(app, { offerBy: plus(100), startBy: plus(130), dates: { apply: plus(20) }, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  assert.deepEqual(goal.dates.apply, { date: plus(20), edited: true });
  assert.deepEqual(goal.dates.research, { date: plus(20), edited: false });
  assert.deepEqual(goal.dates.practice, { date: plus(60), edited: false });
  assert.equal(goal.setOn, today());
});

test("the goal, a target, a role rename and a shared process never remove a company, role, question, note or mark", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PUT", `/api/questions/${QUESTION}/answer`, { body: "Queue, worker" });
  await app.api("PUT", `/api/positions/${job.id}/notes/${QUESTION}`, { body: "One region" });
  const [alder] = await app.api<{ id: string }[]>("GET", "/api/companies");
  await app.api("PUT", `/api/companies/${alder!.id}/questions/${QUESTION}`);
  await app.api("PUT", `/api/companies/${alder!.id}/questions/${QUESTION}/practiced`, { practiced: true });
  const detail = () => app.api<CompanyDetail>("GET", `/api/companies/${alder!.id}`);
  const snapshot = async () => ({ company: await detail(), board: await app.api("GET", "/api/board"), question: await app.api("GET", `/api/questions/${QUESTION}`) });
  const before = await snapshot();
  const role = before.company.roles.find((r) => r.name === "Backend Engineer")!;

  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Backend Engineer" }, { company: "Alder Labs", role: "Data Engineer" }] });
  await app.api("PATCH", `/api/roles/${role.id}`, { name: "Platform Engineer" });
  assert.deepEqual((await goalOf(app))!.targets.map((x) => x.role), ["Platform Engineer", "Data Engineer"]);
  const withNew = await snapshot();

  const { goal } = await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Data Engineer" }] });
  assert.deepEqual(goal.targets.map((x) => x.role), ["Data Engineer"]);
  assert.deepEqual(await snapshot(), withNew);

  await app.api("DELETE", "/api/goal");
  assert.equal(await goalOf(app), null);
  assert.deepEqual(await snapshot(), withNew);
  assert.deepEqual(await app.api("GET", "/api/questions/" + QUESTION).then((q: any) => q.answer), "Queue, worker");
});

test("removing a role or a company removes its target and only that", async (t) => {
  const app = await startApp(t);
  const alder = await existing(app);
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }, { company: "Juniper Maps", role: "Data Engineer" }, { company: "Reed Health", role: "Engineering Manager" }] });
  const companies = await app.api<{ id: string; name: string }[]>("GET", "/api/companies");
  const juniper = companies.find((c) => c.name === "Juniper Maps")!;
  const juniperRole = (await app.api<CompanyDetail>("GET", `/api/companies/${juniper.id}`)).roles[0]!;
  await app.api("DELETE", `/api/roles/${juniperRole.id}`);
  assert.deepEqual((await goalOf(app))!.targets.map((x) => x.company), ["Alder Labs", "Reed Health"]);
  const reed = companies.find((c) => c.name === "Reed Health")!;
  await app.api("DELETE", `/api/companies/${reed.id}`);
  assert.deepEqual((await goalOf(app))!.targets.map((x) => x.company), ["Alder Labs"]);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${alder}`)).roles.length, 1);
  assert.ok((await goalOf(app))!.offerBy);
});

test("own steps are added, ticked, unticked and removed, and a step without a date takes its step's date", async (t) => {
  const app = await startApp(t);
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const step = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Ask a former teammate for a referral", step: "apply" })).goal.ownSteps[0]!;
  assert.deepEqual({ ...step, id: "" }, { id: "", text: "Ask a former teammate for a referral", step: "apply", due: plus(28), doneOn: null });
  const dated = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Mock interview", step: "practice", due: plus(5) })).goal;
  assert.deepEqual(dated.ownSteps.map((x) => x.text), ["Ask a former teammate for a referral", "Mock interview"]);
  assert.equal((await app.api<{ goal: GoalDetail }>("PUT", `/api/goal/steps/${step.id}`, { done: true })).goal.ownSteps[0]!.doneOn, today());
  assert.equal((await app.api<{ goal: GoalDetail }>("PUT", `/api/goal/steps/${step.id}`, { done: false })).goal.ownSteps[0]!.doneOn, null);
  assert.deepEqual((await app.api<{ goal: GoalDetail }>("DELETE", `/api/goal/steps/${step.id}`)).goal.ownSteps.map((x) => x.text), ["Mock interview"]);
  await refused(app.api("POST", "/api/goal/steps", { text: "", step: "apply" }), 400, /Write what/);
  await refused(app.api("POST", "/api/goal/steps", { text: "x", step: "nap" }), 400, /Choose the step/);
  await refused(app.api("PUT", `/api/goal/steps/${step.id}`, { done: true }), 404, /not found/);
});

test("marking the goal reached keeps it, and saving again starts a new goal with none of the old steps", async (t) => {
  const app = await startApp(t);
  await refused(app.api("POST", "/api/goal/reached"), 409, /Set a goal first/);
  await refused(app.api("POST", "/api/goal/steps", { text: "x", step: "apply" }), 409, /Set a goal first/);
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  await app.api("POST", "/api/goal/steps", { text: "Old step", step: "apply" });
  assert.equal((await app.api<{ goal: GoalDetail }>("POST", "/api/goal/reached")).goal.reachedOn, today());
  await refused(app.api("POST", "/api/goal/reached"), 409, /already reached/);
  await refused(app.api("POST", "/api/goal/steps", { text: "x", step: "apply" }), 409, /already reached/);
  const { goal } = await save(app, { offerBy: plus(30), startBy: plus(40), targets: [{ company: "Reed Health", role: "Engineering Manager" }] });
  assert.equal(goal.reachedOn, null);
  assert.deepEqual(goal.ownSteps, []);
  assert.deepEqual(goal.targets.map((x) => x.company), ["Reed Health"]);
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 2);
});

test("a goal that breaks a rule is refused with a plain message and creates nothing", async (t) => {
  const app = await startApp(t);
  const target = [{ company: "New Co", role: "Software Engineer" }];
  await refused(save(app, { ...A, targets: [] }), 400, /at least one company/);
  await refused(save(app, { offerBy: plus(4), startBy: plus(30), targets: target }), 400, /at least 5 days/);
  await refused(save(app, { offerBy: plus(70), startBy: plus(69), targets: target }), 400, /Start by/);
  await refused(save(app, { ...A, dates: { research: plus(30), apply: plus(20) }, targets: target }), 400, /in order/);
  await refused(save(app, { ...A, dates: { interview: plus(71) }, targets: target }), 400, /in order/);
  await refused(save(app, { ...A, offerBy: "soon", targets: target }), 400, /year-month-day/);
  await refused(save(app, { ...A, targets: [{ company: "New Co", role: "" }] }), 400, /Name the company/);
  assert.equal(await goalOf(app), null);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  const { goal } = await save(app, { offerBy: plus(5), startBy: plus(5), targets: target });
  assert.equal(goal.dates.research.date, plus(1));
  assert.equal(goal.dates.interview.date, plus(4));
});

test("a refused save leaves the saved goal as it was", async (t) => {
  const app = await startApp(t);
  const saved = (await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] })).goal;
  await refused(save(app, { offerBy: plus(70), startBy: plus(40), targets: [{ company: "Reed Health", role: "X" }] }), 400, /Start by/);
  assert.deepEqual(await goalOf(app), saved);
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 1);
});

test("the goal survives a restart, a backup and a restore into another workspace", async (t) => {
  const home = tempHome(t);
  const app = await startApp(t, { home });
  await existing(app);
  await save(app, { ...A, dates: { research: plus(10) }, targets: [{ company: "Alder Labs", role: "Software Engineer" }, { company: "Juniper Maps", role: "Engineering Manager" }] });
  await app.api("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply", due: plus(12) });
  const saved = await goalOf(app);
  await app.stop();

  const again = await startApp(t, { home });
  assert.deepEqual(await goalOf(again), saved);
  const backup = Buffer.from(await (await again.raw("GET", "/api/backup")).arrayBuffer());

  const other = await startApp(t);
  assert.equal(await goalOf(other), null);
  assert.equal((await other.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
  assert.deepEqual(await goalOf(other), saved);
  await save(other, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
});

test("restoring a backup made before any goal removes the goal of the workspace it replaces", async (t) => {
  const app = await startApp(t);
  const empty = Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const { keptAs } = await (await app.raw("POST", "/api/restore", { body: new Uint8Array(empty) })).json();
  assert.equal(await goalOf(app), null);
  assert.ok(keptAs);
});
