// Intent: the approved macOS pilot opens fixture profiles, preserves work on quit, and exchanges backups with the browser workspace.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { expect, test } from "@playwright/test";
import { Workspace } from "../../server/workspace.ts";

const executablePath = resolve("out/Interview Roundbook Fixture Pilot-darwin-arm64/Interview Roundbook Fixture Pilot.app/Contents/MacOS/RoundbookFixture");
const sql = readFileSync(fileURLToPath(new URL("../fixtures/workspace-v1.sql", import.meta.url)), "utf8");
const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");

async function launch(home: string, binary = executablePath): Promise<{ app: ElectronApplication; chooser: Page }> {
  const app = await electron.launch({ executablePath: binary, env: { ...process.env, ROUNDBOOK_DESKTOP_FIXTURE_HOME: home } });
  return { app, chooser: await app.firstWindow() };
}
async function enter(app: ElectronApplication, chooser: Page, action: string): Promise<Page> {
  const window = app.waitForEvent("window");
  await chooser.locator(action).click();
  const page = await window;
  await page.waitForLoadState("domcontentloaded");
  return page;
}

test("a fixture profile saves a pending edit on quit and refuses a separate client", async () => {
  const home = mkdtempSync(join(tmpdir(), "roundbook-desktop-fixture-"));
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  let app: ElectronApplication | undefined;
  try {
    const started = await launch(home);
    app = started.app;
    const page = await enter(app, started.chooser, "#new");
    expect(await page.evaluate(() => typeof process)).toBe("undefined");
    expect((await fetch(new URL("/api/workspace", page.url()))).status).toBe(403);
    await page.evaluate(() => { location.hash = "#/questions/design-webhook-delivery"; });
    const api = page.getByLabel("API", { exact: true });
    await api.fill("Fixture edit saved on quit");
    await app.close();
    app = undefined;
    const reopened = await launch(home);
    app = reopened.app;
    await reopened.chooser.locator("#existing").selectOption("default");
    const next = await enter(app, reopened.chooser, "#open");
    await next.evaluate(() => { location.hash = "#/questions/design-webhook-delivery"; });
    await expect(next.getByLabel("API", { exact: true })).toHaveValue("Fixture edit saved on quit");
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(home, { recursive: true, force: true });
  }
});

test("fixture releases reuse a compatible generation and recovery preserves newer edits", async () => {
  const root = mkdtempSync(join(tmpdir(), "roundbook-desktop-release-"));
  const home = join(root, "workspace");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(home);
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  const bundle = resolve("out/Interview Roundbook Fixture Pilot-darwin-arm64/Interview Roundbook Fixture Pilot.app");
  const binaries: string[] = [];
  let app: ElectronApplication | undefined;
  const pointer = join(home, "profiles", "default", "active.json");
  try {
    for (const release of ["0.1.0-fixture.1", "0.1.0-fixture.2"]) {
      const copy = join(root, `${release}.app`);
      execFileSync("cp", ["-cR", bundle, copy]);
      const manifest = join(copy, "Contents", "Resources", "app", "package.json");
      writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version: release }));
      binaries.push(join(copy, "Contents", "MacOS", "RoundbookFixture"));
    }
    const old = await launch(home, binaries[0]!);
    app = old.app;
    const first = await enter(app, old.chooser, "#new");
    await first.evaluate(async () => {
      await fetch("/api/questions/design-webhook-delivery/answer", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "Before fixture update" }) });
    });
    await app.close();
    app = undefined;
    const before = JSON.parse(readFileSync(pointer, "utf8"));
    const fresh = await launch(home, binaries[1]!);
    app = fresh.app;
    await fresh.chooser.locator("#existing").selectOption("default");
    const second = await enter(app, fresh.chooser, "#open");
    const answer = await second.evaluate(async () => (await (await fetch("/api/questions/design-webhook-delivery")).json()).answer);
    expect(answer).toBe("Before fixture update");
    await second.evaluate(async () => {
      await fetch("/api/questions/design-webhook-delivery/answer", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "After fixture update" }) });
    });
    await app.close();
    app = undefined;
    const after = JSON.parse(readFileSync(pointer, "utf8"));
    expect(after.generation).toBe(before.generation);
    expect(after.snapshot).toMatch(/^before-update-/);
    const back = await launch(home, binaries[0]!);
    app = back.app;
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); });
    await back.chooser.locator("#existing").selectOption("default");
    await back.chooser.locator("#snapshot").selectOption(after.snapshot);
    const recovered = await enter(app, back.chooser, "#recover");
    expect(await recovered.evaluate(async () => (await (await fetch("/api/questions/design-webhook-delivery")).json()).answer)).toBe("Before fixture update");
    await app.close();
    app = undefined;
    const latest = await launch(home, binaries[1]!);
    app = latest.app;
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); });
    await latest.chooser.locator("#existing").selectOption("default");
    await latest.chooser.locator("#generation").selectOption(after.generation);
    const reopened = await enter(app, latest.chooser, "#switch");
    expect(await reopened.evaluate(async () => (await (await fetch("/api/questions/design-webhook-delivery")).json()).answer)).toBe("After fixture update");
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(root, { recursive: true, force: true });
  }
});

