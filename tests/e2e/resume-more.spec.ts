// Intent: the approved résumé editor suggests Certifications for a new section and keeps text editing and local suggestions in More.
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("add a named section and access text editing and suggestions from More", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.getByRole("button", { name: "Suggest edits with the local model" })).toBeHidden();
  await page.locator(".resume-more > summary").click();
  await expect(page.getByRole("button", { name: "Suggest edits with the local model" })).toBeVisible();
  await page.getByRole("button", { name: "As text" }).click();
  await expect(page.getByLabel("Résumé text")).toHaveValue(/## Experience/);
  await page.getByRole("button", { name: "Structured" }).click();
  await page.locator(".resume-more > summary").click();
  await page.getByRole("button", { name: "Add section" }).click();
  const section = page.getByPlaceholder("Certifications").last();
  await expect(section).toHaveValue("");
  await section.fill("Certifications");
  await page.getByRole("button",{name:"Create section"}).click();
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.getByRole("heading",{name:"Certifications",exact:true})).toBeVisible();
  const [resume]=await app.api("GET","/api/resumes");
  expect((await app.api("GET","/api/versions/"+resume.versions.at(-1).id)).body.trimEnd()).toMatch(/## Certifications$/);
});
