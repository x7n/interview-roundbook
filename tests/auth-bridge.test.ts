// Intent: INR-12 opens only Codex's approved authorization URL in the system browser and propagates failures.
import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { browserOpener } from "../server/browser-open.ts";
import { tempHome } from "./support.ts";

const { createUtilityAuthBridge, handleAuthOpen } = createRequire(import.meta.url)("../desktop/auth-bridge.cjs");
const url = "https://auth.openai.com/oauth/authorize?client_id=fixture&state=fixture";

test("the local browser launcher passes the unchanged URL as one argument and reports failure", async (t) => {
  const dir = tempHome(t);
  const script = join(dir, "opener.cjs");
  const executable = join(dir, "opener");
  writeFileSync(script, 'require("node:fs").writeFileSync(require("node:path").join(__dirname,"received.json"), JSON.stringify(process.argv.slice(2))); process.exit(process.argv[2].includes("fail") ? 1 : 0);');
  writeFileSync(executable, `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
  chmodSync(executable, 0o755);
  const open = browserOpener(executable);
  await open(url);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "received.json"), "utf8")), [url]);
  await assert.rejects(open(`${url}&fail=1`), /Browser opener failed/);
});

test("the desktop bridge opens a validated authorization URL once and returns the outcome", async () => {
  const opened: string[] = [];
  let bridge: ReturnType<typeof createUtilityAuthBridge>;
  const port = { postMessage: (message: unknown) => { void handleAuthOpen(message, async (value: string) => { opened.push(value); }, (result: unknown) => bridge.receive(result)); } };
  bridge = createUtilityAuthBridge(port);
  await bridge.open(url);
  assert.deepEqual(opened, [url]);
  bridge.stop();
});

test("the desktop bridge rejects unexpected URLs and hides opener errors", async () => {
  const opened: string[] = [];
  let bridge: ReturnType<typeof createUtilityAuthBridge>;
  const port = { postMessage: (message: unknown) => { void handleAuthOpen(message, async (value: string) => { opened.push(value); throw new Error("private opener output"); }, (result: unknown) => bridge.receive(result)); } };
  bridge = createUtilityAuthBridge(port);
  await assert.rejects(bridge.open("https://example.com/oauth/authorize?secret=private"), (error: Error) => error.message === "Browser opener failed.");
  assert.deepEqual(opened, []);
  await assert.rejects(bridge.open(url), (error: Error) => error.message === "Browser opener failed.");
  assert.deepEqual(opened, [url]);
  bridge.stop();
});

test("desktop cancellation discards a late browser result", async () => {
  let finish!: () => void;
  const blocked = new Promise<void>((resolve) => { finish = resolve; });
  let bridge: ReturnType<typeof createUtilityAuthBridge>;
  const port = { postMessage: (message: unknown) => { void handleAuthOpen(message, async () => blocked, (result: unknown) => bridge.receive(result)); } };
  bridge = createUtilityAuthBridge(port);
  const controller = new AbortController();
  const result = assert.rejects(bridge.open(url, controller.signal), /Browser opener failed/);
  controller.abort();
  await result;
  finish();
  bridge.stop();
});
