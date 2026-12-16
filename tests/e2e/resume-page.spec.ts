// Intent: the Résumé page opens on the latest general résumé and edits it where it stands. A person edits a bullet,
// adds a job, uploads a Markdown file and saves each as a new version, and every older version reads as it did.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Resume } from "../../shared/types.ts";
import { generalResume, position, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const MAYA = readFileSync(new URL("../fixtures/resume.md", import.meta.url));
const bodyOf = async (page: Page, base: string, number: number) => {
  const resumes: Resume[] = await (await page.request.get(`${base}/api/resumes`)).json();
  const id = resumes[0]!.versions.find((v) => v.number === number)!.id;
  return (await (await page.request.get(`${base}/api/versions/${id}`)).json()).body as string;
};
const BULLET = "Maintained checkout; built webhook retries and failure logs.";

test("a bullet is edited where it stands and saved as version 2, leaving version 1 as it was", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  const bullet = page.getByRole("textbox", { name: "Bullet under Senior Engineer, Northwind Checkout" }).first();
  await expect(bullet).toHaveValue(BULLET);
  await expect(page.getByRole("button", { name: "Save as version 2" })).toBeDisabled();

  await bullet.fill("Built webhook retries and failure logs.");
  await expect(page.getByRole("button", { name: "Save as version 2" })).toBeEnabled();
  await expect(page.locator(".sheet")).toContainText("Built webhook retries and failure logs.");

  await page.getByRole("link", { name: "Companies" }).click();
  await page.getByRole("link", { name: "Résumé" }).click();
  await expect(bullet).toHaveValue("Built webhook retries and failure logs.");
  await page.getByRole("button", { name: "Discard edits" }).click();
  await expect(bullet).toHaveValue(BULLET);

  await bullet.fill("Built webhook retries and failure logs.");
  await page.getByLabel("What changed").fill("Lead with delivery");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  expect(await bodyOf(page, app.base, 2)).toBe(RESUME.trimEnd().replace("Maintained checkout; built", "Built"));
  expect(await bodyOf(page, app.base, 1)).toBe(RESUME.trimEnd());

  await page.getByRole("link", { name: /^v1/ }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await expect(page.locator(".sheet")).toContainText(BULLET);
});

test("a job and its bullets are added by keyboard, and lines left empty are not saved", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.getByRole("button", { name: "Add job to Experience" }).click();
  await expect(page.getByRole("textbox", { name: "Job title and company" }).nth(1)).toBeFocused();
  await page.keyboard.type("Lead, Alder Labs");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Job dates" }).nth(1)).toBeFocused();
  await page.keyboard.type("2026–");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ran the migration.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Typo");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Bullet under Lead, Alder Labs" })).toHaveCount(3);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Bullet under Lead, Alder Labs" })).toHaveCount(4);
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Bullet under Lead, Alder Labs" })).toHaveCount(3);
  await expect(page.getByRole("textbox", { name: "Bullet under Lead, Alder Labs" }).nth(1)).toBeFocused();
  await page.getByRole("button", { name: "Add bullet to Senior Engineer, Northwind Checkout" }).click();
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  expect(await bodyOf(page, app.base, 2)).toBe(
    RESUME.trimEnd().replace("\n\n## Skills", "\n### Lead, Alder Labs | 2026–\n- Ran the migration.\n\n## Skills"),
  );
  expect(await bodyOf(page, app.base, 1)).toBe(RESUME.trimEnd());
});

test("a Markdown file is uploaded onto the page as a draft and saved as the next version with its original", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.getByRole("textbox", { name: "Bullet under Senior Engineer, Northwind Checkout" }).first().fill("Unsaved edit.");
  await page.locator('input[type="file"]').setInputFiles({ name: "maya.md", mimeType: "", buffer: MAYA });
  await expect(page.getByRole("alert")).toContainText("Replace your unsaved edits with the text of maya.md?");
  await page.getByRole("button", { name: "Keep my edits" }).click();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Maya Okafor");
  await expect(page.getByText("Converted maya.md")).toHaveCount(0);

  await page.locator('input[type="file"]').setInputFiles({ name: "maya.md", mimeType: "", buffer: MAYA });
  await page.getByRole("button", { name: "Replace", exact: true }).click();
  await expect(page.getByText("Converted maya.md on this computer.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Contact line" }).first()).toHaveValue("Senior Backend Engineer");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Original file" }).click();
  expect(readFileSync(await (await download).path()).equals(MAYA)).toBe(true);
  expect(await bodyOf(page, app.base, 1)).toBe(RESUME.trimEnd());
  await page.getByRole("link", { name: /^v1/ }).click();
  await expect(page.getByRole("link", { name: "Original file" })).toHaveCount(0);
});

