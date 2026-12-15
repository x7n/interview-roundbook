// Intent: a person researching a target company keeps its culture, roles,
// interview rounds and questions with no job at all, and never loses them
// (captain's ask on the plan for markdown import and company-first prep).
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import type { CompanyDetail, PositionDetail, QuestionSummary } from "../shared/types.ts";
import { ashbyJob } from "./fixtures/postings.ts";
import { position, startApp, tempHome, type App } from "./support.ts";

const WEBHOOK = "design-webhook-delivery";
const RETRY = "coding-retry-queue";
const MISTAKE = "behavioral-mistake";
const CULTURE = "Writes decisions down first. Values ownership, plain words and blameless reviews.";

const company = (app: App, id: string) => app.api<CompanyDetail>("GET", `/api/companies/${id}`);
const roundNames = (detail: CompanyDetail, roleName: string) => {
  const role = detail.roles.find((r) => r.name === roleName)!;
  return detail.processes.find((p) => p.id === role.processId)!.rounds.map((r) => r.name);
};

/** A target company researched before any opening exists: culture, two roles and a few questions. */
async function research(app: App) {
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs", culture: CULTURE });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Engineering Manager" });
  const own = await app.api("POST", "/api/questions", { prompt: "How would you shard our job queue?", stages: ["system-design"], roles: [], topics: [] });
  for (const question of [WEBHOOK, MISTAKE, own.id]) await app.api("PUT", `/api/companies/${id}/questions/${encodeURIComponent(question)}`);
  await app.api("PUT", `/api/companies/${id}/questions/${MISTAKE}/practiced`, { practiced: true });
  await app.api("PUT", `/api/companies/${id}/questions/${WEBHOOK}/note`, { body: "They retry with backoff; ask about dead letters." });
  return { id, own: own.id as string };
}

