import {orderedText} from "../../shared/resumeSchema.ts";
// Intent: the approved résumé editor presents summary and existing added sections in single text boxes without losing text.
import { readFileSync } from "node:fs";
import { markdownToResume } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("edit the summary while retaining an existing Projects section", async ({ page, t }) => {
  const app = await startApp(t);
  const original = `${markdownToResume(readFileSync(new URL("../fixtures/resume.md", import.meta.url), "utf8")).text.trimEnd()}\n\n## Projects\n- Retry queue`;
  const versionId = await generalResume(app, original);
  const loaded = page.waitForResponse((response) => response.url().endsWith(`/api/versions/${versionId}`) && response.ok());
  await page.goto(`${app.base}/#/resume`);
  await loaded;
  const summary = page.getByRole("textbox", { name: "Summary", exact: true });
  await expect(summary).toHaveValue(/eight years/);
  await summary.fill((await summary.inputValue()).replace("eight years", "nine years"));
  await expect(page.getByRole("textbox", { name: "Section text", exact: true })).toHaveValue("• Retry queue");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toBe(orderedText(original).text.trimEnd().replace("eight years", "nine years"));
});
