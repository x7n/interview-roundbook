// Intent: INR-12's approved browser sign-in uses one bounded managed Codex login and ignores stale results.
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { fakeCodex } from "./fake-codex.ts";

const authorization = "https://auth.openai.com/oauth/authorize?client_id=fixture";

test("managed sign-in initializes Codex and accepts only its matching completion", async (t) => {
  const codex = fakeCodex(t, { OPENAI_API_KEY: "fixture-key", CODEX_API_KEY: "fixture-key" });
  codex.set({ loginMode: "success" });
  const session = codex.agent.startSignIn(5_000);
  assert.equal(await session.ready, authorization);
  await session.completed;
  await session.cancel();
  assert.deepEqual(codex.protocol(), [
    { id: 1, method: "initialize", params: { clientInfo: { name: "roundbook", version: "1" } } },
    { method: "initialized", params: {} },
    { id: 2, method: "account/login/start", params: { type: "chatgpt" } },
  ]);
  const child = codex.ran().find((run) => run.args[0] === "app-server")!;
  assert.deepEqual(child.files, []);
  assert.equal("OPENAI_API_KEY" in child.env, false);
  assert.equal("CODEX_API_KEY" in child.env, false);
  assert.equal(existsSync(child.cwd), false);
});

test("a stale successful completion cannot override the current login failure", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "mismatch" });
  const session = codex.agent.startSignIn(5_000);
  assert.equal(await session.ready, authorization);
  await assert.rejects(session.completed, (error: Error) => error.message === "Codex sign-in did not finish. Try again.");
  await session.cancel();
});

test("cancelling a pending login invalidates a late success and asks Codex to cancel", async (t) => {
  const codex = fakeCodex(t);
  const session = codex.agent.startSignIn(5_000);
  assert.equal(await session.ready, authorization);
  const completion = assert.rejects(session.completed, /cancelled/);
  await session.cancel();
  await completion;
  assert.deepEqual(codex.protocol().at(-1), { id: 3, method: "account/login/cancel", params: { loginId: "fixture-login" } });
  assert.equal(codex.protocol().some((message) => message.method?.includes("logout")), false);
  assert.equal(existsSync(codex.ran()[0]!.cwd), false);
});

test("cancellation terminates a Codex process that ignores the cancel request", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "ignore-cancel" });
  const session = codex.agent.startSignIn(5_000);
  assert.equal(await session.ready, authorization);
  const completion = assert.rejects(session.completed, /cancelled/);
  await session.cancel();
  await completion;
  const cwd = codex.ran()[0]!.cwd;
  try {
    assert.deepEqual(codex.protocol().at(-1), { id: 3, method: "account/login/cancel", params: { loginId: "fixture-login" } });
    assert.equal(existsSync(cwd), false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("cancelling before the login starts stops the owned process", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "stall" });
  const session = codex.agent.startSignIn(5_000);
  const ready = assert.rejects(session.ready, /cancelled/);
  const completion = assert.rejects(session.completed, /cancelled/);
  const deadline = Date.now() + 5_000;
  while (!codex.stallReady() && Date.now() < deadline) await delay(20);
  assert.equal(codex.stallReady(), true);
  const cwd = codex.ran()[0]!.cwd;
  try {
    await session.cancel();
    await Promise.all([ready, completion]);
    assert.equal(existsSync(cwd), false);
  } finally {
    codex.releaseStall();
    await session.cancel();
  }
});

test("Codex exiting during browser sign-in reports an interrupted attempt", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "exit-wait" });
  const session = codex.agent.startSignIn(5_000);
  assert.equal(await session.ready, authorization);
  await assert.rejects(session.completed, /sign-in stopped before it finished/);
  await session.cancel();
});

test("a login deadline cancels an active Codex login before cleanup", async (t) => {
  const codex = fakeCodex(t);
  const session = codex.agent.startSignIn(1_000);
  assert.equal(await session.ready, authorization);
  await assert.rejects(session.completed, /timed out/);
  await session.cancel();
  assert.deepEqual(codex.protocol().at(-1), { id: 3, method: "account/login/cancel", params: { loginId: "fixture-login" } });
  assert.equal(existsSync(codex.ran()[0]!.cwd), false);
});

test("a stalled initialization is bounded", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "stall" });
  const stalled = codex.agent.startSignIn(100);
  await assert.rejects(stalled.ready, /timed out/);
  await assert.rejects(stalled.completed, /timed out/);
  await stalled.cancel();
});

test("an unexpected authorization URL is rejected without disclosure", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ loginMode: "success", authUrl: "https://example.com/oauth/authorize?secret=private" });
  const invalid = codex.agent.startSignIn(5_000);
  await assert.rejects(invalid.ready, (error: Error) => !error.message.includes("private") && /Update the Codex CLI/.test(error.message));
  await assert.rejects(invalid.completed, /Update the Codex CLI/);
  await invalid.cancel();
});
