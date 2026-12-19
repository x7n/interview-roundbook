// Intent: the captain's goal-data spec. One open job goal holds target companies with positions, Anytime or a
// start date, four step dates and own steps. It survives a restart, a backup and a restore, reuses the company
// pages' companies and roles, and removing any part of it never removes a company, role, question, note or mark.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompanyDetail, GoalDetail, GoalTarget } from "../shared/types.ts";
import { suggestedDates, today } from "../server/goal.ts";
import { position, startApp, tempHome, type App } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const plus = (days: number, from = today()): string => new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const goalOf = async (app: App) => (await app.api<{ goal: GoalDetail | null }>("GET", "/api/goal")).goal;
const save = (app: App, body: Record<string, unknown>) => app.api<{ goal: GoalDetail }>("PUT", "/api/goal", body);
const refused = async (call: Promise<unknown>, status: number, message: RegExp) => {
  await assert.rejects(call, (error: Error & { status: number }) => error.status === status && message.test(error.message));
};
/** A company page as it stood apart from which roles the goal targets, which is the one thing a goal changes there. */
const apart = (c: CompanyDetail) => ({ ...c, roles: c.roles.map(({ inGoal: _, ...role }) => role) });
const starting = (days: number) => ({ timing: "start", startBy: plus(days) });
const A = starting(120);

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
  const suggested = suggestedDates(today(), plus(120));
  assert.deepEqual(Object.values(suggested), [plus(20), plus(40), plus(60), plus(80)]);
  assert.deepEqual(goal.dates.research, { date: plus(20), edited: false });
  assert.deepEqual(goal.dates.interview, { date: plus(80), edited: false });
  assert.deepEqual(goal.dates.offer, { date: null, edited: false });
  assert.deepEqual(goal.dates.start, { date: plus(120), edited: true });
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 2);
  assert.deepEqual(apart(await app.api("GET", `/api/companies/${alder}`)), apart(before));
  assert.deepEqual((await app.api<CompanyDetail>("GET", `/api/companies/${alder}`)).roles.map((r) => r.inGoal), [true]);
});

test("a start-date edit that leaves a step date out keeps it; null resets it; a suggestion moves with the start date", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  await save(app, { ...A, dates: { apply: plus(20), practice: plus(45) }, targets });
  const kept = (await save(app, { ...starting(150), targets })).goal;
  assert.deepEqual(kept.dates.apply, { date: plus(20), edited: true });
  assert.deepEqual(kept.dates.practice, { date: plus(45), edited: true });
  assert.deepEqual(kept.dates.research, { date: plus(25), edited: false });
  assert.deepEqual(kept.dates.interview, { date: plus(100), edited: false });
  assert.equal(kept.setOn, today());
  const reset = (await save(app, { ...starting(150), dates: { apply: null }, targets })).goal;
  assert.deepEqual(reset.dates.apply, { date: plus(50), edited: false });
  assert.deepEqual(reset.dates.practice, { date: plus(45), edited: true });
  await save(app, { ...starting(30), targets });
  assert.deepEqual((await goalOf(app))!.dates.practice, { date: plus(45), edited: true });
});

test("an edit opened before the goal was reached cannot erase it, and a new goal needs the request to say so", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  await save(app, { ...A, targets });
  await app.api("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply" });
  const reached = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/reached")).goal;
  await refused(save(app, { ...A, targets }), 409, /already reached/);
  assert.deepEqual(await goalOf(app), reached);
  assert.equal(reached.ownSteps.length, 1);
  const fresh = (await save(app, { ...starting(40), targets, replace: true })).goal;
  assert.deepEqual([fresh.reachedOn, fresh.ownSteps, fresh.setOn], [null, [], today()]);
  const other = [{ company: "Reed Health", role: "Engineering Manager" }];
  await refused(save(app, { ...starting(60), targets: other, replace: true }), 409, /already open/);
  assert.deepEqual(await goalOf(app), fresh);
});

