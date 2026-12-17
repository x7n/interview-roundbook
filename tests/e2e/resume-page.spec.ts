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
  await page.keyboard.press("Tab");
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
  await expect(page.getByRole("textbox", { name: "Bullet under Senior Engineer, Northwind Checkout" }).first()).toHaveValue("Unsaved edit.");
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

const bulletBox = (page: Page) => page.getByRole("textbox", { name: "Bullet under Senior Engineer, Northwind Checkout" }).first();
const save = (page: Page, number: number) => page.getByRole("button", { name: `Save as version ${number}` });

test("two general résumés keep separate drafts, and an edit made in either mode shows in the other", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await app.api("POST", "/api/resumes", { name: "Platform", body: "# Pat Lee\n\n## Skills\nGo and Rust", note: "" });
  await page.goto(`${app.base}/#/resume`);
  await bulletBox(page).fill("Edited in lines.");
  await page.getByRole("button", { name: "As text" }).click();
  const text = page.getByLabel("Résumé text");
  await expect(text).toHaveValue(RESUME.trimEnd().replace(BULLET, "Edited in lines."));
  await text.fill((await text.inputValue()).replace("TypeScript, PostgreSQL", "TypeScript, Go"));
  await page.getByRole("button", { name: "Line by line" }).click();
  await expect(page.getByRole("textbox", { name: "Text under Skills" })).toHaveValue("TypeScript, Go");
  await expect(bulletBox(page)).toHaveValue("Edited in lines.");

  await page.locator("summary", { hasText: "Platform" }).click();
  await page.getByRole("link", { name: /^v1/ }).last().click();
  await expect(page.getByRole("heading", { name: "Platform v1" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Text under Skills" })).toHaveValue("Go and Rust");
  await expect(page.getByText("Unsaved edits.")).toHaveCount(0);
  await page.getByRole("textbox", { name: "Text under Skills" }).fill("Go");
  await save(page, 2).click();
  await expect(page.getByRole("heading", { name: "Platform v2" })).toBeVisible();

  await page.locator("summary", { hasText: "General" }).click();
  await page.getByRole("link", { name: /^v1/ }).first().click();
  await expect(bulletBox(page)).toHaveValue("Edited in lines.");
  expect(await bodyOf(page, app.base, 1)).toBe(RESUME.trimEnd());
});

test("an uploaded Markdown file with a character the PDF font lacks is warned about on an existing version, and Start from this one asks before replacing a draft", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await generalResume(app);
  const resumeId = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.id;
  await app.api("POST", `/api/resumes/${resumeId}/versions`, { body: RESUME.replace("Maintained checkout; built", "Built"), parentId: first, note: "" });
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "sam.md", mimeType: "", buffer: Buffer.from("# Sam Lee\n\n## Skills\nGo and 🚀") });
  await expect(page.getByRole("alert")).toContainText("The PDF font cannot draw 🚀");
  await page.getByRole("button", { name: "As text" }).click();
  const text = page.getByLabel("Résumé text");
  await text.fill((await text.inputValue()).replace(" and 🚀", ""));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(save(page, 3)).toBeEnabled();

  await page.getByRole("link", { name: /^v1/ }).click();
  await expect(page.getByText("You have unsaved edits to General v2.")).toBeVisible();
  await page.getByRole("button", { name: "Start from this one" }).click();
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("link", { name: "Go to them" }).click();
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByLabel("Résumé text")).toHaveValue(/^# Sam Lee/);
  await page.getByRole("link", { name: /^v1/ }).click();
  await page.getByRole("button", { name: "Start from this one" }).click();
  await page.getByRole("button", { name: "Start from this one" }).last().click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByLabel("Résumé text")).toHaveValue(RESUME.trimEnd());
});

test("a file that converts to the latest text is still savable, and can be uploaded from a sent version", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: first, submittedOn: "2026-12-10", note: "" });
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByText("Sent, so it cannot change.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "same.md", mimeType: "", buffer: Buffer.from(RESUME) });
  await expect(page.getByText("Converted same.md on this computer.")).toBeVisible();
  await expect(save(page, 2)).toBeEnabled();
  await save(page, 2).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Original file" })).toBeVisible();
  await page.getByRole("link", { name: /^v1/ }).click();
  await expect(page.getByText("An earlier version.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "next.md", mimeType: "", buffer: Buffer.from("# Next Person\n\n## Skills\nGo and more things to say") });
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Next Person");
  expect(await bodyOf(page, app.base, 2)).toBe(RESUME.trimEnd());
});

test("nothing can be typed while a save or an upload is in flight, so an answer never overwrites newer edits", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/resumes/*/versions", async (route) => { await held; await route.continue(); });
  await bulletBox(page).fill("Saved text.");
  await save(page, 2).click();
  await expect(bulletBox(page)).toBeDisabled();
  await expect(page.getByRole("button", { name: "Discard edits" })).toBeDisabled();
  release();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(bulletBox(page)).toHaveValue("Saved text.");
  await expect(page.getByRole("button", { name: "Discard edits" })).toHaveCount(0);

  let free = () => {};
  const wait = new Promise<void>((resolve) => { free = resolve; });
  await page.route("**/api/resumes/import", async (route) => { await wait; await route.continue(); });
  await page.locator('input[type="file"]').setInputFiles({ name: "late.md", mimeType: "", buffer: Buffer.from("# Late\n\n## Skills\nGo and more things to say") });
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toBeDisabled();
  free();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Late");
});

