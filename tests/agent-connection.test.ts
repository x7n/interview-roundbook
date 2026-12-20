// Intent: INR-12 connects a workspace only after explicit managed sign-in and one isolated test.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { request } from "node:http";
import { test } from "node:test";
import type { AgentAttempt, AgentStatus } from "../shared/types.ts";
import { AgentConnection } from "../server/agent-connection.ts";
import { fakeCodex, SIGN_IN } from "./fake-codex.ts";
import { startApp, type App } from "./support.ts";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function state(app: App, id: string, wanted: AgentAttempt["state"]): Promise<AgentAttempt> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { attempt: value } = await app.api<{ attempt: AgentAttempt | null }>("GET", "/api/agent/attempt");
    if (value?.id === id && (value.state === wanted || value.state === "failed")) return value;
    await delay(20);
  }
  throw new Error(`The connection did not reach ${wanted}.`);
}

test("connection start retains loopback origin and desktop-session protections", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none });
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, desktopCredential: "fixture-session", openAuth: async (url) => { urls.push(url); } });
  const payload = JSON.stringify({});
  assert.equal((await app.raw("POST", "/api/agent/attempt", { body: payload, headers: { "content-type": "application/json" } })).status, 403);
  assert.equal((await app.raw("POST", "/api/agent/attempt", { body: payload, headers: { "content-type": "application/json", "x-roundbook-desktop-session": "fixture-session", origin: "https://example.com" } })).status, 403);
  assert.equal((await app.raw("GET", "/api/agent", { headers: { "x-roundbook-desktop-session": "fixture-session" } })).status, 200);
  assert.deepEqual(urls, []);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "app-server"), []);
});

test("browser sign-in waits for the opener and matching login before one test and save", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  const opened = deferred();
  const release = deferred();
  t.after(release.resolve);
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); opened.resolve(); await release.promise; } });
  assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: "not-logged-in", added: false });
  assert.deepEqual(await app.api("GET", "/api/agent/attempt"), { attempt: null });
  assert.deepEqual(urls, []);
  const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  await opened.promise;
  assert.equal((await app.api<{ attempt: AgentAttempt }>("GET", "/api/agent/attempt")).attempt.state, "waiting");
  assert.deepEqual(await app.api("GET", "/api/agent/attempt"), { attempt: { id: attempt.id, state: "waiting" } });
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
  await assert.rejects(app.api("POST", "/api/agent/attempt", {}), /already in progress/);
  release.resolve();
  assert.equal((await state(app, attempt.id, "connected")).state, "connected");
  assert.deepEqual(urls, ["https://auth.openai.com/oauth/authorize?client_id=fixture"]);
  assert.equal(codex.ran().filter((run) => run.args[0] === "exec").length, 1);
  assert.deepEqual(await app.api<AgentStatus>("GET", "/api/agent"), { signIn: "logged-in", added: true });
  await app.api("DELETE", "/api/agent");
  assert.deepEqual(await app.api("GET", "/api/agent/attempt"), { attempt: null });
});

test("cancel during browser handoff ignores the already delivered success", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  const opened = deferred();
  const release = deferred();
  t.after(release.resolve);
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => { opened.resolve(); await release.promise; } });
  const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  await opened.promise;
  assert.equal((await app.api<{ attempt: AgentAttempt }>("DELETE", `/api/agent/attempt/${attempt.id}`)).attempt.state, "cancelled");
  release.resolve();
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});

test("cancelling verification stops the test process and saves no connection", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ holdExec: true });
  const app = await startApp(t, { agent: codex.agent });
  const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  const deadline = Date.now() + 10_000;
  while (!codex.ran().some((run) => run.args[0] === "exec") && Date.now() < deadline) await delay(20);
  const run = codex.ran().find((item) => item.args[0] === "exec");
  assert.ok(run, "The stand-in verification process did not start.");
  assert.equal((await app.api<{ attempt: AgentAttempt }>("DELETE", `/api/agent/attempt/${attempt.id}`)).attempt.state, "cancelled");
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync(run.cwd), false);
});

