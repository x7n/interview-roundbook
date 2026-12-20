// Intent: issue #29, connect the person's own signed-in Codex CLI: tell installation and sign-in apart,
// test it without any API key, keep no credential, and disconnect without logging the CLI out.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { CodexCli } from "../server/codex.ts";
import type { AgentStatus } from "../shared/types.ts";
import { fakeCodex, SIGN_IN } from "./fake-codex.ts";
import { startApp, tempHome } from "./support.ts";

test("without an installed Codex it says so and connects nothing", async (t) => {
  const app = await startApp(t, { agent: new CodexCli({ PATH: tempHome(t) }, []) });
  assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: "not-installed", added: false });
  await assert.rejects(app.api("POST", "/api/agent"), /Nothing was sent/);
});

test("Codex installed outside a short PATH is still found", async (t) => {
  const codex = fakeCodex(t);
  assert.equal(await new CodexCli({ PATH: tempHome(t) }, [codex.dir]).detect(), "logged-in");
});

test("a signed-out or API-key Codex is never sent a test", async (t) => {
  const codex = fakeCodex(t);
  const app = await startApp(t, { agent: codex.agent });
  for (const [signIn, expected] of [[SIGN_IN.none, "not-logged-in"], [SIGN_IN.apiKey, "other-sign-in"]] as const) {
    codex.set({ signIn });
    assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: expected, added: false });
    await assert.rejects(app.api("POST", "/api/agent"), /Nothing was sent/);
  }
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});

test("connecting runs one isolated test with no API key in its environment", async (t) => {
  const codex = fakeCodex(t, { OPENAI_API_KEY: "sk-synthetic-openai", CODEX_API_KEY: "sk-synthetic-codex", ROUNDBOOK_MARK: "kept" });
  const app = await startApp(t, { agent: codex.agent });
  assert.deepEqual(await app.api<AgentStatus>("POST", "/api/agent"), { signIn: "logged-in", added: true });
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
  await assert.rejects(app.api("POST", "/api/agent"), /did not answer the test/);
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
});

test("the choice is kept with the workspace, and disconnecting does not log Codex out", async (t) => {
  const codex = fakeCodex(t);
  const home = tempHome(t);
  const first = await startApp(t, { home, agent: codex.agent });
  await first.api("POST", "/api/agent");
  await first.stop();
  const app = await startApp(t, { home, agent: codex.agent });
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, true);
  assert.deepEqual(await app.api<AgentStatus>("DELETE", "/api/agent"), { signIn: "logged-in", added: false });
  assert.deepEqual(codex.ran().filter((run) => run.args.includes("logout")), []);
});
