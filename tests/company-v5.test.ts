import assert from "node:assert/strict";
import { test } from "node:test";
import { setMeta } from "../server/db.ts";
import { saveManual, startApp, tempHome } from "./support.ts";

test("behavioral evaluation reads every live runbook and never mutates the draft or practice marks", async (t) => {
  let sent = "";
  const app = await startApp(t, {
    agent: {
      id: "codex",
      async detect() {
        return "logged-in";
      },
      async test() {},
      startSignIn() {
        throw Error();
      },
      async preview(prompt) {
        sent = prompt;
        const { targets } = JSON.parse(prompt.split("\n").at(-1)!);
        return JSON.stringify(
          targets.map((_: unknown, index: number) => ({ index, evidence: "example", gaps: "impact", suggestions: "quantify" })),
        );
      },
    },
  });
  const { api } = app;
  const q = await api("POST", "/api/questions", { prompt: "Tell me about a challenge", type: "behavioral", stages: ["behavioral"] });
  const evaluate = () => api("POST", `/api/questions/${q.id}/evaluate`, { answer: "fresh draft" });
  await assert.rejects(evaluate(), { status: 409 });
  setMeta(app.workspace.db, "agent_provider", "codex");
  await assert.rejects(api("POST", `/api/questions/${q.id}/evaluate`, { answer: " " }), { status: 400 });
  assert.equal((await evaluate())[0].general, true);
  const a = await api("POST", "/api/companies", { name: "Alpha", culture: "old values" });
  await api("PUT", `/api/companies/${a.id}/questions/${q.id}`);
  assert.equal((await evaluate())[0].name, "Alpha");
  await api("PATCH", `/api/companies/${a.id}`, { culture: "new values" });
  const b = await api("POST", "/api/companies", { name: "Beta" });
  await api("PUT", `/api/companies/${b.id}/questions/${q.id}`);
  const result = await evaluate();
  assert.equal(result.length, 2);
  assert.equal(result[1].missing, true);
  assert.match(sent, /new values/);
  assert.doesNotMatch(sent, /old values/);
  assert.match(sent, /fresh draft/);
  const saved = await api("GET", `/api/questions/${q.id}`);
  assert.equal(saved.answer, "");
  assert.equal(saved.heldBy[0].practicedAt, null);
});

test("stage groups, role feedback and application timeline survive reopening and repeat apply", async (t) => {
  const home = tempHome(t);
  const app = await startApp(t, { home });
  const { api } = app;
  const c = await api("POST", "/api/companies", { name: "North" });
  const path = `/api/companies/${c.id}`;
  const details = await api("POST", path + "/roles", { name: "Backend Engineer" });
  const prep = { parallel: "Loop", done: true, minutes: 45, notes: "Practice" };
  for (const r of details.processes[0].rounds.slice(0, 2)) await api("PUT", `/api/process-rounds/${r.id}/prep`, prep);
  await api("PUT", `/api/roles/${details.roles[0].id}/check`, { excerpt: "Design", feedback: "Add metrics" });
  const post = await saveManual(app, { company: c.name, title: "Backend Engineer" });
  const apply = () => api("POST", `/api/postings/${post.id}/apply`);
  const { id } = await apply();
  const update = async (method: string, suffix: string, data: object) => {
    const [job] = await api("GET", path + "/tracker");
    await api(method, `/api/positions/${id}` + suffix, { expected: job.updatedAt, ...data });
  };
  await assert.rejects(update("PUT", "/action", { detail: "Call", due: "2027-02-30" }), { status: 400 });
  await update("PUT", "/action", { detail: "Call", due: "2027-01-10" });
  await update("PUT", "/stage", { roundId: (await api("GET", path + "/tracker"))[0].rounds[0].id });
  await update("PATCH", "", { status: "Rejected" });
  assert.equal((await apply()).id, id);
  const backup = await (await app.raw("GET", "/api/backup")).arrayBuffer();
  const restored = await startApp(t);
  assert.equal((await restored.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
  const copy = await restored.api("GET", path);
  assert.deepEqual(copy.processes[0].rounds[1].prep, prep);
  assert.equal(copy.roles[0].check.feedback, "Add metrics");
  assert.equal((await restored.api("GET", path + "/tracker"))[0].history[2].detail, "Call");
  await app.stop();
  const reopened = await startApp(t, { home });
  const next = await reopened.api("GET", path);
  assert.deepEqual(next.processes[0].rounds[1].prep, prep);
  assert.equal(next.roles[0].check.feedback, "Add metrics");
  const jobs = await reopened.api("GET", path + "/tracker");
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].status, "Rejected");
  assert.deepEqual(
    jobs[0].history.map((h: { kind: string }) => h.kind),
    ["Status", "Stage", "Next action", "Status", "Status"],
  );
});

test("company previews exclude inactive work after changing question type", async (t) => {
  let sent = "";
  const app = await startApp(t, {
    agent: {
      id: "codex",
      async detect() { return "logged-in"; },
      startSignIn() { throw Error(); },
      async test() {},
      async preview(prompt) { sent = prompt; return "feedback"; },
    },
  });
  setMeta(app.workspace.db, "agent_provider", "codex");
  const { api } = app;
  const q = await api("POST", "/api/questions", { prompt: "Design a queue", type: "system-design", stages: ["system-design"] });
  const c = await api("POST", "/api/companies", { name: "Example", culture: "private runbook" });
  const path = `/api/companies/${c.id}`;
  await api("PUT", path + "/questions/" + q.id);
  const base = "/api/questions/" + q.id;
  await api("PUT", base + "/answer", { body: "private notes" });
  await api("PUT", base + "/design/api", { body: "private design" });
  const review = () => api("POST", path + "/preview", { kind: "answer", question: q.id });
  await review();
  assert.match(sent, /private design/);
  assert.doesNotMatch(sent, /private notes/);
  await api("PUT", base + "/type", { type: "coding" });
  await review();
  assert.match(sent, /private notes/);
  assert.doesNotMatch(sent, /private design/);
  await api("POST", path + "/preview", { kind: "culture" });
  assert.doesNotMatch(sent, /private/);
  assert.equal((await api("GET", base)).design.api, "private design");
});
