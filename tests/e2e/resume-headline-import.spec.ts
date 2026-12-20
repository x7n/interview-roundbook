// Intent: the reported headline-first Markdown layout stays structured after import and reopening.
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const source = `# Jordan Reed
## Engineering Lead
> jordan@example.com
> +1 555 0100

### Summary
Builds reliable systems.

### Experience
#### Harbor Labs
**_Platform initiative_**
**_Engineering Lead_**
__2022.1 - Present__
Led delivery.

### Technical Skills
- Languages: Go, TypeScript

### Community
Organized workshops.`;

test("headline-first upload preserves structured and unmatched content after reopening", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/resume`);
  await page.locator('input[type="file"]').setInputFiles({ name: "example.md", mimeType: "text/markdown", buffer: Buffer.from(source) });
  const check = async () => {
    await expect(page.getByLabel("Headline")).toHaveValue("Engineering Lead");
    await expect(page.getByLabel("Email")).toHaveValue("jordan@example.com");
    await expect(page.getByLabel("Phone")).toHaveValue("+1 555 0100");
    await expect(page.getByRole("textbox", { name: "Summary", exact: true })).toHaveValue("Builds reliable systems.");
    await expect(page.locator(".resume-job-summary")).toHaveCount(1);
    await expect(page.locator(".resume-job-summary")).toContainText("Engineering Lead, Harbor Labs");
    await expect(page.locator(".resume-skill")).toHaveCount(1);
    await expect(page.getByText("Unplaced text", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Section text", exact: true })).toHaveValue("Organized workshops.");
  };
  await check();
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  await check();
});
