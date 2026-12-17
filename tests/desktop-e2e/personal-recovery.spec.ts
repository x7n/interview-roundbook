// Intent: INR-63 retains the personal app's update and rollback path without overwriting newer edits.
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";
import { expect, test } from "@playwright/test";

const bundle = resolve("out/Interview Roundbook-darwin-arm64/Interview Roundbook.app");

test("a personal reinstall, interrupted update and snapshot rollback preserve later edits", async () => {
  test.setTimeout(120_000);
  const root = mkdtempSync(join(tmpdir(), "roundbook-personal-recovery-"));
  const data = join(root, "data"); mkdirSync(data);
  const profile = join(data, "Interview Roundbook Personal/profiles/default");
  let app: ElectronApplication | undefined;
  try {
    const binaries = ["0.1.0", "0.2.0"].map((version) => {
      const copy = join(root, `${version}.app`);
      execFileSync("cp", ["-cR", bundle, copy]);
      const manifest = join(copy, "Contents/Resources/app/package.json");
      writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), version }));
      const main = join(copy, "Contents/Resources/app/desktop/main.cjs");
      const source = readFileSync(main, "utf8");
      const isolated = source.replace("try {\n  const home = personal ?", `app.setPath("appData", ${JSON.stringify(realpathSync(data))});\ntry {\n  const home = personal ?`);
      expect(isolated).not.toBe(source);
      writeFileSync(main, isolated);
      return copy;
    });
    const installed = join(root, "Installed.app");
    const replace = (source: string) => { rmSync(installed, { recursive: true, force: true }); execFileSync("cp", ["-cR", source, installed]); };
    const launch = async () => {
      const running = await electron.launch({ executablePath: join(installed, "Contents/MacOS/InterviewRoundbook") });
      const chooser = await running.firstWindow();
      await running.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }); });
      return { running, chooser };
    };
    const enter = async (chooser: Page, selector: string) => {
      const next = app!.waitForEvent("window"); await chooser.locator(selector).click(); const page = await next; await page.waitForLoadState("domcontentloaded"); return page;
    };
    const answer = (page: Page) => page.evaluate(async () => (await (await fetch("/api/questions/design-webhook-delivery")).json()).answer);
    const save = (page: Page, body: string) => page.evaluate(async (value) => { await fetch("/api/questions/design-webhook-delivery/answer", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ body: value }) }); }, body);
    replace(binaries[0]!);
    let started = await launch(); app = started.running;
    let page = await enter(started.chooser, "#new");
    const attachment = readFileSync(resolve("tests/fixtures/resume.md"), "utf8");
    const fileId = await page.evaluate(async (body) => {
      const imported = await (await fetch("/api/resumes/import", { method: "POST", headers: { "x-file-name": "maya.md" }, body })).json();
      const response = await fetch("/api/resumes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "General", body: imported.text, fileId: imported.fileId, note: "Imported" }) });
      if (!response.ok) throw new Error("Could not attach the résumé.");
      return imported.fileId as string;
    }, attachment);
    const attached = (view: Page) => view.evaluate(async (id) => (await fetch(`/api/files/${id}`)).text(), fileId);
    await save(page, "Before reinstall"); await app.close(); app = undefined;
    replace(binaries[0]!);
    started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default");
    page = await enter(started.chooser, "#open");
    expect(await answer(page)).toBe("Before reinstall"); expect(await attached(page)).toBe(attachment);
    await save(page, "Before personal update"); await app.close(); app = undefined;
    const before = JSON.parse(readFileSync(join(profile, "active.json"), "utf8"));
    replace(binaries[1]!);
    const migration = join(installed, "Contents/Resources/app/desktop/profile.ts");
    const source = readFileSync(migration, "utf8");
    const interrupted = source.replace("    activateGeneration(profileDir, { ...pointer, release: RELEASE, snapshot: snapshotName }, () => { switched = true; });", "    process.exit(97);");
    expect(interrupted).not.toBe(source); writeFileSync(migration, interrupted);
    started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default");
    await started.chooser.locator("#open").click();
    await expect(started.chooser.locator("#error")).not.toBeEmpty();
    expect(JSON.parse(readFileSync(join(profile, "active.json"), "utf8"))).toEqual(before);
    await app.close(); app = undefined;
    replace(binaries[0]!); started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default");
    page = await enter(started.chooser, "#open"); expect(await answer(page)).toBe("Before personal update"); expect(await attached(page)).toBe(attachment);
    await app.close(); app = undefined;
    replace(binaries[1]!);
    started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default");
    page = await enter(started.chooser, "#open"); expect(await answer(page)).toBe("Before personal update"); expect(await attached(page)).toBe(attachment);
    await save(page, "After personal update"); await app.close(); app = undefined;
    const after = JSON.parse(readFileSync(join(profile, "active.json"), "utf8"));
    expect(after.generation).toBe(before.generation); expect(after.snapshot).toMatch(/^before-update-/);
    replace(binaries[0]!); started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default"); await started.chooser.locator("#snapshot").selectOption(after.snapshot);
    page = await enter(started.chooser, "#recover"); expect(await answer(page)).toBe("Before personal update");
    await app.close(); app = undefined;
    replace(binaries[1]!); started = await launch(); app = started.running;
    await started.chooser.locator("#existing").selectOption("default"); await started.chooser.locator("#generation").selectOption(after.generation);
    page = await enter(started.chooser, "#switch"); expect(await answer(page)).toBe("After personal update"); expect(await attached(page)).toBe(attachment);
  } finally {
    if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; }).catch(() => {}); await app.close().catch(() => {}); }
    rmSync(root, { recursive: true, force: true });
  }
});
