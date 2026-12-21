// Intent: use a local workspace and real files to exercise import, review, grouping, and independent copies.
import { source, pdf } from "../fixtures/assignments.ts";
import { startApp } from "../support.ts";
import { test, expect } from "./browser.ts";

for (const width of [390, 1280])
  for (const ext of ["pdf", "md"])
    test(`review and fork a nested ${ext} résumé at ${width}px`, async ({ page, t }) => {
      const app = await startApp(t);
      await page.setViewportSize({ width, height: 850 });
      await page.goto(app.base + "/#/resume");
      await page
        .locator("input[type=file]")
        .setInputFiles({
          name: "example." + ext,
          mimeType: ext === "md" ? "text/markdown" : "application/pdf",
          buffer: ext === "md" ? Buffer.from(source) : await pdf(source),
        });
      const groups = page.locator(".resume-employer");
      const first = groups.first();
      await expect(groups).toHaveCount(2);
      await expect(first.getByRole("heading", { name: "Amazon", exact: true })).toBeVisible();
      await expect(first.locator(".assignment")).toHaveCount(4);
      await expect(page.getByLabel("Email", { exact: true })).toHaveValue("sam@example.org");
      const rows=first.locator(".assignment");
      await expect(rows.first().getByLabel("Team", { exact: true })).toHaveValue("Payments Team");
      await expect(page.locator(".resume-source")).toHaveCount(0);
      await page.getByLabel("Jump to section").selectOption("1");
      await expect(first.getByLabel("Company",{exact:true})).toHaveCount(1);
      await expect(rows.nth(1).getByLabel("Team", { exact: true })).toHaveValue("Identity Team");
      await expect(rows.nth(1).getByLabel("Start", { exact: true })).toHaveValue("2021");
      await page.getByLabel("Target role (optional)").fill("Engineering");
      await page.getByRole("button", { name: "Save as version 1" }).click();
      await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
      await page.getByRole("button", { name: "Show original" }).click();
      await expect(page.locator(".resume-source")).toContainText("Authentication".toLowerCase());
      await page.getByRole("button", { name: "Hide original" }).click();
      await first.getByRole("button", { name: "Correct grouping" }).click();
      await page.getByLabel("Employer", { exact: true }).fill("Northwind");
      await page.getByRole("button", { name: "Apply to selected" }).click();
      await expect(first.getByRole("heading", { name: "Northwind" })).toBeVisible();
      await expect(groups.last().getByLabel("Company",{exact:true})).toHaveValue("Amazon Web Services");
      await page.getByRole("button", { name: "Save as new version" }).click();
      await page.getByLabel("Version name").fill("Platform");
      await page.getByRole("button", { name: "Save independent copy" }).click();
      await expect(page.getByRole("heading", { name: "Platform v1" })).toBeVisible();
      await page.goto(app.base + "/#/resume");
      await page.reload();
      await expect(page.getByRole("heading", { name: "Platform v1" })).toBeVisible();
      await expect(first.locator(".assignment")).toHaveCount(4);
      await expect(first.getByLabel("Company",{exact:true})).toHaveValue("Northwind");
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      await expect(page.locator(".sheet")).toContainText("Moved authentication.");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.locator(".resume-version-menu summary").click();
      await page.locator(".resume-version-list a").first().click();
      await expect(first.getByRole("heading", { name: "Amazon", exact: true })).toBeVisible();
    });

test("split leading bullets, keep distinct role copies and preserve the source", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base + "/#/resume");
  await page.locator("input[type=file]").setInputFiles({ name: "split.md", mimeType: "text/markdown", buffer: Buffer.from(source) });
  await page.getByRole("button", { name: "Save as version 1" }).click();
  const first = page.locator(".resume-employer").first();
  await first.getByRole("button", { name: "Split assignment" }).first().click();
  await page.getByRole("button", { name: "Cut retries by 35%." }).click();
  await expect(first.locator(".assignment")).toHaveCount(5);
  const split=first.locator(".assignment").nth(1);
  await split.getByLabel("Role", { exact: true }).fill("Engineer");
  await split.getByLabel("Team", { exact: true }).fill("Recovery");
  await expect(split.getByLabel("Achievements and responsibilities")).toHaveValue("• Cut retries by 35%.");
  await split.getByLabel("Start", { exact: true }).fill("2024");
  await split.getByLabel(/Present · I work/).check();
  for (const [name, role] of [
    ["Blue", "Platform"],
    ["Green", "Platform"],
    ["Orange", "Data"],
  ] as const) {
    await page.getByRole("button", { name: "Save as new version" }).click();
    await page.getByLabel("Version name").fill(name);
    await page.getByLabel("Target role (optional)").fill(role);
    await page.getByRole("button", { name: "Save independent copy" }).click();
    await expect(page.getByRole("heading", { name: name + " v1" })).toBeVisible();
  }
  const list = await app.api("GET", "/api/resumes");
  expect(list.map((r: { role?: string }) => r.role)).toEqual([undefined, "Platform", "Platform", "Data"]);
  const bodies = await Promise.all(list.map((r: { versions: { id: string }[] }) => app.api("GET", "/api/versions/" + r.versions[0]!.id)));
  expect(bodies[0].body).not.toContain("Recovery");
  expect(bodies[1].body).toContain("Team: Recovery | 2024–Present");
  expect(bodies[2].body).toEqual(bodies[1].body);
});

for (const width of [390, 1280]) test(`delete only selected version, cancel and clear last selection at ${width}px`, async ({ page, t }) => {
  const app = await startApp(t);
  await page.setViewportSize({ width, height: 850 });
  const create = async (name: string) => (await app.api("POST", "/api/resumes", {
    name, role: "Backend", body: "# Sample\n\nsam@example.org\n\n## Skills\nGo"
  })).versionId;
  const first = await create("Original");
  const copy = await create("Copy");
  await page.goto(app.base + "/#/resume/" + copy);
  const email = page.getByLabel("Email", { exact: true });
  await email.fill("draft@example.org");
  const remove = page.getByRole("button", { name: "Delete résumé" });
  const dialog = page.getByRole("dialog");
  await remove.click();
  await expect(dialog).toContainText("Copy v1");
  await expect(dialog).toContainText("Backend");
  await expect(dialog).toContainText("unsaved changes");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(email).toHaveValue("draft@example.org");
  await remove.click();
  await dialog.getByRole("button", { name: "Delete version" }).click();
  await expect(page.getByRole("heading", { name: "Original v1" })).toBeVisible();
  await page.reload();
  await expect(email).toHaveValue("sam@example.org");
  expect(await page.evaluate(() => localStorage.getItem("resume-last-version"))).toBe(first);
  expect((await app.api("GET", "/api/resumes")).length).toBe(1);
  await remove.click();
  await dialog.getByRole("button", { name: "Delete version" }).click();
  await expect(page.getByText("Import a PDF or Markdown file")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Import a PDF or Markdown file")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("resume-last-version"))).toBeNull();
  expect(await app.api("GET", "/api/resumes")).toEqual([]);
});