test("a failed save lets the user stay or explicitly leave", async () => {
  const home = mkdtempSync(join(tmpdir(), "roundbook-desktop-fixture-"));
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  let app: ElectronApplication | undefined;
  try {
    const started = await launch(home);
    app = started.app;
    const page = await enter(app, started.chooser, "#new");
    await app.evaluate(({ dialog }) => {
      (globalThis as any).fixtureClosePrompts = 0;
      dialog.showMessageBoxSync = () => { (globalThis as any).fixtureClosePrompts += 1; return 0; };
    });
    await page.evaluate(() => { window.__roundbookPrepareToClose = async () => false; });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect.poll(() => app!.evaluate(() => (globalThis as any).fixtureClosePrompts)).toBe(1);
    expect(page.isClosed()).toBe(false);
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
    const closing = page.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => {});
    await closing;
    await app.close().catch(() => {});
    app = undefined;
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(home, { recursive: true, force: true });
  }
});

test("an unsaved résumé draft offers a choice to stay or leave", async () => {
  const home = mkdtempSync(join(tmpdir(), "roundbook-desktop-fixture-"));
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  let app: ElectronApplication | undefined;
  try {
    const started = await launch(home);
    app = started.app;
    const page = await enter(app, started.chooser, "#new");
    await page.evaluate(() => { location.hash = "#/resume"; });
    const draft = page.getByLabel("Résumé text");
    await draft.fill("# Fixture Person\n\nUncommitted résumé draft");
    await app.evaluate(({ app: running, dialog }) => {
      (globalThis as any).fixtureDraftPrompts = 0;
      (globalThis as any).fixtureQuit = running.quit.bind(running);
      running.quit = () => {};
      dialog.showMessageBoxSync = () => { (globalThis as any).fixtureDraftPrompts += 1; return 0; };
    });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await expect.poll(() => app!.evaluate(() => (globalThis as any).fixtureDraftPrompts)).toBe(1);
    await expect(draft).toHaveValue("# Fixture Person\n\nUncommitted résumé draft");
    await app.evaluate(({ app: running, dialog }) => { running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; });
    const closing = page.waitForEvent("close");
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close()).catch(() => {});
    await closing;
    await app.close().catch(() => {});
    app = undefined;
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(home, { recursive: true, force: true });
  }
});