test("a stale edit keeps targets by role id and never recreates a renamed or removed company or role", async (t) => {
  const app = await startApp(t);
  const alder = await existing(app);
  await app.api("POST", `/api/companies/${alder}/roles`, { name: "Data Engineer" });
  const read = (await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }, { company: "Alder Labs", role: "Data Engineer" }] })).goal;
  const [software, data] = read.targets as [GoalTarget, GoalTarget];
  await app.api("PATCH", `/api/companies/${alder}`, { name: "Alder Works" });
  await app.api("PATCH", `/api/roles/${software.roleId}`, { name: "Platform Engineer" });
  const stale = read.targets.map(({ roleId, company, role }) => ({ roleId, company, role }));
  const after = (await save(app, { ...starting(130), targets: stale })).goal;
  assert.deepEqual(after.targets.map((x) => [x.roleId, x.company, x.role]), [[software.roleId, "Alder Works", "Platform Engineer"], [data.roleId, "Alder Works", "Data Engineer"]]);
  assert.equal(after.startBy, plus(130));
  assert.deepEqual((await app.api<{ name: string }[]>("GET", "/api/companies")).map((c) => c.name), ["Alder Works"]);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${alder}`)).roles.length, 2);

  await app.api("DELETE", `/api/roles/${data.roleId}`);
  await refused(save(app, { ...A, targets: stale }), 409, /removed from its company/);
  assert.deepEqual((await goalOf(app))!.targets.map((x) => x.role), ["Platform Engineer"]);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${alder}`)).roles.length, 1);
});

