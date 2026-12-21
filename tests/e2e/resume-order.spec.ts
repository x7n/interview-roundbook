// Intent: the approved résumé editor moves jobs and sections while preserving their text.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";
import type { Resume } from "../../shared/types.ts";

test("move a job and a section, then save their text in the new order", async ({ page, t }) => {
  const app = await startApp(t);
  const original = RESUME.replace("\n\n## Skills", "\n\n### Engineer, Alder Labs | 2018–2022\n- Shipped imports.\n\n## Skills") + "\n## Education\nBSc Computer Science\n";
  await generalResume(app, original);
  await page.goto(`${app.base}/#/resume`);
  await page.getByRole("button", { name: "Move Senior Engineer, Northwind Checkout down" }).click();
  await expect(page.getByRole("button", { name: "Move Education up" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved.indexOf("Engineer, Alder Labs")).toBeLessThan(saved.indexOf("Senior Engineer, Northwind Checkout"));
  expect(saved.indexOf("## Education")).toBeLessThan(saved.indexOf("## Skills"));
  expect(saved).toContain("- Shipped imports.");
  expect(saved).toContain("BSc Computer Science");
});