test("restoring the workspace cancels a waiting attempt before late completion", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  const opened = deferred();
  const release = deferred();
  t.after(release.resolve);
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => { opened.resolve(); await release.promise; } });
  const backup = new Uint8Array(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  await opened.promise;
  assert.equal((await app.raw("POST", "/api/restore", { body: backup })).status, 200);
  release.resolve();
  assert.deepEqual((await app.api<{ attempt: AgentAttempt }>("GET", "/api/agent/attempt")).attempt, { id: attempt.id, state: "cancelled" });
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});

test("a replaced workspace invalidates a still-running attempt without leaving it waiting", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  const first = await startApp(t);
  const second = await startApp(t);
  let database = first.workspace.db;
  const opened = deferred();
  const release = deferred();
  t.after(release.resolve);
  const connection = new AgentConnection(codex.agent, () => database, async () => { opened.resolve(); await release.promise; });
  const attempt = connection.start();
  await opened.promise;
  database = second.workspace.db;
  release.resolve();
  const deadline = Date.now() + 10_000;
  while (connection.latest()?.state !== "cancelled" && Date.now() < deadline) await delay(20);
  assert.deepEqual(connection.latest(), { id: attempt.id, state: "cancelled" });
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});

test("restore cancels an attempt that starts while the backup is uploading", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none });
  const opened = deferred();
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => { opened.resolve(); } });
  const backup = Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  const upload = request(`${app.base}/api/restore`, { method: "POST" });
  const restored = new Promise<number>((resolve, reject) => {
    upload.once("response", (response) => { response.resume(); response.once("end", () => resolve(response.statusCode!)); });
    upload.once("error", reject);
  });
  try {
    upload.write(backup.subarray(0, 512));
    const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
    await opened.promise;
    upload.end(backup.subarray(512));
    assert.equal(await restored, 200);
    assert.deepEqual((await app.api<{ attempt: AgentAttempt }>("GET", "/api/agent/attempt")).attempt, { id: attempt.id, state: "cancelled" });
    assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
    assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
  } finally {
    upload.destroy();
  }
});

test("another sign-in is changed only after an explicit switch action", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.apiKey, loginMode: "success" });
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); } });
  const refused = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  assert.match((await state(app, refused.id, "failed")).error!, /Sign in with ChatGPT instead/);
  assert.deepEqual(urls, []);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
  const switched = await app.api<AgentAttempt>("POST", "/api/agent/attempt", { switchSignIn: true });
  assert.equal((await state(app, switched.id, "connected")).state, "connected");
  assert.equal(urls.length, 1);
  assert.equal(codex.ran().some((run) => run.args.includes("logout")), false);
});

test("failed verification retries the existing ChatGPT session without opening a browser", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ exec: 1 });
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); } });
  const first = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  assert.match((await state(app, first.id, "failed")).error!, /did not answer the test/);
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  codex.set({ exec: 0 });
  const retry = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  assert.equal((await state(app, retry.id, "connected")).state, "connected");
  assert.deepEqual(urls, []);
  assert.equal(codex.ran().filter((run) => run.args[0] === "exec").length, 2);
});

test("browser-launch failure exposes no authorization URL and saves nothing", async (t) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "wait" });
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => { throw new Error("private opener output"); } });
  const attempt = await app.api<AgentAttempt>("POST", "/api/agent/attempt", {});
  const result = await state(app, attempt.id, "failed");
  assert.equal(result.error, "The browser could not open. Try connecting again.");
  assert.equal(JSON.stringify(result).includes("private"), false);
  assert.equal(JSON.stringify(result).includes("auth.openai.com"), false);
  assert.equal((await app.api<AgentStatus>("GET", "/api/agent")).added, false);
  assert.deepEqual(codex.ran().filter((run) => run.args[0] === "exec"), []);
});
