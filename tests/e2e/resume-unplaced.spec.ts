// Intent: the approved upload flow lists text that fits no field and lets the person place it without losing it.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("an uploaded experience line can be placed in a job and survives saving", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const source = RESUME.replace("## Experience\n", "## Experience\nWorked across checkout and platform teams.\n");
  await page.locator('input[type="file"]').setInputFiles({ name: "maya.md", mimeType: "text/markdown", buffer: Buffer.from(source) });
  const unplaced = page.locator(".resume-unplaced").filter({ hasText: "Worked across checkout and platform teams." });
  await expect(unplaced.getByText("Unplaced text", { exact: true })).toBeVisible();
  await expect(unplaced.getByLabel("Text under Experience")).toHaveValue("Worked across checkout and platform teams.");
  await unplaced.getByLabel("Place in").selectOption({ label: "Entry: Senior Engineer, Northwind Checkout" });
  await unplaced.getByRole("button", { name: "Place text" }).click();
  await expect(unplaced).toHaveCount(0);
  await page.getByRole("button", { name: /^Senior Engineer, Northwind Checkout/ }).click();
  await expect(page.getByLabel("Achievements and responsibilities")).toHaveValue(/Worked across checkout and platform teams\./);
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const saved = await (await page.request.get(`${app.base}/api/versions/${resumes[0].versions[1].id}`)).json();
  expect(saved.body).toContain("Worked across checkout and platform teams.");
  expect(saved.body.indexOf("### Senior Engineer")).toBeLessThan(saved.body.indexOf("Worked across checkout and platform teams."));
  expect(saved.body).toContain("- Maintained checkout; built webhook retries and failure logs.");
});
test("an unrecognized entry moves together with its unchanged lines", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app, `${RESUME}\n\n## Certifications\n### Cloud Practitioner\n*  Cloud provider certificate\n`);
  await page.goto(`${app.base}/#/resume`);
  const entry = page.locator(".resume-unplaced").filter({ has: page.getByLabel("Job title and company") });
  await expect(entry.getByLabel("Job title and company")).toHaveValue("Cloud Practitioner");
  await entry.getByLabel("Place in").selectOption({ label: "Section: Experience" });
  await entry.getByRole("button", { name: "Place text" }).click();
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const saved = await (await page.request.get(`${app.base}/api/versions/${resumes[0].versions[1].id}`)).json();
  expect(saved.body).toContain("### Cloud Practitioner\n*  Cloud provider certificate");
  expect(saved.body.indexOf("### Cloud Practitioner")).toBeLessThan(saved.body.indexOf("## Skills"));
});
