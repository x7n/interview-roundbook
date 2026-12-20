// Intent: browser-first Codex connection; an agent is required only for agent-powered features.
import { CodexCli } from "../../server/codex.ts";
import { fakeCodex, SIGN_IN } from "../fake-codex.ts";
import { startApp, tempHome } from "../support.ts";
import { expect, test } from "./browser.ts";

test("Codex browser sign-in can be cancelled, retried and disconnected", async ({ page, t }) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "wait" });
  let release!: () => void;
  const opening = new Promise<void>((resolve) => { release = resolve; });
  t.after(release);
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); if (urls.length === 2) await opening; } });
  await page.goto(`${app.base}/#/workspace`);
  const panel = page.getByRole("region", { name: "Connect agent" });
  await expect(panel.getByText("Not logged in", { exact: true })).toBeVisible();
  await expect(panel.getByText(/Agent-powered features require a connected agent/)).toBeVisible();
  await expect(panel.getByText("If sign-in is needed, Codex opens OpenAI sign-in in your default browser.")).toBeVisible();
  await panel.getByRole("button", { name: "Check again" }).click();
  expect(urls).toEqual([]);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toEqual([]);

  await panel.getByRole("button", { name: "Codex (default browser)" }).click();
  await expect(panel.getByText("Finish signing in in your browser.")).toBeVisible();
  await page.reload();
  await expect(panel.getByText("Finish signing in in your browser.")).toBeVisible();
  expect(urls).toHaveLength(1);
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText(/No new connection was added/)).toBeVisible();
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toEqual([]);

  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  await panel.getByRole("button", { name: "Codex (default browser)" }).click();
  await expect(panel.getByText("Finish signing in in your browser.")).toBeVisible();
  await expect(panel.getByText("Connected", { exact: true })).toHaveCount(0);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toEqual([]);
  release();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
  expect(urls).toEqual(["https://auth.openai.com/oauth/authorize?client_id=fixture", "https://auth.openai.com/oauth/authorize?client_id=fixture"]);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toHaveLength(1);

  await panel.getByRole("button", { name: "Disconnect" }).click();
  await expect(panel.getByText("Not connected", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Codex (default browser)" })).toBeVisible();
});

test("switching to ChatGPT is explicit and a failed test can be retried without another browser", async ({ page, t }) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.apiKey, loginMode: "success", exec: 1 });
  const urls: string[] = [];
  const app = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); } });
  await page.goto(`${app.base}/#/workspace`);
  const panel = page.getByRole("region", { name: "Connect agent" });
  await expect(panel.getByText(/change the CLI sign-in outside Roundbook/)).toBeVisible();
  await panel.getByRole("button", { name: "Sign in with ChatGPT instead" }).click();
  await expect(panel.getByText(/signed in, but it did not answer the test/)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Retry connection" })).toBeVisible();
  expect(urls).toHaveLength(1);
  codex.set({ signIn: SIGN_IN.chatgpt, exec: 0 });
  await panel.getByRole("button", { name: "Retry connection" }).click();
  await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
  expect(urls).toHaveLength(1);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toHaveLength(2);
  expect(codex.ran().some((run) => run.args.includes("logout"))).toBe(false);
});

test("missing and unsupported Codex versions offer installation or update guidance", async ({ page, t }) => {
  const missing = await startApp(t, { agent: new CodexCli({ PATH: tempHome(t) }, []) });
  await page.goto(`${missing.base}/#/workspace`);
  const panel = page.getByRole("region", { name: "Connect agent" });
  await expect(panel.getByText("Not installed", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Codex CLI" })).toHaveAttribute("href", "https://developers.openai.com/codex/cli");
  await expect(panel.getByRole("button", { name: "Codex (default browser)" })).toHaveCount(0);

  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "unsupported" });
  const urls: string[] = [];
  const old = await startApp(t, { agent: codex.agent, openAuth: async (url) => { urls.push(url); } });
  await page.goto(`${old.base}/#/workspace`);
  await panel.getByRole("button", { name: "Codex (default browser)" }).click();
  await expect(panel.getByRole("alert")).toContainText("Update the Codex CLI");
  await expect(panel.getByRole("alert")).toContainText("try connecting again");
  await panel.getByRole("button", { name: "Check again" }).click();
  await expect(panel.getByRole("button", { name: "Check again" })).toBeEnabled();
  await expect(panel.getByRole("alert")).toContainText("try connecting again");
  expect(urls).toEqual([]);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toEqual([]);
});

test("another tab can replace or disconnect a waiting attempt without leaving stale controls", async ({ page, t }) => {
  const codex = fakeCodex(t);
  codex.set({ signIn: SIGN_IN.none, loginMode: "wait" });
  const app = await startApp(t, { agent: codex.agent, openAuth: async () => {} });
  let hold = false;
  let release!: () => void;
  let intercepted!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const polling = new Promise<void>((resolve) => { intercepted = resolve; });
  t.after(release);
  await page.route("**/api/agent/attempt", async (route) => {
    if (hold && route.request().method() === "GET") { intercepted(); await gate; }
    await route.continue();
  });
  await page.goto(`${app.base}/#/workspace`);
  const panel = page.getByRole("region", { name: "Connect agent" });
  await panel.getByRole("button", { name: "Codex (default browser)" }).click();
  await expect(panel.getByText("Finish signing in in your browser.")).toBeVisible();
  hold = true;
  await polling;
  const first = (await app.api("GET", "/api/agent/attempt")).attempt;
  await app.api("DELETE", `/api/agent/attempt/${first.id}`);
  const replacement = await app.api("POST", "/api/agent/attempt", {});
  const observed = page.waitForResponse(async (response) => response.request().method() === "GET" && response.url().endsWith("/api/agent/attempt") && (await response.json()).attempt?.id === replacement.id);
  hold = false;
  release();
  await observed;
  await panel.getByRole("button", { name: "Cancel" }).click();
  await expect(panel.getByText(/No new connection was added/)).toBeVisible();
  expect((await app.api("GET", "/api/agent/attempt")).attempt).toEqual({ id: replacement.id, state: "cancelled" });

  await panel.getByRole("button", { name: "Codex (default browser)" }).click();
  await expect(panel.getByText("Finish signing in in your browser.")).toBeVisible();
  const statusRefresh = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/api/agent"));
  await app.api("DELETE", "/api/agent");
  await expect(panel.getByRole("button", { name: "Codex (default browser)" })).toBeVisible();
  await statusRefresh;
  await expect(panel.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  expect(codex.ran().filter((run) => run.args[0] === "exec")).toEqual([]);
});
