// Intent: INR-63 approves opt-in, metadata-only personal release notices and an explicit trusted browser handoff.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication } from "playwright";
import { expect, test } from "@playwright/test";

const bundle = resolve("out/Interview Roundbook-darwin-arm64/Interview Roundbook.app");
const release = {
  tag_name: "v0.2.0", draft: false, prerelease: false,
  html_url: "https://github.com/x7n/interview-roundbook/releases/tag/v0.2.0",
  assets: [{ name: "Interview-Roundbook-Personal-0.2.0-darwin-arm64.dmg", state: "uploaded", size: 84000000 }],
};

test("personal release notices require opt-in and open only the validated release page", async () => {
  const root = mkdtempSync(join(tmpdir(), "roundbook-notices-"));
  const data = join(root, "data");
  mkdirSync(data);
  const copy = join(root, "Roundbook.app");
  const feed = join(root, "feed.json");
  const requests = join(root, "requests.log");
  let app: ElectronApplication | undefined;
  try {
    execFileSync("cp", ["-cR", bundle, copy]);
    const manifest = join(copy, "Contents/Resources/app/package.json");
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version: "0.1.0" }));
    const main = join(copy, "Contents/Resources/app/desktop/main.cjs");
    const original = readFileSync(main, "utf8");
    const prelude = `
      const testFs = require("node:fs"), testHttps = require("node:https"), { EventEmitter: TestEmitter } = require("node:events"), { Readable: TestReadable } = require("node:stream");
      const originalTimeout = AbortSignal.timeout; AbortSignal.timeout = (ms) => originalTimeout(Math.min(ms, 50));
      testHttps.get = (url, options, callback) => {
        testFs.appendFileSync(${JSON.stringify(requests)}, JSON.stringify({url, options}) + "\\n");
        const request = new TestEmitter(); let response; request.destroy = () => request.emit("error", new Error("timeout")); options.signal.addEventListener("abort", () => { if (!response) request.destroy(); else if (!response.destroyed) response.destroy(new Error("aborted")); });
        process.nextTick(() => { const fixture = JSON.parse(testFs.readFileSync(${JSON.stringify(feed)}, "utf8")); if (fixture.mode === "timeout") return; let sent = false; response = fixture.mode === "oversized" ? new TestReadable({ read() { if (!sent) { sent = true; this.push("x".repeat(1024 * 1024 + 1)); } } }) : TestReadable.from([JSON.stringify(fixture.body)]); response.statusCode = fixture.status; response.headers = fixture.headers || {}; callback(response); });
        return request;
      };
    `;
    const relocated = original.replace("try {\n  const home = personal ?", `app.setPath("appData", ${JSON.stringify(realpathSync(data))});\ntry {\n  const home = personal ?`);
    expect(relocated).not.toBe(original);
    writeFileSync(main, prelude + relocated);
    writeFileSync(feed, JSON.stringify({ status: 200, body: release }));
    const launch = async () => {
      const running = await electron.launch({ executablePath: join(copy, "Contents/MacOS/InterviewRoundbook") });
      await running.firstWindow();
      await running.evaluate(({ dialog, shell }) => {
        (globalThis as any).notices = [];
        (globalThis as any).opened = [];
        (globalThis as any).answer = 0;
        dialog.showMessageBox = async (options: any) => { (globalThis as any).notices.push(options); return { response: (globalThis as any).answer, checkboxChecked: false }; };
        shell.openExternal = async (url: string) => { (globalThis as any).opened.push(url); };
      });
      return running;
    };
    const requestCount = () => { try { return readFileSync(requests, "utf8").trim().split("\n").length; } catch { return 0; } };
    const invoke = async (label: string) => app!.evaluate(({ Menu }, name) => { const item = Menu.getApplicationMenu()!.items[0]!.submenu!.items.find((entry) => entry.label === name)!; item.click(undefined as any, undefined as any, undefined as any); }, label);
    const notices = async () => app!.evaluate(() => (globalThis as any).notices);
    app = await launch();
    await app.evaluate(({ app: electronApp }) => electronApp.emit("browser-window-focus"));
    expect(requestCount()).toBe(0);
    await invoke("Check for updates…");
    await expect.poll(async () => (await notices()).length).toBe(1);
    expect((await notices())[0]).toMatchObject({ message: "Roundbook 0.2.0 is available", detail: expect.stringContaining("0.1.0"), buttons: ["Later", "View release"] });
    expect(requestCount()).toBe(1);
    const request = JSON.parse(readFileSync(requests, "utf8").trim());
    expect(request.url).toBe("https://api.github.com/repos/x7n/interview-roundbook/releases/latest");
    expect(request.options.headers).toEqual({ Accept: "application/vnd.github+json", "User-Agent": "Interview-Roundbook" });
    await app.evaluate(() => { (globalThis as any).answer = 1; });
    await invoke("Check for updates…");
    await expect.poll(async () => app!.evaluate(() => (globalThis as any).opened)).toEqual([release.html_url]);
    expect(requestCount()).toBe(2);
    const cases = [
      { status: 404, body: {}, message: "No public release is available" },
      { status: 200, body: { ...release, tag_name: "v0.1.0", html_url: "https://github.com/x7n/interview-roundbook/releases/tag/v0.1.0", assets: [{ name: "Interview-Roundbook-Personal-0.1.0-darwin-arm64.dmg", state: "uploaded", size: 84000000 }] }, message: "Roundbook is up to date" },
      { status: 200, body: { ...release, assets: [] }, message: "No compatible personal Mac download" },
      { status: 200, body: { ...release, html_url: "https://example.com/unsafe" }, message: "Unable to check for updates" },
      { status: 502, body: {}, message: "Unable to check for updates" },
      { status: 200, body: {}, mode: "timeout", message: "Unable to check for updates" },
      { status: 200, body: {}, mode: "oversized", message: "Unable to check for updates" },
    ];
    for (const [index, item] of cases.entries()) {
      writeFileSync(feed, JSON.stringify(item));
      await invoke("Check for updates…");
      await expect.poll(async () => (await notices()).length).toBe(index + 3);
      expect((await notices()).at(-1).message).toBe(item.message);
    }
    expect(await app.evaluate(() => (globalThis as any).opened)).toEqual([release.html_url]);
    writeFileSync(feed, JSON.stringify({ status: 200, body: release }));
    await app.evaluate(({ Menu }) => { const item = Menu.getApplicationMenu()!.items[0]!.submenu!.items.find((entry) => entry.label === "Notify me about new versions")!; item.click(undefined as any, undefined as any, undefined as any); });
    await app.evaluate(({ app: electronApp }) => electronApp.emit("browser-window-focus"));
    await expect.poll(requestCount).toBe(10);
    await app.evaluate(({ app: electronApp }) => electronApp.emit("browser-window-focus"));
    expect(requestCount()).toBe(10);
    await app.evaluate(({ app: electronApp }) => { const now = Date.now(); Date.now = () => now + 24 * 60 * 60 * 1000 + 1; electronApp.emit("browser-window-focus"); });
    await expect.poll(requestCount).toBe(11);
    expect((await notices()).length).toBe(9);
    writeFileSync(feed, JSON.stringify({ status: 429, body: {}, headers: { "retry-after": "60" } }));
    await invoke("Check for updates…");
    await expect.poll(async () => (await notices()).length).toBe(10);
    expect((await notices()).at(-1).message).toBe("Unable to check for updates");
    await invoke("Check for updates…");
    await expect.poll(async () => (await notices()).length).toBe(11);
    expect(requestCount()).toBe(12);
    writeFileSync(feed, JSON.stringify({ status: 200, body: release }));
    await app.evaluate(() => { const now = Date.now(); Date.now = () => now + 61_000; });
    await invoke("Check for updates…");
    await expect.poll(requestCount).toBe(13);
    await expect.poll(async () => (await app!.evaluate(() => (globalThis as any).opened)).length).toBe(2);
    writeFileSync(feed, JSON.stringify({ status: 403, body: {}, headers: { "x-ratelimit-reset": "9999999999" } }));
    const now = await app.evaluate(() => Date.now());
    await invoke("Check for updates…");
    await expect.poll(async () => (await notices()).length).toBe(13);
    await app.close(); app = undefined;
    const pref = join(data, "Interview Roundbook Personal/electron-data/release-notices.json");
    const stored = JSON.parse(readFileSync(pref, "utf8"));
    expect(stored).toMatchObject({ enabled: true, later: "0.2.0" });
    expect(stored.backoffUntil).toBe(now + 24 * 60 * 60 * 1000);
  } finally {
    if (app) await app.close().catch(() => {});
    rmSync(root, { recursive: true, force: true });
  }
});
