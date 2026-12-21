import { test, expect } from "./browser.ts";
import { startApp, generalResume } from "../support.ts";
import { pdf } from "../fixtures/assignments.ts";
import { readFileSync } from "node:fs";
const source =
  "# Sam Lee\n## Skills\n- Languages: Go, SQL\n## Education\n### BS, Cedar University\n## Experience\n### Engineer, Oak | Seattle, WA | 2020–Present\n- Built tools.\n## Summary\nBuilds systems.\n## Awards\n- Medal";
const headings = [
  "Summary",
  "Experience",
  "Education",
  "Technical Skills",
  "Awards",
];
for (const width of [390, 1280])
  for (const path of ["md", "pdf", "paste", "copy"]) {
    test("canonical " + path + " " + width, async ({ page, t }) => {
      const app = await startApp(t);
      const old = path === "copy" ? await generalResume(app, source) : null;
      await page.setViewportSize({ width, height: 850 });
      await page.goto(app.base + "/#/resume");
      const click = (name: string) =>
        page.getByRole("button", { name, exact: true }).click();
      const sections = page.locator("h2.line-section");
      if (!old) {
        await expect(sections).toHaveText(headings.slice(0, 4));
        if (path === "paste") {
          await click("Paste résumé");
          await page
            .getByLabel("Plain text or Markdown")
            .fill(source.replace(/^#+ /gm, ""));
          await click("Review pasted résumé");
        } else
          await page
            .locator("input[type=file]")
            .setInputFiles({
              name: "test." + path,
              mimeType: path === "md" ? "text/markdown" : "application/pdf",
              buffer: path === "md" ? Buffer.from(source) : await pdf(source),
            });
      }
      await expect(sections).toHaveText(headings);
      await expect(page.getByLabel("Summary", { exact: true })).toHaveValue(
        "Builds systems.",
      );
      await expect(page.getByLabel("School", { exact: true })).toHaveValue(
        "Cedar University",
      );
      await expect(page.getByLabel("Role", { exact: true })).toHaveValue(
        "Engineer",
      );
      await expect(page.getByLabel("Skill 1", { exact: true })).toHaveValue(
        "Languages: Go, SQL",
      );
      if (old) {
        await click("Save as new version");
        await click("Save independent copy");
        await expect(
          page.getByRole("heading", { name: "General copy v1" }),
        ).toBeVisible();
        expect(
          (
            await (
              await page.request.get(app.base + "/api/versions/" + old)
            ).json()
          ).body,
        ).toBe(source);
      } else {
        await click("Save as version 1");
        await expect(
          page.getByRole("heading", { name: "General v1" }),
        ).toBeVisible();
      }
      await page.reload();
      await expect(sections).toHaveText(headings);
      await click("Preview");
      await expect(page.locator(".sheet h2")).toHaveText(headings);
      const pending = page.waitForEvent("download");
      await click("Download Markdown");
      const markdown = readFileSync(await (await pending).path(), "utf8");
      expect(markdown.match(/^## .+$/gm)).toEqual(
        headings.map((h) => "## " + h),
      );
      expect(markdown).toContain("- Built tools.");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBe(0);
    });
  }
