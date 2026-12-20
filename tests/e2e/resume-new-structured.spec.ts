// Intent: the approved résumé editor starts a new résumé with structured fields and the approved blank sections.
import type { Resume } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("create a résumé from the structured blank outline", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.locator(".sheet")).toHaveCount(0);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Your name");
  await page.getByLabel("Name", { exact: true }).fill("Maya Okafor");
  await page.getByLabel("Role", { exact: true }).fill("Engineer");
  await page.getByLabel("Company", { exact: true }).fill("Alder Labs");
  const headings = page.getByRole("textbox", { name: "Section heading" });
  await expect(headings).toHaveCount(4);
  for (const [index, title] of ["Summary", "Experience", "Education", "Skills"].entries()) await expect(headings.nth(index)).toHaveValue(title);
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  const resumes: Resume[] = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const id = resumes[0]!.versions[0]!.id;
  const saved: string = (await (await page.request.get(`${app.base}/api/versions/${id}`)).json()).body;
  expect(saved).toContain("# Maya Okafor");
  expect(saved).toContain("### Engineer, Alder Labs | Start–End");
  expect(saved).not.toContain("## Projects");
});
