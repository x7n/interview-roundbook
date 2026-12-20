// Intent: the approved résumé page keeps upload, preview, PDF and More in the version toolbar.
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("the version toolbar holds the primary résumé actions", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const toolbar = page.locator(".resume-version-menu").locator("..");
  await expect(toolbar.getByText("Upload Markdown or PDF")).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Preview", exact: true })).toBeVisible();
  await expect(toolbar.getByRole("link", { name: "Download PDF" })).toBeVisible();
  await expect(toolbar.locator(".resume-more > summary")).toHaveText("More");
});
