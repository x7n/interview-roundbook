// Intent: issue #29, connect the person's own signed-in Codex CLI: tell installation and sign-in apart,
// test it without any API key, keep no credential, and disconnect without logging the CLI out.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { CodexCli } from "../server/codex.ts";
import type { AgentAttempt, AgentStatus } from "../shared/types.ts";
import { fakeCodex, SIGN_IN } from "./fake-codex.ts";
import { startApp, tempHome, type App } from "./support.ts";

async function connect(app: App, wanted: AgentAttempt["state"]): Promise<AgentAttempt> {
  const started = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { attempt } = await app.api<{ attempt: AgentAttempt | null }>("GET", "/api/agent/attempt");
    if (attempt?.id === started.id && (attempt.state === wanted || attempt.state === "failed")) return attempt;
    await delay(20);
  }
  throw new Error(`The connection did not reach ${wanted}.`);
}

test("without an installed Codex it says so and connects nothing", async (t) => {
  const app = await startApp(t, { agent: new CodexCli({ PATH: tempHome(t) }, []) });
  assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: "not-installed", added: false });
  assert.match((await connect(app, "failed")).error!, /Install the Codex CLI/);
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
});

test("Codex installed outside a short PATH is still found", async (t) => {
  const codex = fakeCodex(t);
  assert.equal(await new CodexCli({ PATH: tempHome(t) }, [codex.dir]).detect(), "logged-in");
});

test("a signed-out or API-key Codex is never sent a test before ChatGPT sign-in", async (t) => {
  const codex = fakeCodex(t);
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => {} });
  for (const [signIn, expected] of [[SIGN_IN.none, "not-logged-in"], [SIGN_IN.apiKey, "other-sign-in"]] as const) {
    codex.set({ signIn });
    assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: expected, added: false });
    const attempt = await connect(app, expected === "not-logged-in" ? "waiting" : "failed");
    if (expected === "not-logged-in") await app.api("DELETE", `/api/agent/attempt/${attempt.id}`);
    else assert.match(attempt.error!, /Sign in with ChatGPT instead/);
  }
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});

test("connecting runs one isolated test with no API key in its environment", async (t) => {
  const codex = fakeCodex(t, { OPENAI_API_KEY: "sk-synthetic-openai", CODEX_API_KEY: "sk-synthetic-codex", ROUNDBOOK_MARK: "kept" });
  const app = await startApp(t, { agent: codex.agent });
  assert.equal((await connect(app, "connected")).state, "connected");
  assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: "logged-in", added: true });
  const tests = codex.ran().filter((run) => run.args[0] === "exec");
  assert.equal(tests.length, 1);
  assert.deepEqual(tests[0]!.args.slice(0, -1), ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config"]);
  assert.deepEqual(tests[0]!.files, []);
  assert.equal(existsSync(tests[0]!.cwd), false);
  for (const run of codex.ran()) {
    assert.equal(run.env.ROUNDBOOK_MARK, "kept");
    assert.deepEqual(["OPENAI_API_KEY", "CODEX_API_KEY"].filter((name) => name in run.env), []);
  }
});

test("a failed test leaves Codex unconnected", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ exec: 1 });
  const app = await startApp(t, { agent: codex.agent });
  assert.match((await connect(app, "failed")).error!, /did not answer the test/);
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
});

test("the choice is kept with the workspace, and disconnecting does not log Codex out", async (t) => {
  const codex = fakeCodex(t);
  const home = tempHome(t);
  const first = await startApp(t, { home, agent: codex.agent });
  assert.equal((await connect(first, "connected")).state, "connected");
  await first.stop();
  const app = await startApp(t, { home, agent: codex.agent });
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, true);
  assert.deepEqual(await app.api<AgentStatus>("DELETE", "/api/agent"), { signIn: "logged-in", added: false });
  assert.deepEqual(codex.ran().filter((run) => run.args.includes("logout")), []);
});

test("private previews use stdin without shell, web search, API keys or CLI diagnostics", async (t) => {
  const codex = fakeCodex(t, { OPENAI_API_KEY: "synthetic" });
  assert.equal(await codex.agent.preview("private draft", false), "private draft");
  const run = codex.ran().at(-1)!;
  assert.equal(run.args.includes("private draft"), false);
  assert.ok(run.args.includes('web_search="disabled"'));
  assert.ok(run.args.includes("features.shell_tool=false"));
  assert.equal(run.env.OPENAI_API_KEY, undefined);
  assert.equal(existsSync(run.cwd), false);
  assert.equal(await codex.agent.preview("public company", true), "public company");
  assert.ok(codex.ran().at(-1)!.args.includes("--search"));
  codex.set({ exec: 1 });
  await assert.rejects(codex.agent.preview("private draft", false), { status: 502 });
});
