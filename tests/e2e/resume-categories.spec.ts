import { readFileSync } from "node:fs";
import { startApp } from "../support.ts";
import { pdf } from "../fixtures/assignments.ts";
import { readResumePdf } from "../../server/pdf.ts";
import { expect, test } from "./browser.ts";

const sample = `# Taylor
## Summary
Builds software.
## Experience
### Engineer, Oak | 2021–Present
- Delivered checkout.
## Education
BSc Computing, Alder University | 2012–2016
Honors thesis.
**Technical Skills:** Python, Go, SQL
Cloud: AWS, Azure
- Tools: Git, Docker
- Database (MSSQL, MySQL, Aurora, Oracle)
## Awards
- Team prize`;
for (const width of [390, 1280])
  for (const ext of ["md", "pdf"])
    test("flexible sections " + width + ext, async ({ page, t }) => {
      const app = await startApp(t);
      await page.setViewportSize({ width, height: 850 });
      await page.goto(app.base + "/#/resume");
      await page.locator("input[type=file]").setInputFiles({
        name: "test." + ext,
        mimeType: ext === "md" ? "text/markdown" : "application/pdf",
        buffer:
          ext === "md"
            ? Buffer.from(sample)
            : await pdf(sample.replace(/\*\*/g, "")),
      });
      const heading = (name: string) =>
        page.getByRole("heading", { name, exact: true }).first();
      const click = (name: string) =>
        page.getByRole("button", { name, exact: true }).click();
      for (const name of [
        "Basic Information",
        "Summary",
        "Experience",
        "Education",
        "Technical Skills",
        "Awards",
      ])
        await expect(heading(name)).toBeVisible();
      await expect(page.getByLabel("Section heading")).toHaveCount(0);
      await expect(page.getByText("Summary", { exact: true })).toHaveCount(1);
      await expect(page.getByLabel("Summary", { exact: true })).toHaveValue(
        "Builds software.",
      );
      await expect(page.getByLabel("School", { exact: true })).toHaveValue(
        "Alder University",
      );
      await expect(page.getByLabel("Degree", { exact: true })).toHaveValue(
        "BSc Computing",
      );
      await expect(page.getByLabel("Details", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Group", { exact: true })).toHaveCount(0);
      await page.getByLabel("School", { exact: true }).fill("Cedar University");
      const skills = page.locator(".resume-flat li textarea");
      await expect(skills).toHaveCount(4);
      await expect(page.locator(".resume-flat li").first()).toHaveCSS("list-style-type","disc");
      await expect(skills.first()).toHaveValue("Python, Go, SQL");
      await expect(skills.nth(1)).toHaveValue("Cloud: AWS, Azure");
      await expect(skills.nth(2)).toHaveValue("Tools: Git, Docker");
      await expect(skills.last()).toHaveValue(
        "Database (MSSQL, MySQL, Aurora, Oracle)",
      );
      await skills.nth(1).fill("Cloud: AWS, GCP");
      await click("Rename Awards");
      await page.getByLabel("Section name").fill("Honors");
      await click("Save name");
      await expect(page.getByRole("button",{name:"Move Honors up"})).toBeDisabled();
      await click("+ Add section");
      await page.getByLabel("Section name").fill("Training");
      await click("Create section");
      const training = page
        .locator("section.resume-section")
        .filter({ hasText: "Training" });
      await training.getByText("+ Add item").click();
      await page.keyboard.type("Workshop");
      await expect(training.locator("textarea")).toHaveValue(/Workshop/);
      const remove = training.getByText("Remove section", { exact: true });
      await remove.click();
      await remove.click();
      await expect(heading("Training")).toHaveCount(0);
      await click("Save as version 1");
      await expect(heading("General v1")).toBeVisible();
      await page.reload();
      await expect(skills.nth(1)).toHaveValue("Cloud: AWS, GCP");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        ),
      ).toBe(0);
      await click("Preview");
      const download = page.waitForEvent("download");
      await click("Download Markdown");
      const md = readFileSync(await (await download).path(), "utf8");
      const href = await page
        .getByRole("link", { name: "Download PDF" })
        .getAttribute("href");
      const doc = await readResumePdf(
        await (await page.request.get(app.base + href)).body(),
      );
      for (const body of [
        md,
        doc.original,
        await page.locator(".sheet").innerText(),
      ]) {
        for (const item of [
          "Delivered checkout.",
          "Team prize",
          "Cloud: AWS, GCP",
          "Git, Docker",
          "Cedar University",
          "BSc Computing",
          "Database (MSSQL, MySQL, Aurora, Oracle)",
        ])
          expect(body).toContain(item);
        expect(body.toLowerCase().indexOf("honors")).toBeGreaterThan(
          body.toLowerCase().indexOf("technical skills"),
        );
        expect(body).not.toMatch(/Workshop|2012|2016|Honors thesis/);
      }
      expect(md).toContain(
        "- Python, Go, SQL\n- Cloud: AWS, GCP\n- Tools: Git, Docker\n- Database (MSSQL, MySQL, Aurora, Oracle)",
      );
      const [resume] = await app.api("GET", "/api/resumes");
      const saved = await app.api(
        "GET",
        "/api/versions/" + resume.versions[0].id,
      );
      expect(saved.body).toMatch(/2012.*2016/);
      expect(saved.body).toContain("Honors thesis.");
    });
