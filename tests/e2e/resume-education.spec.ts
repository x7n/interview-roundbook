// Intent: the approved résumé editor exposes education as degree, school, dates and details without rewriting other text.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";
import type { Resume } from "../../shared/types.ts";

test("edit the school of an education entry and save the remaining text unchanged", async ({ page, t }) => {
  const app = await startApp(t);
  const original = `${RESUME}\n## Education\n### BSc Computer Science, Oregon State University | 2014–2018\nGraduated with honors.\n`;
  await generalResume(app, original);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByLabel("Degree")).toHaveValue("BSc Computer Science");
  await expect(page.getByLabel("School")).toHaveValue("Oregon State University");
  await expect(page.getByLabel("Details")).toHaveValue("Graduated with honors.");
  await page.getByLabel("School").fill("Portland State University");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toBe(original.trimEnd().replace("Oregon State University", "Portland State University"));
});
