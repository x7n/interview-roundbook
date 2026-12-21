import {orderedText} from "../../shared/resumeSchema.ts";
// Intent: the approved résumé editor exposes basic information as structured fields while preserving the saved text.
import { readFileSync } from "node:fs";
import { markdownToResume } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("edit the email without changing the rest of the imported résumé", async ({ page, t }) => {
  const app = await startApp(t);
  const original = markdownToResume(readFileSync(new URL("../fixtures/resume.md", import.meta.url), "utf8")).text;
  await generalResume(app, original);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByLabel("Headline")).toHaveValue("Senior Backend Engineer");
  await expect(page.getByLabel("Phone")).toHaveValue("+1 503 555 0142");
  await page.getByLabel("Email").fill("maya@alder.example");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toBe(orderedText(original.trimEnd()).text.trimEnd().replace("maya@example.com", "maya@alder.example"));
});
