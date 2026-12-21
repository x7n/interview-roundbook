// Intent: the approved résumé editor accepts a PDF as a draft, keeps its original and exposes imported job fields.
import { readFileSync } from "node:fs";
import { markdownToResume } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("upload a generated résumé PDF and save it as a new draft version", async ({ page, t }) => {
  const app = await startApp(t);
  const sample = markdownToResume(readFileSync(new URL("../fixtures/resume.md", import.meta.url), "utf8")).text;
  const originalId = await generalResume(app, sample);
  const pdf = await (await page.request.get(`${app.base}/api/versions/${originalId}/pdf`)).body();
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "maya.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByText(/^Read \d+ pages? of maya\.pdf on this computer\./)).toBeVisible();
  await expect(page.getByLabel("Headline")).toHaveValue("Senior Backend Engineer");
  await expect(page.getByLabel("Email")).toHaveValue("maya@example.com");
  await expect(page.locator(".resume-employer").first().getByLabel("Role", { exact: true })).toHaveValue("Senior Engineer");
  await expect(page.locator(".resume-employer").first().getByLabel("Company", { exact: true })).toHaveValue("Northwind Checkout");
  await page.getByLabel("Email").fill("maya@alder.example");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.getByLabel("Headline")).toHaveValue("Senior Backend Engineer");
  await expect(page.getByLabel("Email")).toHaveValue("maya@alder.example");
  await expect(page.getByRole("link", { name: "Original file" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const body: string = (await (await page.request.get(`${app.base}/api/versions/${resumes[0]!.versions[1]!.id}`)).json()).body;
  expect(body).toContain("Senior Engineer, Northwind Checkout");
  expect(body).toContain("Engineer, Alder Labs");
});