test("an untitled job holding text blocks saving, existing literal marks survive, and Enter and Backspace work on every line box", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app, "# Sam Lee\nsam@example.com\n\n## Notes\n###\nGo and #hashtags\n\n## Skills\nGo");
  await page.goto(`${app.base}/#/resume`);
  const notes = page.getByRole("textbox", { name: "Text under Notes" });
  await expect(notes.first()).toHaveValue("###");
  await notes.last().fill("# Not a name");
  await expect(notes.last()).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("A text line starts with a mark");
  await expect(save(page, 2)).toBeDisabled();
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByRole("alert")).toContainText("A text line starts with a mark");
  await expect(save(page, 2)).toBeDisabled();
  await page.getByRole("button", { name: "Line by line" }).click();
  await expect(page.getByRole("alert")).toContainText("A text line starts with a mark");
  await page.getByRole("link", { name: "Companies" }).click();
  await page.getByRole("link", { name: "Résumé" }).click();
  await expect(page.getByRole("alert")).toContainText("A text line starts with a mark");
  await expect(save(page, 2)).toBeDisabled();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveCount(1);
  await notes.last().fill("Not a #name");
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.getByRole("button", { name: "Add job to Skills" }).click();
  await page.getByRole("textbox", { name: "Bullet under this job" }).fill("Orphan");
  await expect(page.getByRole("alert")).toContainText("A job or section has text under it but no title");
  await expect(save(page, 2)).toBeDisabled();
  await page.getByRole("textbox", { name: "Job title and company" }).focus();
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Job title and company" })).toHaveCount(1);
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByRole("alert")).toContainText("A job or section has text under it but no title");
  await expect(save(page, 2)).toBeDisabled();
  await page.getByRole("button", { name: "Line by line" }).click();
  await expect(page.getByRole("alert")).toContainText("A job or section has text under it but no title");
  await expect(save(page, 2)).toBeDisabled();
  await page.getByRole("textbox", { name: "Job title and company" }).fill("Lead, Alder Labs");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(save(page, 2)).toBeEnabled();
  await save(page, 2).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  expect(await bodyOf(page, app.base, 2)).toBe("# Sam Lee\nsam@example.com\n\n## Notes\n###\nNot a #name\n\n## Skills\nGo\n### Lead, Alder Labs\n- Orphan");

  await page.getByRole("textbox", { name: "Contact line" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Bullet under the top" })).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Bullet under the top" })).toBeFocused();
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Bullet under the top" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Contact line" })).toBeFocused();
  await page.getByRole("textbox", { name: "Section heading" }).last().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Bullet under Skills" })).toHaveCount(1);
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Bullet under Skills" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Section heading" }).last().fill("");
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("textbox", { name: "Section heading" })).toHaveCount(2);
});

test("Upload, Save and Discard work from the keyboard, and no focused control is covered at phone width", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.base}/#/resume`);
  const chooser = page.waitForEvent("filechooser");
  await page.locator('input[type="file"]').focus();
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "kb.md", mimeType: "", buffer: Buffer.from("# Kay Bee\n\n## Skills\nGo and more things to say") });
  await expect(page.getByText("Converted kb.md on this computer.")).toBeVisible();
  await page.getByRole("button", { name: "Discard edits" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Maya Okafor");

  await bulletBox(page).fill("Tabbed.");
  await page.getByRole("textbox", { name: "Name", exact: true }).focus();
  let covered = "";
  let reachedSave = false;
  for (let step = 0; step < 60 && !reachedSave; step++) {
    await page.keyboard.press("Tab");
    covered ||= await page.evaluate(() => {
      const active = document.activeElement as HTMLElement;
      const box = active.getBoundingClientRect();
      const top = document.elementFromPoint(box.x + box.width / 2, Math.min(box.y + box.height / 2, innerHeight - 1));
      return top && (active === top || active.contains(top) || top.contains(active) || (active as HTMLInputElement).labels?.[0] === top) ? "" : `${active.outerHTML.slice(0, 80)} is covered by ${top?.outerHTML.slice(0, 80)}`;
    });
    reachedSave = await page.evaluate(() => document.activeElement?.textContent === "Save as version 2");
  }
  expect(covered).toBe("");
  expect(reachedSave).toBe(true);
  await page.keyboard.press("Space");
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
});

