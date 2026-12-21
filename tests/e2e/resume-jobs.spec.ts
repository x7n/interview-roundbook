import {orderedText} from "../../shared/resumeSchema.ts";
// Intent: the approved résumé editor edits a job through separate fields and one achievements box.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";
import type { Resume } from "../../shared/types.ts";

test("edit a job and save its single achievements box without changing the previous version", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app, `${RESUME}\n## Education\n### BSc Computer Science, Oregon State University | 2014–2018\n`);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByLabel("Role", { exact: true })).toHaveValue("Senior Engineer");
  await expect(page.getByLabel("Company", { exact: true })).toHaveValue("Northwind Checkout");
  const box = page.getByLabel("Achievements and responsibilities");
  await expect(box).toHaveValue(/• Maintained checkout/);
  await box.fill("• Built webhook retries and failure logs.\n• Added validation checks to nightly data loads.");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const bodies = await Promise.all(resumes[0]!.versions.map(async (version) => (await (await page.request.get(`${app.base}/api/versions/${version.id}`)).json()).body));
  const original = `${RESUME}\n## Education\n### BSc Computer Science, Oregon State University | 2014–2018`;
  expect(bodies[0]).toBe(original);
  expect(bodies[1]).toBe(orderedText(original).text.trimEnd().replace("Maintained checkout; built", "Built"));
});

test("the achievements box starts bullets by keyboard and removes an empty bullet", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = page.getByLabel("Achievements and responsibilities");
  await box.fill("");
  await box.pressSequentially("Delivered");
  await expect(box).toHaveValue("• Delivered");
  await box.press("Enter");
  await box.pressSequentially("Led a team");
  await expect(box).toHaveValue("• Delivered\n• Led a team");
  await box.press("Enter");
  await box.press("Enter");
  await expect(box).toHaveValue("• Delivered\n• Led a team");
});
