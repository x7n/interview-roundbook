// Intent: INR-47 keeps browser CLI profiles and workspace overrides independent of the desktop flavor.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the browser CLI opens the requested profile in its overridden workspace", { timeout: 10000 }, async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "roundbook-cli-")));
  const browser = join(root, "browser");
  const child = spawn(process.execPath, ["server/main.ts", "--profile", "maya", "--port", "0", "--no-open"], {
    env: { ...process.env, ROUNDBOOK_HOME: browser, ROUNDBOOK_DESKTOP_FIXTURE_HOME: join(root, "fixture") },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  try {
    const url = await new Promise<string>((resolve, reject) => {
      child.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        const match = output.match(/Roundbook is open at (http:\/\/127\.0\.0\.1:\d+)/);
        if (match) resolve(match[1]!);
      });
      child.once("error", reject);
      child.once("exit", (code) => reject(new Error(`Browser CLI exited before opening: ${code}`)));
    });
    const response = await fetch(`${url}/api/workspace`);
    assert.equal(response.status, 200);
    const workspace = await response.json() as { profile: string; dataDir: string };
    assert.equal(workspace.profile, "maya");
    assert.equal(workspace.dataDir, join(browser, "profiles", "maya"));
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    }
    rmSync(root, { recursive: true, force: true });
  }
});