test("a pending save leaves the newer draft from an earlier résumé version intact", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await generalResume(app);
  const resumeId = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.id;
  const second = RESUME.replace("Maintained checkout; built", "Built");
  await app.api("POST", `/api/resumes/${resumeId}/versions`, { body: second, parentId: first, note: "" });
  await page.goto(`${app.base}/#/resume`);
  const editedBullet = "Built webhook retries and added dashboards for delivery failures.";
  await bulletBox(page).fill(editedBullet);
  const { promise: held, resolve: release } = Promise.withResolvers<void>();
  await page.route(`**/api/resumes/${resumeId}/versions`, async (route) => { await held; await route.continue(); }, { times: 1 });
  try {
    await save(page, 3).click();
    await expect(page.getByRole("button", { name: "Saving…" })).toBeVisible();
    await page.getByRole("link", { name: /^v1\b/ }).click();
    await page.getByRole("button", { name: "Start from this one" }).click();
    await page.getByRole("group", { name: "Replace your unsaved edits with this version?" })
      .getByRole("button", { name: "Start from this one" }).click();
    await expect(bulletBox(page)).toHaveValue(BULLET);
  } finally {
    release();
  }
  // Opening the saved version creates a new editor, so choose its text view only after the transition.
  await expect(page.getByRole("heading", { name: "General v3" })).toBeVisible();
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByLabel("Résumé text")).toHaveValue(RESUME.trimEnd());
  await expect(save(page, 4)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Discard edits" })).toBeVisible();
  expect(await bodyOf(page, app.base, 3)).toBe(second.trimEnd().replace("Built webhook retries and failure logs.", editedBullet));
});

test("a pending original stays savable when the text is edited back to the latest version", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "same.md", mimeType: "", buffer: Buffer.from(RESUME) });
  await expect(page.getByText("Converted same.md on this computer.")).toBeVisible();
  await page.getByRole("button", { name: "As text" }).click();
  const text = page.getByLabel("Résumé text");
  await text.fill(`${RESUME.trimEnd()} `);
  await expect(save(page, 2)).toBeEnabled();
});

test("a late upload reaches the editor that was reopened, and an untitled marker never reaches a saved version", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/resumes/import", async (route) => { await held; await route.continue(); });
  await page.locator('input[type="file"]').setInputFiles({ name: "late.md", mimeType: "", buffer: Buffer.from("# Late Person\n\n## Skills\nGo and more things to say") });
  await page.getByRole("link", { name: "Companies" }).click();
  await page.getByRole("link", { name: "Résumé" }).click();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Maya Okafor");
  release();
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Late Person");
  await expect(page.getByText("Converted late.md on this computer.")).toBeVisible();
  await expect(save(page, 2)).toBeEnabled();
  await page.getByRole("button", { name: "Discard edits" }).click();

  await page.getByRole("button", { name: "Add job to Experience" }).click();
  await page.getByRole("textbox", { name: "Bullet under this job" }).fill("Orphan");
  await page.getByRole("button", { name: "As text" }).click();
  const text = page.getByLabel("Résumé text");
  await text.fill((await text.inputValue()).replace("\n- Orphan", ""));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(save(page, 2)).toBeDisabled();
  await text.fill((await text.inputValue()).replace("Senior Engineer", "Staff Engineer"));
  await save(page, 2).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const saved = await bodyOf(page, app.base, 2);
  expect(saved).toBe(RESUME.trimEnd().replace("Senior Engineer", "Staff Engineer"));
  expect(saved).not.toContain("\u200b");
});

test("a title typed in As text after an untitled job's marker is saved without the marker", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.getByRole("button", { name: "Add job to Experience" }).click();
  await page.getByRole("textbox", { name: "Bullet under this job" }).fill("Orphan");
  await page.getByRole("button", { name: "As text" }).click();
  const text = page.getByLabel("Résumé text");
  await text.fill((await text.inputValue()).replace("### \u200b", "### \u200bStaff Engineer, Acme | 2026"));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await save(page, 2).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const saved = await bodyOf(page, app.base, 2);
  expect(saved).toContain("### Staff Engineer, Acme | 2026\n- Orphan");
  expect(saved).not.toContain("\u200b");
});