test("PDF downloads keep the app usable on error and save a valid file", async () => {
  const home = mkdtempSync(join(tmpdir(), "roundbook-desktop-fixture-"));
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  let app: ElectronApplication | undefined;
  try {
    const started = await launch(home);
    app = started.app;
    const page = await enter(app, started.chooser, "#new");
    await app.evaluate(({ dialog }) => {
      (globalThis as any).fixtureErrors = [];
      dialog.showErrorBox = (title, message) => { (globalThis as any).fixtureErrors.push({ title, message }); };
    });
    await expect(page.getByRole("navigation", { name: "Roundbook" })).toBeVisible();
    const url = page.url();
    const version = await page.evaluate(async () => {
      const response = await fetch("/api/resumes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "General", body: "# Fixture Person\n\n🚀", note: "" }) });
      return (await response.json()).versionId as string;
    });
    await page.evaluate((id) => { const a = document.createElement("a"); a.href = `/api/versions/${id}/pdf`; document.body.append(a); a.click(); }, version);
    await expect.poll(() => app!.evaluate(() => (globalThis as any).fixtureErrors.length)).toBe(1);
    expect(page.url()).toBe(url);
    await expect(page.getByRole("navigation", { name: "Roundbook" })).toBeVisible();
    expect((await app.evaluate(() => (globalThis as any).fixtureErrors[0].message)) as string).toMatch(/character|draw/i);
    const valid = await page.evaluate(async () => {
      const response = await fetch("/api/resumes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Valid", body: "# Fixture Person\n\nSoftware engineer", note: "" }) });
      return (await response.json()).versionId as string;
    });
    const pdf = join(home, "fixture.pdf");
    await app.evaluate(({ BrowserWindow }, path) => {
      (globalThis as any).fixtureDownload = "waiting";
      BrowserWindow.getAllWindows()[0]!.webContents.session.once("will-download", (_event, item) => {
        (globalThis as any).fixtureDownload = "started";
        item.setSavePath(path);
        item.once("done", (_done, state) => { (globalThis as any).fixtureDownload = state; });
      });
    }, pdf);
    await page.evaluate((id) => { const a = document.createElement("a"); a.href = `/api/versions/${id}/pdf`; document.body.append(a); a.click(); }, valid);
    await expect.poll(() => app!.evaluate(() => (globalThis as any).fixtureDownload)).toBe("completed");
    expect(readFileSync(pdf).subarray(0, 5).toString()).toBe("%PDF-");
    await app.close();
    app = undefined;
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(home, { recursive: true, force: true });
  }
});

test("a version 1 fixture imports unchanged and its desktop backup opens in a browser workspace", async () => {
  const root = mkdtempSync(join(tmpdir(), "roundbook-desktop-fixture-"));
  const home = join(root, "desktop");
  const { mkdirSync } = await import("node:fs");
  mkdirSync(home);
  writeFileSync(join(home, ".roundbook-desktop-fixture"), "roundbook-fixture-only\n");
  const source = join(root, "old.db");
  const original = new DatabaseSync(source);
  original.exec(sql);
  original.close();
  const before = digest(source);
  let app: ElectronApplication | undefined;
  try {
    const started = await launch(home);
    app = started.app;
    await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file], bookmarks: [] }); }, source);
    await started.chooser.locator("#name").fill("maya");
    await started.chooser.locator("#choose").click();
    await expect(started.chooser.locator("#source")).toContainText(source);
    const page = await enter(app, started.chooser, "#import");
    const board = await page.evaluate(async () => (await fetch("/api/board")).json());
    expect(board).toHaveLength(3);
    expect(digest(source)).toBe(before);
    const backup = await page.evaluate(async () => {
      const bytes = new Uint8Array(await (await fetch("/api/backup")).arrayBuffer());
      return Array.from(bytes);
    });
    const upload = join(root, "desktop.roundbook-backup");
    writeFileSync(upload, Buffer.from(backup));
    const browser = new Workspace(join(root, "browser"), "maya");
    try {
      browser.restore(upload);
      expect((browser.db.prepare("SELECT count(*) AS n FROM positions").get() as { n: number }).n).toBe(3);
      const file = browser.db.prepare("SELECT sha256, bytes FROM files LIMIT 1").get() as { sha256: string; bytes: Uint8Array };
      expect(createHash("sha256").update(file.bytes).digest("hex")).toBe(file.sha256);
    } finally { browser.close(); }
    const restored = await page.evaluate(async (savedBytes) => {
      await fetch("/api/questions/design-webhook-delivery/answer", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: "Newer work before restore" }) });
      const response = await fetch("/api/restore", { method: "POST", body: new Uint8Array(savedBytes) });
      return { status: response.status, body: await response.json() };
    }, backup);
    expect(restored.status).toBe(200);
    expect(await page.evaluate(async () => (await (await fetch("/api/questions/design-webhook-delivery")).json()).answer)).toBe("Queue, worker, dead letters");
    const retained = new DatabaseSync(restored.body.keptAs, { readOnly: true });
    try { expect((retained.prepare("SELECT body FROM answers WHERE question_id = 'design-webhook-delivery'").get() as { body: string }).body).toBe("Newer work before restore"); }
    finally { retained.close(); }
    expect(digest(source)).toBe(before);
  } finally {
    if (app) { await app.evaluate(({ app: running, dialog }) => { if ((globalThis as any).fixtureQuit) running.quit = (globalThis as any).fixtureQuit; dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(root, { recursive: true, force: true });
  }
});
