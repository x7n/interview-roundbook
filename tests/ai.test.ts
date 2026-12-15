// Intent: optional AI runs on this computer only, with no hosted fallback, and
// everything else works without it.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test, type TestContext } from "node:test";
import type { AiStatus, PositionDetail } from "../shared/types.ts";
import { generalResume, position, RESUME, startApp } from "./support.ts";

interface Asked {
  path: string;
  body: any;
}

/** Answers like Ollama's documented /api/tags and streaming /api/chat. */
async function runtime(t: TestContext, models: object[], answer: unknown) {
  const asked: Asked[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    asked.push({ path: req.url!, body: body && JSON.parse(body) });
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models }));
    const text = JSON.stringify(answer);
    const half = Math.floor(text.length / 2);
    for (const content of [text.slice(0, half), text.slice(half)]) res.write(`${JSON.stringify({ message: { role: "assistant", content }, done: false })}\n`);
    res.end(`${JSON.stringify({ message: { role: "assistant", content: "" }, done: true })}\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { port: (server.address() as { port: number }).port, asked, chats: () => asked.filter((a) => a.path === "/api/chat") };
}

const LOCAL = { name: "qwen3:8b", size: 5_225_388_164 };
const HOSTED = [
  { name: "gpt-oss:120b-cloud", size: 384, remote_model: "gpt-oss:120b", remote_host: "https://ollama.com:443" },
  { name: "minimax-m2:cloud", size: 384 },
];

test("without a local model the AI actions say so and the rest keeps working", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  // Port 1 is reserved and nothing listens on it.
  assert.equal((await app.api<AiStatus>("PUT", "/api/ai", { port: 1 })).state, "not-running");
  const { criteria } = await app.api<PositionDetail>("PUT", `/api/positions/${job.id}/criteria`, { criteria: [{ name: "Delivery", detail: "", weight: 4 }] });
  await assert.rejects(app.api("POST", `/api/positions/${job.id}/reviews/local`, { resumeVersionId: version }), /Local model required/);
  await assert.rejects(app.api("POST", "/api/ai/edits", { resume: RESUME, instruction: "Shorter" }), /Local model required/);
  const scored = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/reviews`, {
    resumeVersionId: version, assessments: [{ criterionId: criteria[0]!.id, points: 3, evidence: ["webhook retries"], gap: "" }],
  });
  assert.equal(scored.reviews[0]!.points, 3);
});

test("a model the runtime would forward to a hosted service is never used", async (t) => {
  const app = await startApp(t);
  const ollama = await runtime(t, HOSTED, {});
  const status = await app.api<AiStatus>("PUT", "/api/ai", { port: ollama.port, model: "gpt-oss:120b-cloud" });
  assert.deepEqual([status.state, status.model, status.models], ["no-model", null, []]);
  assert.deepEqual(status.hosted, ["gpt-oss:120b-cloud", "minimax-m2:cloud"]);
  await assert.rejects(app.api("POST", "/api/ai/edits", { resume: RESUME, instruction: "Shorter" }), /Local model required/);
  assert.equal(ollama.chats().length, 0);
});

test("a runtime that redirects elsewhere is not followed", async (t) => {
  const app = await startApp(t);
  let reached = false;
  const elsewhere = createServer((_, res) => {
    reached = true;
    res.end(JSON.stringify({ models: [LOCAL] }));
  });
  await new Promise<void>((resolve) => elsewhere.listen(0, "127.0.0.1", resolve));
  const redirecting = createServer((_, res) => {
    res.writeHead(307, { location: `http://127.0.0.1:${(elsewhere.address() as { port: number }).port}/api/tags` }).end();
  });
  await new Promise<void>((resolve) => redirecting.listen(0, "127.0.0.1", resolve));
  t.after(() => [elsewhere, redirecting].forEach((server) => server.close()));
  const status = await app.api<AiStatus>("PUT", "/api/ai", { port: (redirecting.address() as { port: number }).port });
  assert.equal(status.state, "not-running");
  assert.equal(reached, false);
});

test("only a loopback port can be configured, never a host", async (t) => {
  const app = await startApp(t);
  for (const port of ["ollama.example.com", "11434@evil.example", 0, 70000, null]) {
    await assert.rejects(app.api("PUT", "/api/ai", { port }), /between 1 and 65535/);
  }
});

test("a local review is checked against the résumé and records the model and prompt", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer", description: "Needs reliable delivery" });
  const { criteria } = await app.api<PositionDetail>("PUT", `/api/positions/${job.id}/criteria`, {
    criteria: [{ name: "Delivery", detail: "", weight: 4 }, { name: "Mentoring", detail: "", weight: 2 }],
  });
  const ollama = await runtime(t, [...HOSTED, LOCAL], {
    criteria: [
      { id: criteria[0]!.id, points: 4, evidence: ["built webhook retries"], gap: "" },
      { id: criteria[1]!.id, points: 2, evidence: ["mentored the whole team"], gap: "Not shown" },
    ],
  });
  await app.api("PUT", "/api/ai", { port: ollama.port });
  const { reviews } = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/reviews/local`, { resumeVersionId: version, instruction: "Be strict" });
  const [review] = reviews;
  assert.deepEqual([review!.method, review!.model, review!.prompt, review!.points, review!.outOf], ["local-ai", "qwen3:8b", "Be strict", 4, 6]);
  assert.deepEqual(review!.results[1]!.rejected, ["mentored the whole team"]);
  const [chat] = ollama.chats();
  assert.equal(chat!.body.model, "qwen3:8b");
  assert.ok(chat!.body.messages[1].content.includes("built webhook retries") && chat!.body.messages[1].content.includes("Needs reliable delivery"));
});

test("suggested edits come back for review and change nothing by themselves", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const ollama = await runtime(t, [LOCAL], {
    edits: [
      { find: "Maintained checkout; built webhook retries", replace: "Built webhook retries serving 5M orders", reason: "Lead with delivery" },
      { find: "not in the résumé", replace: "x", reason: "" },
    ],
  });
  await app.api("PUT", "/api/ai", { port: ollama.port });
  const { edits, dropped } = await app.api("POST", "/api/ai/edits", { resume: RESUME, instruction: "Lead with delivery" });
  assert.deepEqual([edits.length, dropped, edits[0].unsupported], [1, 1, ["5M"]]);
  assert.equal((await app.api("GET", `/api/versions/${version}`)).body, RESUME.trimEnd());
});