test("an edit keeps both roles that now share a process, moves dates and keeps a ticked own step", async (t) => {
  const app = await startApp(t);
  const alder = await existing(app);
  await app.api("POST", `/api/companies/${alder}/roles`, { name: "Software Developer" });
  const first = (await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }, { company: "Alder Labs", role: "Software Developer" }] })).goal;
  const step = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply" })).goal.ownSteps[0]!;
  await app.api("PUT", `/api/goal/steps/${step.id}`, { done: true });
  const [one, two] = first.targets as [GoalTarget, GoalTarget];
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${alder}`);
  assert.notEqual(detail.roles.find((r) => r.id === one.roleId)!.processId, detail.roles.find((r) => r.id === two.roleId)!.processId);
  await app.api("POST", `/api/roles/${two.roleId}/share`, { with: one.roleId, keep: "this" });
  const shared = await app.api<CompanyDetail>("GET", `/api/companies/${alder}`);
  assert.equal(new Set(shared.roles.map((r) => r.processId)).size, 1);
  const edited = (await save(app, { ...starting(95), dates: { research: plus(3) }, targets: first.targets })).goal;
  assert.deepEqual(edited.targets.map((x) => x.roleId), [one.roleId, two.roleId]);
  assert.deepEqual([edited.startBy, edited.dates.research.date], [plus(95), plus(3)]);
  assert.deepEqual(edited.ownSteps.map((x) => [x.text, x.doneOn]), [["Ask for a referral", today()]]);
}
);

test("the goal, a target, a role rename and a shared process never remove a company, role, question, note or mark", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PUT", `/api/questions/${QUESTION}/answer`, { body: "Queue, worker" });
  await app.api("PUT", `/api/positions/${job.id}/notes/${QUESTION}`, { body: "One region" });
  const [alder] = await app.api<{ id: string }[]>("GET", "/api/companies");
  await app.api("PUT", `/api/companies/${alder!.id}/questions/${QUESTION}`);
  await app.api("PUT", `/api/companies/${alder!.id}/questions/${QUESTION}/practiced`, { practiced: true });
  const detail = () => app.api<CompanyDetail>("GET", `/api/companies/${alder!.id}`);
  const snapshot = async () => ({ company: apart(await detail()), board: await app.api("GET", "/api/board"), job: await app.api("GET", `/api/positions/${job.id}`), question: await app.api("GET", `/api/questions/${QUESTION}`) });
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
  assert.equal((await goalOf(app))!.startBy, plus(120));
});

test("own steps are added, ticked, unticked and removed, and a step without a date takes its step's date", async (t) => {
  const app = await startApp(t);
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const step = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Ask a former teammate for a referral", step: "apply" })).goal.ownSteps[0]!;
  assert.deepEqual({ ...step, id: "" }, { id: "", text: "Ask a former teammate for a referral", step: "apply", due: plus(40), doneOn: null });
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
  const { goal } = await save(app, { ...starting(40), targets: [{ company: "Reed Health", role: "Engineering Manager" }], replace: true });
  assert.equal(goal.reachedOn, null);
  assert.deepEqual(goal.ownSteps, []);
  assert.deepEqual(goal.targets.map((x) => x.company), ["Reed Health"]);
  assert.equal((await app.api<unknown[]>("GET", "/api/companies")).length, 2);
});

test("a goal that breaks a rule is refused with a plain message and creates nothing", async (t) => {
  const app = await startApp(t);
  const target = [{ company: "New Co", role: "Software Engineer" }];
  await refused(save(app, { ...A, targets: [] }), 400, /at least one company/);
  await refused(save(app, { ...starting(4), targets: target }), 400, /at least 5 days/);
  await refused(save(app, { timing: "start", startBy: "", targets: target }), 400, /Choose a start date, or pick Anytime\./);
  await refused(save(app, { timing: "start", targets: target }), 400, /Choose a start date, or pick Anytime\./);
  await refused(save(app, { ...A, startBy: "soon", targets: target }), 400, /year-month-day/);
  await refused(save(app, { ...A, timing: "someday", targets: target }), 400, /Anytime or By a start date/);
  await refused(save(app, { ...A, targets: [{ company: "New Co", role: "" }] }), 400, /Name the company/);
  assert.equal(await goalOf(app), null);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  const { goal } = await save(app, { ...starting(5), targets: target });
  assert.equal(goal.dates.research.date, plus(1));
  assert.equal(goal.dates.interview.date, plus(3));
});

test("issue 27: independent phase dates survive API saves and rejected invalid dates", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-18T12:00:00Z") });
  const app = await startApp(t);
  const body = { targets: [{ company: "Alder Labs", role: "Backend Engineer" }], timing: "start", startBy: "2027-04-17", dates: { research: "2027-01-12", apply: "2027-01-12", practice: "2027-02-10", interview: "2027-02-28" } };
  await save(app, body);
  assert.deepEqual((await goalOf(app))!.dates.apply, { date: "2027-01-12", edited: true });
  const earlierApply = { ...body, dates: { ...body.dates, apply: "2027-01-08" } };
  await save(app, earlierApply);
  assert.deepEqual((await goalOf(app))!.dates.apply, { date: "2027-01-08", edited: true });
  const changed = { ...earlierApply, dates: { ...earlierApply.dates, practice: "2027-01-05", interview: "2027-04-20" } };
  const saved = (await save(app, changed)).goal;
  assert.deepEqual(Object.fromEntries(Object.keys(changed.dates).map((key) => [key, saved.dates[key as keyof typeof saved.dates]])), {
    research: { date: "2027-01-12", edited: true }, apply: { date: "2027-01-08", edited: true },
    practice: { date: "2027-01-05", edited: true }, interview: { date: "2027-04-20", edited: true },
  });
  assert.deepEqual(await goalOf(app), saved);
  await refused(save(app, { ...changed, dates: { ...changed.dates, research: "2027-02-30" } }), 400, /year-month-day/);
  assert.deepEqual(await goalOf(app), saved);
  await refused(save(app, { ...changed, startBy: "2026-12-20" }), 400, /at least 5 days/);
  assert.deepEqual(await goalOf(app), saved);
});

// Intent: the captain's "anytime or by a start date"; INR-11's approved spec gives Anytime no step deadlines,
// while a date the person gives their own step is kept.
test("an Anytime goal is saved with no date on any step, and an own step left blank has none", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  const { goal } = await save(app, { timing: "anytime", targets });
  assert.deepEqual([goal.timing, goal.startBy], ["anytime", null]);
  assert.deepEqual(Object.values(goal.dates).map((d) => d.date), [null, null, null, null, null, null]);
  await app.api("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply" });
  const own = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Mock interview", step: "practice", due: plus(5) })).goal;
  assert.deepEqual(own.ownSteps.map((x) => x.due), [null, plus(5)]);
});

// Intent: INR-11's approved spec: saving Anytime keeps the stored dates hidden, and switching back shows them.
test("switching to Anytime and back returns the same start date and step dates", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  const before = (await save(app, { ...A, dates: { research: plus(9) }, targets })).goal;
  const anytime = (await save(app, { timing: "anytime", startBy: plus(50), dates: { research: plus(2), apply: plus(3) }, targets })).goal;
  assert.equal(anytime.timing, "anytime");
  assert.deepEqual([anytime.startBy, anytime.dates], [before.startBy, before.dates]);
  const step = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply" })).goal.ownSteps[0]!;
  assert.equal(step.due, null);
  const again = (await save(app, { timing: "start", startBy: anytime.startBy, targets })).goal;
  assert.deepEqual([again.timing, again.startBy, again.dates], ["start", before.startBy, before.dates]);
});

// Intent: INR-11's approved spec: the Offer step has a count and no due date.
test("an own step left blank under Offer has no due date", async (t) => {
  const app = await startApp(t);
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const { goal } = await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Compare offers", step: "offer" });
  assert.equal(goal.ownSteps[0]!.due, null);
});

// Intent: INR-11's approved spec tells a page left open from before the update to reload, saving nothing; the choice
// made on the review of its build extends that to opening and changing Goal.
test("a Goal request from a page loaded before the update is refused and changes nothing", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  // Such a page sends no format header.
  const old = async (method: string, path: string, body?: unknown) => {
    const response = await app.raw(method, path, body === undefined ? {} : { body: JSON.stringify(body) });
    return [response.status, (await response.json()).error];
  };
  const reload = [400, "This page is out of date. Reload it to use Goal. Nothing was changed."];
  const oldSave = { offerBy: plus(90), startBy: plus(120), dates: {}, targets, replace: false };
  assert.deepEqual(await old("PUT", "/api/goal", oldSave), reload);
  assert.equal(await goalOf(app), null);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  await save(app, { ...A, targets });
  const saved = (await app.api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply" })).goal;
  const step = `/api/goal/steps/${saved.ownSteps[0]!.id}`;
  for (const [method, path, body] of [
    ["GET", "/api/goal"], ["PUT", "/api/goal", oldSave], ["DELETE", "/api/goal"], ["POST", "/api/goal/reached"],
    ["POST", "/api/goal/steps", { text: "Another", step: "apply" }], ["PUT", step, { done: true }], ["DELETE", step],
  ] as const) assert.deepEqual(await old(method, path, body), reload, `${method} ${path}`);
  // The old Openings page shows a refused company list, and keeps quiet about a refused goal.
  assert.deepEqual(await old("GET", "/api/search/companies"), [400, "This page is out of date. Reload it to search your company list."]);
  assert.deepEqual(await goalOf(app), saved);
});
test("a refused save leaves the saved goal as it was", async (t) => {
  const app = await startApp(t);
  const saved = (await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] })).goal;
  await refused(save(app, { ...starting(4), targets: [{ company: "Reed Health", role: "X" }] }), 400, /at least 5 days/);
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

  const expected = (goal: GoalDetail | null) => {
    assert.ok(goal);
    assert.deepEqual(goal.targets.map((x) => [x.company, x.role]), [["Alder Labs", "Software Engineer"], ["Juniper Maps", "Engineering Manager"]]);
    assert.deepEqual([goal.setOn, goal.timing, goal.startBy, goal.reachedOn], [today(), "start", plus(120), null]);
    assert.deepEqual(goal.dates.research, { date: plus(10), edited: true });
    assert.deepEqual(goal.dates.apply, { date: plus(40), edited: false });
    assert.deepEqual(goal.ownSteps.map((x) => [x.text, x.step, x.due, x.doneOn]), [["Ask for a referral", "apply", plus(12), null]]);
  };
  const again = await startApp(t, { home });
  expected(await goalOf(again));
  const backup = Buffer.from(await (await again.raw("GET", "/api/backup")).arrayBuffer());

  const other = await startApp(t);
  assert.equal(await goalOf(other), null);
  assert.equal((await other.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
  expected(await goalOf(other));
  assert.deepEqual(await goalOf(other), saved);
  assert.deepEqual((await other.api<{ name: string }[]>("GET", "/api/companies")).map((c) => c.name), ["Alder Labs", "Juniper Maps"]);
  await save(other, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
});

test("a malformed goal request is refused with a 400, never a 500", async (t) => {
  const app = await startApp(t);
  const targets = [{ company: "Alder Labs", role: "Software Engineer" }];
  for (const body of [null, [], "x", 5]) {
    await refused(app.api("PUT", "/api/goal", body), 400, /could not be read/);
    await refused(app.api("POST", "/api/goal/steps", body), 400, /could not be read/);
    await refused(app.api("PUT", "/api/goal/steps/x", body), 400, /could not be read/);
  }
  await refused(save(app, { ...A, targets: [null] }), 400, /could not be read/);
  await refused(save(app, { ...A, targets: "Alder Labs" }), 400, /could not be read/);
  await refused(save(app, { ...A, dates: [plus(3)], targets }), 400, /could not be read/);
  await refused(save(app, { ...A, dates: { apply: [plus(3)] }, targets }), 400, /could not be read/);
  await save(app, { ...A, targets });
  for (const due of [[plus(3)], 0, false]) await refused(app.api("POST", "/api/goal/steps", { text: "x", step: "apply", due }), 400, /could not be read|year-month-day/);
  assert.deepEqual((await goalOf(app))!.ownSteps, []);
});

test("a save that fails after a company was added leaves no company or role behind", async (t) => {
  const app = await startApp(t);
  await refused(save(app, { ...A, targets: [{ company: "New Co", role: "Software Engineer" }, { company: "Other Co", role: "" }] }), 400, /Name the company/);
  await refused(save(app, { ...A, targets: [{ company: "New Co", role: "Software Engineer" }, { roleId: "gone" }] }), 409, /removed from its company/);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  assert.equal(await goalOf(app), null);
});

test("restoring a backup made before any goal removes the goal of the workspace it replaces", async (t) => {
  const app = await startApp(t);
  const empty = Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  await save(app, { ...A, targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
  const { keptAs } = await (await app.raw("POST", "/api/restore", { body: new Uint8Array(empty) })).json();
  assert.equal(await goalOf(app), null);
  assert.ok(keptAs);
});
