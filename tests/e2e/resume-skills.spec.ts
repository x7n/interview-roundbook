import {orderedText} from "../../shared/resumeSchema.ts";
// Intent: the approved résumé editor exposes each skill group and its skills without altering other saved text.
import { readFileSync } from "node:fs";
import { markdownToResume } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("edit a skill group and preserve the rest of the imported résumé", async ({ page, t }) => {
  const app = await startApp(t);
  const original = markdownToResume(readFileSync(new URL("../fixtures/resume.md", import.meta.url), "utf8")).text;
  await generalResume(app, original);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByLabel("Group", { exact: true }).first()).toHaveCount(0);
  await expect(page.getByLabel("Skill 1", { exact: true }).first()).toHaveValue("Languages: TypeScript, Go, SQL");
  await page.getByLabel("Skill 1", { exact: true }).first().fill("Languages: TypeScript, Go, Rust");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toBe(orderedText(original.trimEnd()).text.trimEnd().replace("Languages: TypeScript, Go, SQL", "Languages: TypeScript, Go, Rust"));
});
