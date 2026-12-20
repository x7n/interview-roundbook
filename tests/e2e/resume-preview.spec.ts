// Intent: the résumé preview is hidden until requested and remains open while changing versions.
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("preview opens on request, follows a draft and closes on a new visit", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  await expect(page.locator(".sheet")).toHaveCount(0);
  const preview = page.getByRole("button", { name: "Preview", exact: true });
  await expect(preview).toHaveAttribute("aria-expanded", "false");
  await preview.click();
  await expect(page.locator(".sheet")).toBeVisible();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Maya Updated");
  await expect(page.locator(".sheet")).toContainText("Maya Updated");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  await expect(page.locator(".sheet")).toContainText("Maya Updated");
  await expect(page.getByRole("navigation", { name: "Saved résumés" })).toBeHidden();
  await page.locator(".resume-version-menu > summary").click();
  await page.getByRole("link", { name: /^v1/ }).click();
  await expect(page.getByLabel("Role", { exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Start from this one" })).toBeVisible();
  await expect(page.locator(".sheet")).toBeVisible();
  await expect(page.locator(".sheet")).not.toContainText("Maya Updated");
  await page.reload();
  await expect(page.locator(".sheet")).toHaveCount(0);
});
