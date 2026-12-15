// Intent: seven steps from a general résumé to practice by round, one row per
// opening with its next step, and interview rounds that belong to a position.
import assert from "node:assert/strict";
import { test } from "node:test";
import { roleFromTitle } from "../shared/roles.ts";
import type { BoardRow, PositionDetail } from "../shared/types.ts";
import { ashbyJob } from "./fixtures/postings.ts";
import { generalResume, position, startApp, type App } from "./support.ts";

const row = async (app: App, id: string) => (await app.api<BoardRow[]>("GET", "/api/board")).find((r) => r.id === id)!;
const names = (p: PositionDetail) => p.rounds.map((round) => round.name);

test("an opening moves through steps 3 to 7 while its status stays separate", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const posting = await app.api("POST", "/api/postings/paste", {
    company: "Alder Labs", title: "Backend Engineer", location: "Remote", url: "", description: "Requirements\n- Experience with reliable delivery",
  });
  assert.deepEqual([(await row(app, posting.id)).stage, (await row(app, posting.id)).status], [3, "Discovered"]);

  const { positions: [id] } = await app.api("POST", "/api/postings/triage", { ids: [posting.id], triage: "interested" });
  assert.equal((await app.api<BoardRow[]>("GET", "/api/board")).length, 1);
  assert.deepEqual([(await row(app, id)).stage, (await row(app, id)).status], [4, "Interested"]);

  const scored = await app.api<PositionDetail>("PUT", `/api/positions/${id}/criteria`, { criteria: [{ name: "Reliable delivery", detail: "", weight: 4 }] });
  await app.api("POST", `/api/positions/${id}/reviews`, {
    resumeVersionId: version, assessments: [{ criterionId: scored.criteria[0]!.id, points: 4, evidence: ["built webhook retries"], gap: "" }],
  });
  assert.equal((await row(app, id)).stage, 5);

  await app.api("POST", `/api/positions/${id}/tailored`, { parentId: version, body: "# Maya\n\n- Built webhook retries", note: "" });
  assert.equal((await row(app, id)).stage, 6);

  const tailored = (await app.api<PositionDetail>("GET", `/api/positions/${id}`)).tailored[0]!;
  await app.api("POST", `/api/positions/${id}/submissions`, { resumeVersionId: tailored.id, submittedOn: "2026-12-10", note: "" });
  const practicing = await row(app, id);
  assert.deepEqual([practicing.stage, practicing.status], [7, "Applied"]);
  assert.deepEqual(practicing.steps, { 3: "done", 4: "done", 5: "done", 6: "done", 7: "now" });

  await app.api("PATCH", `/api/positions/${id}`, { status: "Rejected" });
  const rejected = await row(app, id);
  assert.deepEqual([rejected.stage, rejected.status], [7, "Rejected"]);
  const { statusEvents } = await app.api<PositionDetail>("GET", `/api/positions/${id}`);
  assert.deepEqual(statusEvents.map((event) => event.status), ["Rejected", "Applied", "Interested"]);
});

test("recording a submission early skips the steps before it without blocking them", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const { id } = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
  assert.deepEqual((await row(app, id)).steps, { 3: "done", 4: "skipped", 5: "skipped", 6: "done", 7: "now" });
  await app.api("POST", `/api/positions/${id}/tailored`, { parentId: version, body: "# Maya", note: "" });
  assert.deepEqual((await row(app, id)).steps, { 3: "done", 4: "skipped", 5: "done", 6: "done", 7: "now" });
});

test("a new company gets an unconfirmed process with bank questions; listed rounds are used when the posting has them", async (t) => {
  const app = await startApp(t);
  const guessed = await position(app, { company: "Alder Labs", title: "Senior Backend Engineer" });
  assert.deepEqual(names(guessed), ["Screen", "System design", "Collaboration"]);
  assert.ok(guessed.rounds.every((round) => round.origin === "suggested" && round.questions.length > 0));
  assert.ok(guessed.rounds[1]!.questions.some((q) => q.id === "design-webhook-delivery"));

  const listed = await position(app, { company: "Reed Health", title: ashbyJob.title, description: ashbyJob.descriptionPlain });
  assert.deepEqual(names(listed), ["Intro Call", "Data Modeling Exercise", "Technical Deep Dive", "Team Interview"]);
  assert.ok(listed.rounds.every((round) => round.origin === "employer"));
});

