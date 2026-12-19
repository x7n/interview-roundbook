import { readFileSync } from "node:fs";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

// Website branding should match the approved Mac artwork, not a redesigned approximation.
test("the browser favicon and sidebar display the approved Roundbook icon", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);

  const favicon = await page.locator('link[rel="icon"]').evaluate((link: HTMLLinkElement) => link.href);
  expect(new URL(favicon).origin).toBe(app.base);
  const response = await page.request.get(favicon);
  expect(response.ok()).toBe(true);
  expect(response.headers()["content-type"]).toBe("image/svg+xml");
  expect(await response.body()).toEqual(readFileSync(new URL("../../shared/assets/roundbook-icon.svg", import.meta.url)));

  const mark = page.getByRole("link", { name: "Roundbook", exact: true }).locator("img");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(mark).toBeVisible();
    expect(await mark.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      return image.currentSrc;
    })).toBe(favicon);
  }
});
