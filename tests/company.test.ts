// Intent: a person researching a target company keeps its culture, roles,
// interview rounds and questions with no job at all, and never loses them
// (captain's ask on the plan for markdown import and company-first prep).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { CompanyDetail, PositionDetail, QuestionSummary } from "../shared/types.ts";
import { ashbyJob } from "./fixtures/postings.ts";
import { position, startApp, tempHome, type App } from "./support.ts";

const WEBHOOK = "design-webhook-delivery";
const RETRY = "coding-retry-queue";
const MISTAKE = "behavioral-mistake";
const CULTURE = "Writes decisions down first. Values ownership, plain words and blameless reviews.";

/** The code a refusal sends to confirm a choice about exactly what it described. */
async function codeFor(call: Promise<unknown>): Promise<string> {
  const refusal = await call.then(() => assert.fail("expected a refusal"), (error: { status: number; confirm?: string }) => error);
  assert.equal(refusal.status, 409);
  assert.ok(refusal.confirm, "the refusal carries a confirmation code");
  return refusal.confirm;
}

/** Shares two roles the way a person does: ask, then confirm what was shown. */
async function shareRoles(app: App, role: string, other: string, keep: "this" | "with") {
  const confirm = await codeFor(app.api("POST", `/api/roles/${role}/share`, { with: other }));
  return app.api<CompanyDetail>("POST", `/api/roles/${role}/share`, { with: other, keep, confirm });
}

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
  // Coding has no round in either process, so this question waits in Not in a round yet, with its mark and note.
  await first.api("PUT", `/api/companies/${id}/questions/${RETRY}`);
  await first.api("PUT", `/api/companies/${id}/questions/${RETRY}/practiced`, { practiced: true });
  await first.api("PUT", `/api/companies/${id}/questions/${RETRY}/note`, { body: "Ask how they size the retry budget." });
  const saved = await company(first, id);
  assert.deepEqual(await first.api("GET", "/api/board"), []);
  assert.equal(saved.questions.length, 4);
  assert.deepEqual(saved.notInRound.map((q) => [q.id, q.note, !!q.practicedAt]), [[RETRY, "Ask how they size the retry budget.", true]]);
  assert.ok(saved.questions.every((q) => q.id !== WEBHOOK || q.note.startsWith("They retry")));
  await first.stop();

  const reopened = await startApp(t, { home });
  assert.deepEqual(await company(reopened, id), saved);

  const backup = Buffer.from(await (await reopened.raw("GET", "/api/backup")).arrayBuffer());
  const empty = await startApp(t);
  const nothing = Buffer.from(await (await empty.raw("GET", "/api/backup")).arrayBuffer());
  assert.deepEqual(await empty.api("GET", "/api/companies"), []);
  assert.equal((await empty.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
  assert.deepEqual(await company(empty, id), saved);
  assert.equal((await empty.api<unknown[]>("GET", "/api/companies")).length, 1);

  // Restoring the empty workspace replaces it; the copy kept beside it brings everything back.
  const { keptAs } = await (await empty.raw("POST", "/api/restore", { body: new Uint8Array(nothing) })).json();
  assert.deepEqual(await empty.api("GET", "/api/companies"), []);
  assert.equal((await empty.raw("POST", "/api/restore", { body: new Uint8Array(readFileSync(join(empty.workspace.dir, keptAs))) })).status, 200);
  assert.deepEqual(await company(empty, id), saved);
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

  const code = await codeFor(app.api("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id }));
  // A choice without the code for what was shown, or with a code for something that has since changed, asks again.
  await assert.rejects(app.api("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id, keep: "this" }), { status: 409 });
  const added = await app.api<CompanyDetail>("POST", `/api/processes/${manager!.processId}/rounds`, { name: "Founder chat", stage: "behavioral" });
  const fresh = await codeFor(app.api("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id, keep: "this", confirm: code }));
  assert.notEqual(fresh, code);
  assert.equal(added.processes.length, 2);
  assert.equal((await company(app, id)).processes.length, 2);
  const shared = await app.api<CompanyDetail>("POST", `/api/roles/${backend!.id}/share`, { with: manager!.id, keep: "this", confirm: fresh });
  assert.equal(shared.processes.length, 1);
  assert.deepEqual(shared.processes[0]!.roleIds.sort(), [backend!.id, manager!.id].sort());
  assert.deepEqual(roundNames(shared, "Engineering Manager"), ["Screen", "System design", "Collaboration"]);
  const kept = shared.processes[0]!.rounds.map((r) => [r.name, r.questions.map((q) => [q.id, q.note, !!q.practicedAt])]);
  assert.deepEqual(kept.map(([name]) => name), ["Screen", "System design", "Collaboration"]);
  assert.ok(kept[1]![1]!.length >= 2 && (kept[1]![1] as unknown[][]).some(([qid, note]) => qid === WEBHOOK && String(note).startsWith("They retry")));
  assert.ok((kept[2]![1] as unknown[][]).some(([qid, , practiced]) => qid === MISTAKE && practiced === true));

  const apart = await app.api<CompanyDetail>("POST", `/api/roles/${manager!.id}/separate`);
  assert.equal(apart.processes.length, 2);
  for (const name of ["Backend Engineer", "Engineering Manager"]) {
    const process = apart.processes.find((p) => p.id === apart.roles.find((r) => r.name === name)!.processId)!;
    assert.deepEqual(process.rounds.map((r) => [r.name, r.questions.map((q) => [q.id, q.note, !!q.practicedAt])]), kept, name);
  }
  assert.notEqual(apart.roles[0]!.processId, apart.roles[1]!.processId);
  assert.deepEqual(apart.roles.map((r) => r.sameRoundsAs), [[manager!.id], [backend!.id]]);
  await assert.rejects(app.api("POST", `/api/roles/${manager!.id}/separate`), { status: 409 });
  await assert.rejects(app.api("POST", `/api/roles/${backend!.id}/share`, { with: "nobody" }), { status: 404 });

  const elsewhere = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Finch Works" });
  const other = (await app.api<CompanyDetail>("POST", `/api/companies/${elsewhere.id}/roles`, { name: "Backend Engineer" })).roles[0]!;
  await assert.rejects(app.api("POST", `/api/roles/${backend!.id}/share`, { with: other.id, keep: "this", confirm: "x" }), { status: 400 });
});

test("two roles with the same outline still need a choice when their prep differs", async (t) => {
  const app = await startApp(t);
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Site Engineer" });
  const both = await app.api<CompanyDetail>("POST", `/api/companies/${id}/roles`, { name: "Test Engineer" });
  const [site, tester] = both.roles;
  assert.deepEqual([site!.sameRoundsAs, tester!.sameRoundsAs], [[tester!.id], [site!.id]]);

  // The question lands in the coding round of both processes; taking it out of one leaves the same rounds, different prep.
  const placed = await app.api<CompanyDetail>("PUT", `/api/companies/${id}/questions/${RETRY}`);
  const coding = placed.processes.find((p) => p.id === site!.processId)!.rounds.find((r) => r.stage === "coding")!;
  await app.api("DELETE", `/api/process-rounds/${coding.id}/questions/${RETRY}`);
  const apart = await company(app, id);
  assert.deepEqual(apart.roles.map((r) => r.sameRoundsAs), [[tester!.id], [site!.id]]);
  const code = await codeFor(app.api("POST", `/api/roles/${site!.id}/share`, { with: tester!.id }));
  const kept = await app.api<CompanyDetail>("POST", `/api/roles/${site!.id}/share`, { with: tester!.id, keep: "with", confirm: code });
  const process = kept.processes.find((p) => p.id === kept.roles[0]!.processId)!;
  assert.deepEqual(process.rounds.find((r) => r.stage === "coding")!.questions.map((q) => q.id), [RETRY]);
});

test("a job copies its role's rounds, then Any role's, then the usual ones", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const manager = await position(app, { company: "Alder Labs", title: "Engineering Manager" });
  assert.deepEqual(manager.rounds.map((r) => r.name), ["Screen", "Leadership", "System design", "Behavioral"]);
  assert.ok(manager.rounds[2]!.questions.some((q) => q.id === WEBHOOK));
  assert.equal(manager.rounds[2]!.questions.find((q) => q.id === WEBHOOK)!.note, "They retry with backoff; ask about dead letters.");
  assert.ok(manager.rounds.flatMap((r) => r.questions).find((q) => q.id === MISTAKE)!.practicedAt);
  assert.ok(manager.rounds[0]!.questions.length > 0, "an untouched suggested round is filled for the job");

  const added = await app.api<CompanyDetail>("POST", `/api/companies/${id}/roles`, { name: "Any role" });
  const anyRole = added.roles.find((r) => r.name === "Any role")!;
  await app.api("PATCH", `/api/process-rounds/${added.processes.find((p) => p.id === anyRole.processId)!.rounds[0]!.id}`, { name: "Recruiter call" });
  const designer = await position(app, { company: "Alder Labs", title: "Product Designer" });
  assert.equal(designer.rounds[0]!.name, "Recruiter call");
  assert.equal((await company(app, id)).roles.some((r) => r.name === "Product Designer"), false);
});

test("a round the person confirmed is copied to a job as saved, even when it holds no questions", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const backend = (await company(app, id)).processes[0]!;
  const screen = backend.rounds[0]!;
  assert.deepEqual(screen.questions, []);
  await app.api("PATCH", `/api/process-rounds/${screen.id}`, { confirm: true });
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  assert.deepEqual(job.rounds[0]!.questions, []);
  assert.ok(job.rounds[1]!.questions.length > 0);
});

test("a job's rounds replace the company's only after the person agrees, whatever the names say", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const [backend, manager] = (await company(app, id)).roles;
  await shareRoles(app, backend!.id, manager!.id, "this");
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const before = (await company(app, id)).processes;

  // Held questions make the rounds more than an untouched template, so even the first Reuse asks, naming both roles.
  const refused = await app.api(`POST`, `/api/positions/${job.id}/process`).catch((e) => e);
  assert.match(refused.message, /Backend Engineer, Engineering Manager/);
  assert.deepEqual((await company(app, id)).processes, before);
  await app.api("POST", `/api/positions/${job.id}/process`, { confirm: refused.confirm });
  assert.equal((await company(app, id)).processes[0]!.prepared, true);
  await app.api("POST", `/api/positions/${job.id}/process`);

  // Same names and stages, but one question taken out of a round: still a replacement that must be asked for.
  const design = (await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).rounds[1]!;
  await app.api("DELETE", `/api/rounds/${design.id}/questions/${WEBHOOK}`);
  const settled = (await company(app, id)).processes;
  const code = await codeFor(app.api("POST", `/api/positions/${job.id}/process`));
  assert.deepEqual((await company(app, id)).processes, settled);

  // Prep added in another window after the question was shown: the old confirmation no longer applies.
  await app.api("POST", `/api/processes/${settled[0]!.id}/rounds`, { name: "Founder chat", stage: "behavioral" });
  const edited = (await company(app, id)).processes;
  const again = await codeFor(app.api("POST", `/api/positions/${job.id}/process`, { confirm: code }));
  assert.notEqual(again, code);
  assert.deepEqual((await company(app, id)).processes, edited);
  await app.api("POST", `/api/positions/${job.id}/process`, { confirm: again });
  assert.equal((await company(app, id)).processes[0]!.rounds[1]!.questions.some((q) => q.id === WEBHOOK), false);
});

test("an edited template is no longer untouched: deleting or reordering its rounds is asked before Reuse undoes it", async (t) => {
  const app = await startApp(t);
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs" });
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const { processes: [process] } = await company(app, id);
  assert.deepEqual(process!.rounds.map((r) => r.name), ["Screen", "System design", "Collaboration"]);

  // The job's own rounds are untouched, so a template with a round deleted and the rest reordered differs from them.
  await app.api("DELETE", `/api/process-rounds/${process!.rounds[1]!.id}`);
  await codeFor(app.api("POST", `/api/positions/${job.id}/process`));
  const reordered = await app.api<CompanyDetail>("PUT", `/api/processes/${process!.id}/rounds/order`, { ids: [process!.rounds[2]!.id, process!.rounds[0]!.id] });
  assert.deepEqual(reordered.processes[0]!.rounds.map((r) => r.name), ["Collaboration", "Screen"]);
  await codeFor(app.api("POST", `/api/positions/${job.id}/process`));
  for (const round of reordered.processes[0]!.rounds) await app.api("DELETE", `/api/process-rounds/${round.id}`);
  await codeFor(app.api("POST", `/api/positions/${job.id}/process`));
  assert.deepEqual((await company(app, id)).processes[0]!.rounds, []);
});

test("a round emptied on purpose stays empty in the next job, whichever way it was emptied", async (t) => {
  const app = await startApp(t);
  const { id } = await research(app);
  const before = await company(app, id);
  const backend = before.processes[0]!;
  const [screen, design, team] = backend.rounds;
  assert.deepEqual(screen!.questions, []);
  assert.equal(design!.questions.length, 2);

  await app.api("DELETE", `/api/process-rounds/${design!.id}/questions/${WEBHOOK}`);
  const afterUnlink = await app.api<CompanyDetail>("DELETE", `/api/process-rounds/${design!.id}/questions/${(await company(app, id)).processes[0]!.rounds[1]!.questions[0]!.id}`);
  assert.deepEqual(afterUnlink.processes[0]!.rounds[1]!.questions, []);
  assert.equal(afterUnlink.processes[0]!.rounds[1]!.origin, "own");
  await app.api("DELETE", `/api/companies/${id}/questions/${MISTAKE}`);
  const afterRemove = (await company(app, id)).processes[0]!.rounds[2]!;
  assert.deepEqual([afterRemove.questions, afterRemove.origin], [[], "own"]);
  assert.equal(team!.id, afterRemove.id);

  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  assert.deepEqual(job.rounds.slice(1).map((r) => r.questions), [[], []]);
  assert.ok(job.rounds[0]!.questions.length > 0, "the untouched Screen template is still filled for the job");
});

test("sharing identical rounds keeps the Prepared mark, and waiting company questions come to a matching employer round", async (t) => {
  const app = await startApp(t);
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Reed Health" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Site Engineer" });
  const roles = (await app.api<CompanyDetail>("POST", `/api/companies/${id}/roles`, { name: "Test Engineer" })).roles;
  const first = (await company(app, id)).processes.find((p) => p.id === roles[0]!.processId)!;
  await app.api("PUT", `/api/processes/${first.id}/prepared`, { prepared: true });
  // The marked one is moved: identical rounds, so no choice is asked, and the kept process must take the mark.
  const shared = await app.api<CompanyDetail>("POST", `/api/roles/${roles[0]!.id}/share`, { with: roles[1]!.id });
  assert.deepEqual(shared.processes.map((p) => p.prepared), [false].map(() => true));

  // With no coding round in the company's own rounds, the coding question waits under Not in a round.
  for (const round of shared.processes[0]!.rounds.filter((r) => r.stage === "coding")) await app.api("DELETE", `/api/process-rounds/${round.id}`);
  await app.api("PUT", `/api/companies/${id}/questions/${RETRY}`);
  assert.deepEqual((await company(app, id)).notInRound.map((q) => q.id), [RETRY]);
  await app.api("PUT", `/api/companies/${id}/questions/${RETRY}/practiced`, { practiced: true });
  await app.api("PUT", `/api/companies/${id}/questions/${RETRY}/note`, { body: "Ask about budgets." });
  const description = "Interview process\n\n1. Recruiter call (30m)\n2. Live coding round (1h)\n3. Team interview (45m)";
  const job = await position(app, { company: "Reed Health", title: "Test Engineer", description });
  const coding = job.rounds.find((r) => r.name === "Live coding round")!;
  const waiting = coding.questions.find((q) => q.id === RETRY)!;
  assert.deepEqual([waiting.note, !!waiting.practicedAt], ["Ask about budgets.", true]);
});

test("every prepared question for a kind of round comes to a job whose employer lists that round", async (t) => {
  const app = await startApp(t);
  const reed = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Reed Health" });
  await app.api("POST", `/api/companies/${reed.id}/roles`, { name: "Data Engineer" });
  const behavioral = ["disagreement", "mistake", "unclear-goal", "hard-feedback", "said-no", "helped-teammate", "missed-deadline", "changed-mind", "without-authority"].map((n) => `behavioral-${n}`);
  for (const question of behavioral) await app.api("PUT", `/api/companies/${reed.id}/questions/${question}`);
  await app.api("PUT", `/api/companies/${reed.id}/questions/${behavioral[8]}/practiced`, { practiced: true });
  await app.api("PUT", `/api/companies/${reed.id}/questions/${behavioral[8]}/note`, { body: "Mention the platform team." });

  const job = await position(app, { company: "Reed Health", title: ashbyJob.title, description: ashbyJob.descriptionPlain });
  const team = job.rounds.find((r) => r.name === "Team Interview")!;
  assert.deepEqual(team.questions.map((q) => q.id), behavioral);
  assert.deepEqual([team.questions[8]!.note, !!team.questions[8]!.practicedAt], ["Mention the platform team.", true]);
});

test("companies are listed, renamed and deleted; a company with a job stays, and answers always stay", async (t) => {
  const app = await startApp(t);
  const { id, own } = await research(app);
  await app.api("PUT", `/api/questions/${encodeURIComponent(own)}/answer`, { body: "Partition by tenant." });
  const [summary] = await app.api<{ added: number; name: string; roles: string[]; jobs: number; questions: number; practiced: number; hasCulture: boolean }[]>("GET", "/api/companies");
  assert.equal(summary!.added, 1);
  delete (summary as { added?: number }).added;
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
  assert.deepEqual(held.heldBy.map(({ companyId, company }: { companyId: string; company: string }) => ({ companyId, company })), [{ companyId: id, company: "Alder Labs" }]);
  const detail = await company(app, id);
  const expected = detail.processes.flatMap((p) => p.rounds.filter((r) => r.questions.some((q) => q.id === own))
    .map((r) => ({ roundId: r.id, round: r.name, roles: p.roleIds.map((rid) => detail.roles.find((x) => x.id === rid)!.name).join(" · ") })));
  assert.ok(expected.length > 0);
  assert.deepEqual(held.heldBy[0]!.rounds, expected);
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

test("sharing keeps the Prepared mark only between identical processes; a chosen process keeps its own", async (t) => {
  const app = await startApp(t);
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Site Engineer" });
  const both = await app.api<CompanyDetail>("POST", `/api/companies/${id}/roles`, { name: "Test Engineer" });
  const [site, tester] = both.roles;
  await app.api("PUT", `/api/companies/${id}/questions/${RETRY}`);
  const coding = (await company(app, id)).processes.find((p) => p.id === site!.processId)!.rounds.find((r) => r.stage === "coding")!;
  await app.api("DELETE", `/api/process-rounds/${coding.id}/questions/${RETRY}`);
  await app.api("PUT", `/api/processes/${tester!.processId}/prepared`, { prepared: true });

  // Different prep: the person keeps the unprepared Site Engineer process, which stays a guess.
  const kept = await shareRoles(app, site!.id, tester!.id, "this");
  assert.deepEqual(kept.processes.map((p) => p.prepared), [false]);
});

test("taking a question out leaves employer rounds employer-listed, and changes nothing when it was not there", async (t) => {
  const app = await startApp(t);
  const reed = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Reed Health" });
  await app.api("POST", `/api/companies/${reed.id}/roles`, { name: "Data Engineer" });
  await app.api("PUT", `/api/companies/${reed.id}/questions/${MISTAKE}`);
  const job = await position(app, { company: "Reed Health", title: ashbyJob.title, description: ashbyJob.descriptionPlain });
  const asked = await codeFor(app.api("POST", `/api/positions/${job.id}/process`));
  await app.api("POST", `/api/positions/${job.id}/process`, { confirm: asked });
  const origins = async () => (await company(app, reed.id)).processes[0]!.rounds.map((r) => r.origin);
  assert.deepEqual(await origins(), ["employer", "employer", "employer", "employer"]);
  const team = (await company(app, reed.id)).processes[0]!.rounds[3]!;
  assert.deepEqual(team.questions.map((q) => q.id), [MISTAKE]);
  await app.api("DELETE", `/api/process-rounds/${team.id}/questions/${MISTAKE}`);
  assert.deepEqual(await origins(), ["employer", "employer", "employer", "employer"]);

  const other = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Birch Co" });
  await app.api("POST", `/api/companies/${other.id}/roles`, { name: "Backend Engineer" });
  const screen = (await company(app, other.id)).processes[0]!.rounds[0]!;
  await app.api("DELETE", `/api/process-rounds/${screen.id}/questions/${MISTAKE}`);
  assert.equal((await company(app, other.id)).processes[0]!.rounds[0]!.origin, "suggested");
});

test("a Replace confirmed after the role was renamed asks again instead of creating the old role", async (t) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const detail = await company(app, alder.companyId);
  await app.api("PUT", `/api/processes/${detail.processes[0]!.id}/prepared`, { prepared: true });
  await app.api("PATCH", `/api/rounds/${alder.rounds[0]!.id}`, { name: "Recruiter call" });
  const code = await codeFor(app.api("POST", `/api/positions/${alder.id}/process`));
  await app.api("PATCH", `/api/roles/${detail.roles[0]!.id}`, { name: "Platform Engineer" });
  await assert.rejects(app.api("POST", `/api/positions/${alder.id}/process`, { confirm: code }), { status: 409, message: /no longer a role/ });
  assert.deepEqual((await company(app, alder.companyId)).roles.map((r) => r.name), ["Platform Engineer"]);
});

test("removing a question from the company leaves the employer-listed rounds that held it employer-listed", async (t) => {
  const app = await startApp(t);
  const reed = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Reed Health" });
  await app.api("POST", `/api/companies/${reed.id}/roles`, { name: "Data Engineer" });
  await app.api("PUT", `/api/companies/${reed.id}/questions/${MISTAKE}`);
  const job = await position(app, { company: "Reed Health", title: ashbyJob.title, description: ashbyJob.descriptionPlain });
  await app.api("POST", `/api/positions/${job.id}/process`, { confirm: await codeFor(app.api("POST", `/api/positions/${job.id}/process`)) });
  assert.ok((await company(app, reed.id)).processes[0]!.rounds[3]!.questions.some((q) => q.id === MISTAKE));
  await app.api("DELETE", `/api/companies/${reed.id}/questions/${MISTAKE}`);
  assert.deepEqual((await company(app, reed.id)).processes[0]!.rounds.map((r) => r.origin), ["employer", "employer", "employer", "employer"]);
});