test("a PDF is uploaded onto the page the same way, and an empty Markdown file is refused", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "empty.md", mimeType: "", buffer: Buffer.alloc(0) });
  await expect(page.getByText("That file is empty. Choose a Markdown file that has your résumé in it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save as version 2" })).toBeDisabled();

  const sam = await generalResume(app, "# Sam Lee\nsam@example.com\n\n## Skills\nGo, Rust and more skills here");
  const pdf = await (await page.request.get(`${app.base}/api/versions/${sam}/pdf`)).body();
  await page.locator('input[type="file"]').setInputFiles({ name: "sam.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByText(/^Read 1 page of sam\.pdf on this computer\./)).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Sam Lee");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("link", { name: "Original file" })).toBeVisible();
});

test("older, sent and tailored versions are read-only, and Start from this one makes a draft of the next", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await generalResume(app);
  const resumeId = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.id;
  const { versionId: second } = await app.api("POST", `/api/resumes/${resumeId}/versions`, { body: RESUME.replace("Maintained checkout; built", "Built"), parentId: first, note: "" });
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: second, submittedOn: "2026-12-10", note: "" });
  await app.api("POST", `/api/positions/${job.id}/tailored`, { parentId: second, body: RESUME.replace("Skills", "Strengths"), note: "" });

  await page.goto(`${app.base}/#/resume/${second}`);
  await expect(page.getByText("Sent, so it cannot change.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Alder Labs · Backend Engineer" })).toBeVisible();
  await expect(page.getByText("on Dec 10, 2026.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);

  await page.goto(`${app.base}/#/resume/${first}`);
  await expect(page.getByText("An earlier version.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Start from this one" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Bullet under Senior Engineer, Northwind Checkout" }).first()).toHaveValue(BULLET);
  await expect(page.getByText("Saving makes version 3; General v2 stays as it is.")).toBeVisible();
  await page.getByRole("button", { name: "Save as version 3" }).click();
  await expect(page.getByRole("heading", { name: "General v3" })).toBeVisible();
  expect(await bodyOf(page, app.base, 3)).toBe(RESUME.trimEnd());

  await page.getByRole("button", { name: "Tailored" }).count();
  await page.getByText("Alder Labs · Backend Engineer").click();
  await page.getByRole("link", { name: /^v1/ }).last().click();
  await expect(page.getByText("Tailored for one position.")).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Start from this one" }).click();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save as version 2" })).toBeDisabled();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Maya O.");
  await expect(page.getByRole("button", { name: "Save as version 2" })).toBeEnabled();
});

test("the page fits a phone and every control is reachable by keyboard", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
  for (const name of ["Name", "Job title and company", "Job dates", "Bullet under Senior Engineer, Northwind Checkout"]) {
    const box = (await page.getByRole("textbox", { name }).first().boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  await page.getByRole("textbox", { name: "Name", exact: true }).focus();
  const reached = new Set<string>();
  for (let step = 0; step < 60 && reached.size < 5; step++) {
    await page.keyboard.press("Tab");
    const label = await page.evaluate(() => {
      const active = document.activeElement as HTMLInputElement | null;
      return active?.getAttribute("aria-label") ?? active?.labels?.[0]?.textContent ?? active?.textContent ?? "";
    });
    for (const wanted of ["Bullet under Senior Engineer", "Add bullet to Senior", "Add job to Experience", "Add section", "What changed"]) if (label.includes(wanted)) reached.add(wanted);
  }
  expect([...reached].sort()).toEqual(["Add bullet to Senior", "Add job to Experience", "Add section", "Bullet under Senior Engineer", "What changed"]);
});
