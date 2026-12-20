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
  await expect(page.getByLabel("Group", { exact: true }).first()).toHaveValue("Languages");
  await expect(page.getByLabel("Skills", { exact: true }).first()).toHaveValue("TypeScript, Go, SQL");
  await page.getByLabel("Skills", { exact: true }).first().fill("TypeScript, Go, Rust");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toBe(original.trimEnd().replace("Languages: TypeScript, Go, SQL", "Languages: TypeScript, Go, Rust"));
});
