// Intent: a person imports a Markdown résumé, checks the converted text, is told about characters the PDF
// font cannot draw, and saves a version that keeps the original file.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const MAYA = readFileSync(new URL("../fixtures/resume.md", import.meta.url));
const asText = async (page: Page) => { await page.locator(".resume-more > summary").click(); await page.getByRole("button", { name: "As text" }).click(); };

test("a Markdown résumé is checked, saved as version 1 and keeps its original file", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await page.getByRole("link", { name: "Upload a résumé" }).click();

  const accepted = (await page.locator('input[type="file"]').getAttribute("accept"))!.split(",");
  expect(accepted).toEqual(expect.arrayContaining([".pdf", ".md", ".markdown"]));
  const withEmoji = Buffer.from(MAYA.toString("utf8").replace("rota calm.", "rota calm 🚀."));
  await page.locator('input[type="file"]').setInputFiles({ name: "maya.md", mimeType: "", buffer: withEmoji });
  await asText(page);
  const text = page.getByLabel("Résumé text");
  await expect(text).toHaveValue(/^# Maya Okafor\nSenior Backend Engineer\n/);
  await expect(text).toHaveValue(/- Languages: TypeScript, Go, SQL/);
  await expect(page.getByText("Converted maya.md on this computer.")).toBeVisible();
  await expect(page.getByText("An image was replaced by its alt text. No image was fetched.")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("The PDF font cannot draw 🚀");

  await text.fill((await text.inputValue()).replace("🚀", "✨"));
  await expect(page.getByRole("alert")).toContainText("The PDF font cannot draw ✨");
  await text.fill((await text.inputValue()).replace(" ✨", ""));
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Original file" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("maya.md");
  expect(readFileSync(await file.path()).equals(withEmoji)).toBe(true);
  const exported = await page.request.get(`${app.base}${(await page.getByRole("link", { name: "Download PDF" }).getAttribute("href"))!}`);
  expect(exported.status()).toBe(200);
});

test("an empty Markdown file is refused with a plain message", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await page.getByRole("link", { name: "Upload a résumé" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "empty.md", mimeType: "text/markdown", buffer: Buffer.alloc(0) });
  await expect(page.getByText("That file is empty. Choose a Markdown file that has your résumé in it.")).toBeVisible();
  await asText(page);
  await expect(page.getByLabel("Résumé text")).toHaveValue(/^# Your name\n/);
});

test("pasting and the blank outline still start a résumé", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await page.getByRole("link", { name: "Upload a résumé" }).click();
  await page.getByRole("button", { name: "Start from a blank outline" }).click();
  await asText(page);
  await expect(page.getByLabel("Résumé text")).toHaveValue(/^# Your name\n/);
  await page.getByLabel("Résumé text").fill("# Sam Lee\n\n## Skills\nGo");
  await expect(page.getByText("The original file is kept")).toHaveCount(0);
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Original file" })).toHaveCount(0);
});

test("an edited Markdown draft cannot be saved until it has been checked for characters the PDF font lacks", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await page.getByRole("link", { name: "Upload a résumé" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "sam.md", mimeType: "", buffer: Buffer.from("# Sam Lee\n\n## Skills\nGo") });
  const save = page.getByRole("button", { name: "Save as version 1" });
  await expect(save).toBeEnabled();

  let failing = true;
  await page.route("**/api/resumes/glyphs", (route) => (failing ? route.abort() : route.continue()));
  await asText(page);
  await page.getByLabel("Résumé text").fill("# Sam Lee\n\n## Skills\nGo and 🚀");
  await expect(page.getByRole("alert")).toContainText("could not be checked");
  await expect(save).toBeDisabled();

  failing = false;
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("alert")).toContainText("The PDF font cannot draw 🚀");
  await expect(save).toBeEnabled();
});
