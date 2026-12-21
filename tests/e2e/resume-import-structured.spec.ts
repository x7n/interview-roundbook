// Intent: the approved résumé editor orders uploaded sections, reports the move and retains education dates outside the simplified editor.
import { readFileSync } from "node:fs";
import type { Resume } from "../../shared/types.ts";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("upload the sample, review its reordered and education, and save it", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "maya.md", mimeType: "text/markdown", buffer: readFileSync(new URL("../fixtures/resume.md", import.meta.url)) });
  await expect(page.getByText("Moved Education to the standard section order.")).toBeVisible();
  const headings = page.locator("h2.line-section");
  await expect(headings).toHaveCount(4);
  for (const [index, title] of ["Summary", "Experience", "Education", "Technical Skills"].entries()) await expect(headings.nth(index)).toHaveText(title);
  await expect(page.getByText("Unplaced education text")).toHaveCount(0);
  await expect(page.getByLabel("Degree")).toHaveValue("BSc Computer Science");
  await expect(page.getByLabel("School")).toHaveValue("Oregon State University");
  await expect(page.getByLabel("Details")).toHaveCount(0);
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[1]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toContain("**BSc Computer Science**, Oregon State University\n2014–2018");
  expect(saved.indexOf("## Education")).toBeLessThan(saved.indexOf("## Skills"));
  expect(saved).toContain("Languages: TypeScript, Go, SQL");
});