test("with no jobs, a company and all its prep survive a restart, a backup and a restore", async (t) => {
  const home = tempHome(t);
  const first = await startApp(t, { home });
  const { id } = await research(first);
  const saved = await company(first, id);
  assert.deepEqual(await first.api("GET", "/api/board"), []);
  assert.equal(saved.questions.length, 3);
  assert.ok(saved.questions.every((q) => q.id !== WEBHOOK || q.note.startsWith("They retry")));
  await first.stop();

  const reopened = await startApp(t, { home });
  assert.deepEqual(await company(reopened, id), saved);

  const backup = Buffer.from(await (await reopened.raw("GET", "/api/backup")).arrayBuffer());
  const empty = await startApp(t);
  assert.deepEqual(await empty.api("GET", "/api/companies"), []);
  assert.equal((await empty.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
  assert.deepEqual(await company(empty, id), saved);
  assert.deepEqual((await empty.api<unknown[]>("GET", "/api/companies")).length, 1);
  assert.deepEqual(readdirSync(empty.workspace.dir).filter((name) => /^\.(backup|restore)-/.test(name)), []);
});

test("a question linked to a company stays when another opening there lists its own rounds", async (t) => {
  const app = await startApp(t);
  const reed = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Reed Health" });
  await app.api("POST", `/api/companies/${reed.id}/roles`, { name: "Data Engineer" });
  await app.api("PUT", `/api/companies/${reed.id}/questions/${RETRY}`);
  await app.api("PUT", `/api/companies/${reed.id}/questions/${MISTAKE}`);
  const prepared = await company(app, reed.id);
  assert.deepEqual(roundNames(prepared, "Data Engineer"), ["Screen", "Data modeling", "Team interview"]);

  const job = await position(app, { company: "Reed Health", title: ashbyJob.title, description: ashbyJob.descriptionPlain });
  assert.deepEqual(job.rounds.map((round) => [round.name, round.origin]), [
    ["Intro Call", "employer"], ["Data Modeling Exercise", "employer"], ["Technical Deep Dive", "employer"], ["Team Interview", "employer"],
  ]);
  const after = await company(app, reed.id);
  assert.deepEqual(after.processes, prepared.processes);
  assert.deepEqual(after.questions.map((q) => q.id), [RETRY, MISTAKE]);
  assert.deepEqual(job.rounds[3]!.questions.map((q) => q.id), [MISTAKE]);
});

test("adding a question puts it in the first round of its kind in each process, or leaves it waiting", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const detail = await company(app, id);
  const where = (question: string) => detail.processes.map((p) => p.rounds.filter((r) => r.questions.some((q) => q.id === question)).map((r) => r.name));
  assert.deepEqual(where(WEBHOOK), [["System design"], ["System design"]]);
  assert.deepEqual(where(MISTAKE), [["Collaboration"], ["Behavioral"]]);

  const [backend] = detail.processes;
  await app.api("PUT", `/api/companies/${id}/questions/${RETRY}`);
  assert.deepEqual((await company(app, id)).notInRound.map((q) => q.id), [RETRY]);

  const coding = await app.api<CompanyDetail>("POST", `/api/processes/${backend!.id}/rounds`, { name: "Live coding", stage: "coding" });
  const added = coding.processes.find((p) => p.id === backend!.id)!.rounds.at(-1)!;
  assert.deepEqual(added.questions.map((q) => q.id), [RETRY]);
  assert.deepEqual(coding.notInRound, []);

  const unlinked = await app.api<CompanyDetail>("DELETE", `/api/process-rounds/${added.id}/questions/${RETRY}`);
  assert.deepEqual(unlinked.notInRound.map((q) => q.id), [RETRY]);
  const removed = await app.api<CompanyDetail>("DELETE", `/api/companies/${id}/questions/${RETRY}`);
  assert.deepEqual(removed.questions.map((q) => q.id).includes(RETRY), false);
  assert.equal((await app.api("GET", `/api/questions/${RETRY}`)).id, RETRY);
});

test("roles share one process only when asked, and sharing different rounds needs a choice", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const [backend, manager] = (await company(app, id)).roles;
  await assert.rejects(app.api("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id }), { status: 409 });
  assert.equal((await company(app, id)).processes.length, 2);

  const shared = await app.api<CompanyDetail>("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id, keep: "this" });
  assert.equal(shared.processes.length, 1);
  assert.deepEqual(shared.processes[0]!.roleIds.sort(), [backend!.id, manager!.id].sort());
  assert.deepEqual(roundNames(shared, "Engineering Manager"), ["Screen", "System design", "Collaboration"]);

  await app.api("PUT", `/api/companies/${id}/questions/${MISTAKE}/practiced`, { practiced: true });
  const apart = await app.api<CompanyDetail>("POST", `/api/roles/${manager!.id}/separate`);
  assert.equal(apart.processes.length, 2);
  const [mine, theirs] = ["Backend Engineer", "Engineering Manager"].map((name) => apart.processes.find((p) => p.id === apart.roles.find((r) => r.name === name)!.processId)!);
  assert.notEqual(mine!.id, theirs!.id);
  assert.deepEqual(theirs!.rounds.map((r) => r.questions.map((q) => q.id)), mine!.rounds.map((r) => r.questions.map((q) => q.id)));
  assert.ok(apart.questions.find((q) => q.id === MISTAKE)!.practicedAt);
  assert.deepEqual(apart.roles.map((r) => r.sameRoundsAs), [[manager!.id], [backend!.id]]);
  await assert.rejects(app.api("POST", `/api/roles/${manager!.id}/separate`), { status: 409 });
  await assert.rejects(app.api("POST", `/api/roles/${backend!.id}/share`, { with: "nobody" }), { status: 404 });
});

test("a job copies its role's rounds, then Any role's, then the usual ones, and saving them asks before replacing", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  await app.api("PATCH", `/api/companies/${id}`, { name: "Alder Labs" });
  const manager = await position(app, { company: "Alder Labs", title: "Engineering Manager" });
  assert.deepEqual(manager.rounds.map((r) => r.name), ["Screen", "Leadership", "System design", "Behavioral"]);
  assert.ok(manager.rounds[2]!.questions.some((q) => q.id === WEBHOOK));
  assert.equal(manager.rounds[2]!.questions.find((q) => q.id === WEBHOOK)!.note, "They retry with backoff; ask about dead letters.");
  assert.ok(manager.rounds.flatMap((r) => r.questions).find((q) => q.id === MISTAKE)!.practicedAt);

  const added = await app.api<CompanyDetail>("POST", `/api/companies/${id}/roles`, { name: "Any role" });
  const anyRole = added.roles.find((r) => r.name === "Any role")!;
  await app.api("PATCH", `/api/process-rounds/${added.processes.find((p) => p.id === anyRole.processId)!.rounds[0]!.id}`, { name: "Recruiter call" });
  const designer = await position(app, { company: "Alder Labs", title: "Product Designer" });
  assert.equal(designer.rounds[0]!.name, "Recruiter call");
  assert.equal((await company(app, id)).roles.some((r) => r.name === "Product Designer"), false);

  await app.api("POST", `/api/positions/${manager.id}/process`);
  await app.api("PATCH", `/api/rounds/${manager.rounds[0]!.id}`, { name: "Intro with the director" });
  await app.api("PUT", `/api/processes/${(await company(app, id)).roles.find((r) => r.name === "Engineering Manager")!.processId}/prepared`, { prepared: true });
  await assert.rejects(app.api("POST", `/api/positions/${manager.id}/process`), { status: 409, message: /prepared rounds/ });
  assert.equal(roundNames(await company(app, id), "Engineering Manager")[0], "Screen");
  await app.api("POST", `/api/positions/${manager.id}/process`, { replace: true });
  assert.equal(roundNames(await company(app, id), "Engineering Manager")[0], "Intro with the director");
});

test("companies are listed, renamed and deleted; a company with a job stays, and answers always stay", async (t) => {
  const app = await startApp(t);
  const { id, own } = await research(app);
  await app.api("PUT", `/api/questions/${encodeURIComponent(own)}/answer`, { body: "Partition by tenant." });
  const [summary] = await app.api<{ name: string; roles: string[]; jobs: number; questions: number; practiced: number; hasCulture: boolean }[]>("GET", "/api/companies");
  assert.deepEqual(summary, { id, name: "Alder Labs", hasCulture: true, roles: ["Backend Engineer", "Engineering Manager"], jobs: 0, questions: 3, practiced: 1 });
  await assert.rejects(app.api("POST", "/api/companies", { name: "alder labs" }), { status: 409 });
  await assert.rejects(app.api("POST", "/api/companies", { name: " " }), { status: 400 });
  assert.equal((await app.api<CompanyDetail>("PATCH", `/api/companies/${id}`, { name: "Alder Labs Inc", culture: "Short." })).culture, "Short.");

  const job = await position(app, { company: "Alder Labs Inc", title: "Backend Engineer" });
  await assert.rejects(app.api("DELETE", `/api/companies/${id}`), { status: 409, message: /still has jobs/ });
  await app.api("DELETE", `/api/positions/${job.id}`);
  await app.api("DELETE", `/api/companies/${id}`);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  assert.equal((await app.api("GET", `/api/questions/${encodeURIComponent(own)}`)).answer, "Partition by tenant.");
  await assert.rejects(app.api("GET", `/api/companies/${id}`), { status: 404 });
});

test("the question bank shows which companies hold a question, and a deleted private question leaves them", async (t) => {
  const app = await startApp(t);
  const { id, own } = await research(app);
  const held = (await app.api<QuestionSummary[]>("GET", "/api/questions")).find((q) => q.id === own)!;
  assert.deepEqual(held.heldBy, [{ companyId: id, company: "Alder Labs" }]);
  assert.deepEqual(held.usedIn, []);
  await app.api("DELETE", `/api/questions/${encodeURIComponent(own)}`);
  assert.equal((await company(app, id)).questions.some((q) => q.id === own), false);
});

test("a position's detail still reads after a company's rounds change", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const { companyId } = job;
  const detail = await company(app, companyId);
  await app.api("DELETE", `/api/process-rounds/${detail.processes[0]!.rounds[0]!.id}`);
  const again = await app.api<PositionDetail>("GET", `/api/positions/${job.id}`);
  assert.deepEqual(again.rounds.map((r) => r.name), ["Screen", "System design", "Collaboration"]);
});
