// Intent: INR-12 sends Codex's managed authorization URL through the packaged Mac browser bridge.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright";
import { expect, test } from "@playwright/test";
import { fakeCodex, SIGN_IN } from "../fake-codex.ts";

const executablePath = resolve("out/Interview Roundbook Fixture Pilot-darwin-arm64/Interview Roundbook Fixture Pilot.app/Contents/MacOS/RoundbookFixture");

test("packaged Codex sign-in reaches the desktop opener without a real browser or account", async () => {
  const home = mkdtempSync(join(tmpdir(), "roundbook-codex-desktop-"));
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  const cleanups: (() => unknown)[] = [];
  const codex = fakeCodex({ after: (work) => cleanups.unshift(work) });
  codex.set({ signIn: SIGN_IN.none, loginMode: "success" });
  let app: ElectronApplication | undefined;
  try {
    app = await electron.launch({ executablePath, args: ["--use-mock-keychain"], env: { HOME: home, TMPDIR: home, PATH: `${codex.dir}:/usr/bin:/bin`, LANG: "en_US.UTF-8", ROUNDBOOK_DESKTOP_FIXTURE_HOME: home } });
    await app.evaluate(({ shell }) => {
      (globalThis as any).__fixtureAuthUrls = [];
      shell.openExternal = async (url: string) => { (globalThis as any).__fixtureAuthUrls.push(url); };
    });
    const chooser = await app.firstWindow();
    const next = app.waitForEvent("window");
    await chooser.locator("#new").click();
    const page = await next;
    await page.waitForLoadState("domcontentloaded");
    await page.evaluate(() => { location.hash = "#/workspace"; });
    const panel = page.getByRole("region", { name: "Connect agent" });
    await expect(panel.getByText("Not logged in", { exact: true })).toBeVisible();
    await panel.getByRole("button", { name: "Connect Codex" }).click();
    await expect(panel.getByText("Connected", { exact: true })).toBeVisible();
    const urls = await app.evaluate(() => (globalThis as any).__fixtureAuthUrls as string[]);
    expect(urls).toEqual(["https://auth.openai.com/oauth/authorize?client_id=fixture"]);
    expect(codex.ran().filter((run) => run.args[0] === "exec")).toHaveLength(1);
  } finally {
    if (app) await app.close();
    for (const cleanup of cleanups) await cleanup();
    rmSync(home, { recursive: true, force: true });
  }
});
