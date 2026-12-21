import { readFileSync } from "node:fs";
import { generalResume, startApp } from "../support.ts";
import { test, expect } from "./browser.ts";
const original = `# Alex
## Product Lead
### Summary
**Delivered** results.

### Experience
#### Lumen Ridge
**_Order Fulfillment Tools_**
**_Software Development Manager_**
__2023.4–Present (US)__
- **Built** new services.
**_Other Team_**
**_Software Development Manager_**
__2021.7–2023.4__
- Led a migration.
**_Earlier Team_**
**_Engineer_**
__2020.3–2021.7__
- Added tests.
### Skills
Go
### Education
**Unmatched words**`;

for (const width of [390, 1280])
  test("structured heading import and export " + width, async ({ page, t }) => {
    const app = await startApp(t);
    await page.setViewportSize({ width, height: 840 });
    await page.goto(app.base + "/#/resume");
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "nested.md", mimeType: "text/markdown", buffer: Buffer.from(original) });
    const field = (name: string) => page.getByLabel(name, { exact: true }).first();
    const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
    async function check() {
      await expect(page.locator(".resume-employer")).toHaveCount(1);
      await expect(page.locator(".assignment")).toHaveCount(3);
      await expect(field("Company")).toHaveValue("Lumen Ridge");
      await expect(field("Team")).toHaveValue("Order Fulfillment Tools");
      await expect(field("Role")).toHaveValue("Software Development Manager");
      await expect(field("Location (optional)")).toHaveValue("US");
      await expect(field("Start")).toHaveValue("2023.4");
      await expect(field("End")).toBeDisabled();
      expect(
        await page
          .locator("input,textarea")
          .evaluateAll((fields) => fields.map((f) => (f as HTMLInputElement).value).join(" ")),
      ).not.toMatch(/\*\*|__/);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    }
    await check();
    await page.getByRole("textbox", { name: "Achievements and responsibilities" }).first().fill("• Built better services.");
    await click("Save as version 1");
    await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
    await page.reload();
    await check();
    await click("Preview");
    await expect(page.locator(".sheet strong").filter({ hasText: "Built" })).toBeVisible();
    await expect(page.locator(".sheet")).not.toContainText("**");
    await click("Show original");
    await expect(page.locator(".resume-source")).toHaveText(original);
    const pending = page.waitForEvent("download");
    await click("Download Markdown");
    const text = readFileSync(await (await pending).path(), "utf8");
    expect(text).toContain("**Built** better services.");
    expect(text).toContain("Team: Order Fulfillment Tools | US | 2023.4–Present");
    const href = await page.getByRole("link", { name: "Download PDF" }).getAttribute("href");
    expect((await page.request.get(app.base + href)).ok()).toBeTruthy();
  });
test("repair an earlier version only by explicit draft action", async ({ page, t }) => {
  const app = await startApp(t);
  const old = "# Alex\n## Experience\n**Acorn**\n**Payments**\n### Lead, Acorn | 2023.4–Present (US)\n- Kept edits.";
  const id = await generalResume(app, old);
  await page.goto(app.base + "/#/resume");
  await page.getByText("Review suggested assignment corrections").click();
  await page.getByText("Apply to draft").click();
  await expect(page.getByLabel("Team", { exact: true })).toHaveValue("Payments");
  await page.getByText("Save as version 2").click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  expect((await app.api("GET", "/api/versions/" + id)).body).toBe(old);
  await expect(page.getByLabel("Achievements and responsibilities")).toHaveValue(/Kept edits/);
});