test("editing one position's rounds changes no other, until they are saved as the company's process", async (t) => {
  const app = await startApp(t);
  const first = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const second = await position(app, { company: "alder labs", title: "Staff Backend Engineer" });
  assert.equal(second.companyId, first.companyId);

  const [screen, design, team] = first.rounds.map((round) => round.id);
  await app.api("PATCH", `/api/rounds/${design}`, { name: "Architecture review" });
  await app.api("POST", `/api/positions/${first.id}/rounds`, { name: "Take-home", stage: "take-home" });
  await app.api("DELETE", `/api/rounds/${team}`);
  const added = (await app.api<PositionDetail>("GET", `/api/positions/${first.id}`)).rounds[2]!.id;
  const edited = await app.api<PositionDetail>("PUT", `/api/positions/${first.id}/rounds/order`, { ids: [added, screen, design] });
  assert.deepEqual(edited.rounds.map((round) => [round.name, round.origin]), [["Take-home", "own"], ["Screen", "suggested"], ["Architecture review", "own"]]);
  assert.deepEqual(names(await app.api("GET", `/api/positions/${second.id}`)), ["Screen", "System design", "Collaboration"]);

  await app.api("POST", `/api/positions/${first.id}/process`);
  assert.deepEqual(names(await position(app, { company: "Alder Labs", title: "Backend Engineer II" })), ["Take-home", "Screen", "Architecture review"]);
  assert.deepEqual(names(await position(app, { company: "Alder Labs", title: "Data Engineer" })), ["Screen", "Data modeling", "Team interview"]);
  assert.deepEqual(names(await app.api("GET", `/api/positions/${second.id}`)), ["Screen", "System design", "Collaboration"]);
});

test("one question shared by two companies has one answer and a separate note for each", async (t) => {
  const app = await startApp(t);
  const shared = "design-webhook-delivery";
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const finch = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await app.api("PUT", `/api/questions/${shared}/answer`, { body: "Queue, worker, dead letters" });
  await app.api("PUT", `/api/positions/${alder.id}/notes/${shared}`, { body: "They run on one region" });
  const design = alder.rounds[1]!;
  await app.api("PUT", `/api/rounds/${design.id}/questions/${shared}/practiced`, { practiced: true });

  const find = async (id: string) => (await app.api<PositionDetail>("GET", `/api/positions/${id}`)).rounds[1]!.questions.find((q) => q.id === shared)!;
  assert.deepEqual([(await find(alder.id)).hasAnswer, (await find(alder.id)).note, !!(await find(alder.id)).practicedAt], [true, "They run on one region", true]);
  assert.deepEqual([(await find(finch.id)).hasAnswer, (await find(finch.id)).note, !!(await find(finch.id)).practicedAt], [true, "", false]);
  const question = await app.api("GET", `/api/questions/${shared}`);
  assert.deepEqual(question.usedIn.map((use: { company: string }) => use.company).sort(), ["Alder Labs", "Finch Works"]);
});

test("a question added from a round is private, linked there, and can be edited while catalog questions cannot", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const own = await app.api("POST", "/api/questions", { prompt: "How do you test a queue?", stages: ["coding"], roles: [], topics: ["queues"] });
  const linked = await app.api<PositionDetail>("PUT", `/api/rounds/${job.rounds[0]!.id}/questions/${encodeURIComponent(own.id)}`);
  assert.equal(linked.rounds[0]!.questions.at(-1)!.origin, "private");
  await app.api("PUT", `/api/questions/${encodeURIComponent(own.id)}`, { prompt: "How do you load-test a queue?", stages: ["coding"] });
  assert.equal((await app.api("GET", `/api/questions/${encodeURIComponent(own.id)}`)).prompt, "How do you load-test a queue?");
  await assert.rejects(app.api("PUT", "/api/questions/design-webhook-delivery", { prompt: "Mine now", stages: ["coding"] }), { status: 403 });
  await assert.rejects(app.api("DELETE", "/api/questions/design-webhook-delivery"), { status: 403 });
});

test("a position added by mistake can be removed, but one with a submission is kept", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const mistake = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("DELETE", `/api/positions/${mistake.id}`);
  assert.deepEqual(await app.api("GET", "/api/board"), []);
  const sent = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${sent.id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
  await assert.rejects(app.api("DELETE", `/api/positions/${sent.id}`), /Withdrawn/);
});

test("titles fall into the role they are filtered by", () => {
  // Titles seen in live results on 2026-12-14.
  for (const [title, role] of [
    ["Software Engineer, Backend, Billing", "Backend Engineer"],
    ["Senior Back-end Developer", "Backend Engineer"],
    ["Senior Data Platform Engineer", "Platform Engineer"],
    ["Engineering Manager - EU", "Engineering Manager"],
    ["Senior / Staff Fullstack Engineer", "Full-stack Engineer"],
    ["Data Engineer - EU", "Data Engineer"],
    ["Senior Accountant", "Accountant"],
  ] as const) assert.equal(roleFromTitle(title), role, title);
});
