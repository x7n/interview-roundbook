import { expect, test } from "./browser.ts";
import { startApp } from "../support.ts";

test("new companies use the same expandable page and keep runbook and interests on reload", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/companies`);
  await page.getByLabel("Add a company").fill("Northwind");
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  const culture = page.getByLabel("Culture and core values");
  await culture.fill("Ownership and clear writing");
  await page.getByLabel("Add a role").fill("Backend Engineer");
  await page.getByRole("button", { name: "Add a role" }).click();
  await expect(page.locator(".role-row > summary")).toHaveText("Backend Engineer");
  await page.locator(".fold > summary").first().click();
  await expect(culture).toBeHidden();
  await page.locator(".fold > summary").first().click();
  await expect(culture).toHaveValue("Ownership and clear writing");
  await page.reload();
  await expect(culture).toHaveValue("Ownership and clear writing");
  await expect(page.locator(".role-row > summary")).toHaveText("Backend Engineer");
  await page.goto(`${app.base}/#/companies`);
  await page.getByLabel("Add a company").fill("  northWIND  ");
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(culture).toHaveValue("Ownership and clear writing");
  expect(await app.api("GET", "/api/companies")).toHaveLength(1);
});
