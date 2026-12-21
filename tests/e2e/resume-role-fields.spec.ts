import { readFileSync } from "node:fs";
import { source } from "../fixtures/assignments.ts";
import { readResumePdf } from "../../server/pdf.ts";
import { startApp } from "../support.ts";
import { test, expect } from "./browser.ts";
for (const width of [390, 1280])
  test(
    "all same-title assignments stay editable and independent " + width,
    async ({ page, t }) => {
      const app = await startApp(t);
      await page.setViewportSize({ width, height: 860 });
      await page.goto(app.base + "/#/resume");
      await page
        .locator("input[type=file]")
        .setInputFiles({
          name: "roles.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(source),
        });
      const groups = page.locator(".resume-employer");
      const rows = page.locator(".assignment");
      const field = (i: number, name: string) =>
        rows.nth(i).getByRole("textbox", { name, exact: true });
      const company = (i: number) =>
        groups.nth(i).getByLabel("Company", { exact: true });
      const present = (i: number) =>
        rows.nth(i).getByRole("checkbox", { name: /Present/ });
      const achievements = "Achievements and responsibilities";
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await expect(groups).toHaveCount(2);
      await expect(page.getByLabel("Company", { exact: true })).toHaveCount(2);
      await expect(rows).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        for (const label of [
          "Role",
          "Team",
          "Location (optional)",
          "Start",
          "End",
          achievements,
        ])
          await expect(field(i, label)).toBeVisible();
        await expect(present(i)).toBeVisible();
        await expect(
          rows.nth(i).getByLabel("Company", { exact: true }),
        ).toHaveCount(0);
        expect(
          await rows
            .nth(i)
            .evaluate((el) =>
              Array.from(el.querySelectorAll("input")).every(
                (input) =>
                  input.getBoundingClientRect().bottom <=
                  el.querySelector("textarea")!.getBoundingClientRect().top,
              ),
            ),
        ).toBeTruthy();
      }
      await expect(field(0, "Role")).toHaveValue(
        "Senior Software Development Engineer",
      );
      await expect(field(1, "Role")).toHaveValue(
        "Senior Software Development Engineer",
      );
      await company(1).fill("");
      await company(1).pressSequentially("Amazon Cloud");
      await company(1).blur();
      await expect(company(0)).toHaveValue("Amazon");
      await company(0).fill("Acorn");
      await company(0).blur();
      await expect(groups.first().locator(".assignment")).toHaveCount(4);
      await field(1, "Role").fill("Platform Engineer");
      await field(1, "Team").fill("Trust Team");
      await field(1, "Location (optional)").fill("London, UK");
      await field(1, "Start").fill("2019");
      await present(1).check();
      await expect(field(1, "End")).toBeDisabled();
      await present(1).uncheck();
      await field(1, "End").fill("2022");
      await field(1, achievements).fill("• Shipped identity safeguards.");
      const check = async () => {
        await expect(company(0)).toHaveValue("Acorn");
        await expect(company(1)).toHaveValue("Amazon Cloud");
        await expect(present(0)).toBeChecked();
        await expect(field(0, "Start")).toHaveValue("Jan 2023");
        await expect(field(0, "Team")).toHaveValue("Payments Team");
        await expect(field(0, achievements)).toHaveValue(
          /Built settlement APIs/,
        );
        await expect(field(1, "Role")).toHaveValue("Platform Engineer");
        await expect(field(1, "Team")).toHaveValue("Trust Team");
        await expect(field(1, "Location (optional)")).toHaveValue("London, UK");
        await expect(field(1, "Start")).toHaveValue("2019");
        await expect(field(1, "End")).toHaveValue("2022");
        await expect(field(1, achievements)).toHaveValue(
          "• Shipped identity safeguards.",
        );
        await expect(field(2, "Team")).toHaveValue("Search Team");
        await expect(field(4, "Team")).toHaveValue("Compute Team");
        await expect(field(4, achievements)).toHaveValue(/Deployed clusters/);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth - innerWidth,
          ),
        ).toBe(0);
      };
      await check();
      await button("Save as version 1").click();
      await expect(
        page.getByRole("heading", { name: "General v1" }),
      ).toBeVisible();
      await page.reload();
      await check();
      await button("Preview").click();
      const pending = page.waitForEvent("download");
      await button("Download Markdown").click();
      const md = readFileSync(await (await pending).path(), "utf8");
      const href = await page
        .getByRole("link", { name: "Download PDF" })
        .getAttribute("href");
      const pdf = await readResumePdf(
        await (await page.request.get(app.base + href)).body(),
      );
      for (const text of [
        md,
        pdf.original,
        await page.locator(".sheet").innerText(),
      ]) {
        for (const part of [
          "Payments Team",
          "Acorn",
          "Platform Engineer",
          "Trust Team",
          "London, UK",
          "2019–2022",
          "Shipped identity safeguards.",
          "Amazon Cloud",
          "Compute Team",
        ])
          expect(text).toContain(part);
        expect(text).not.toContain("Identity Team");
      }
      await groups.first().getByText("+ Add role or team").click();
      for (const key of ["Role", "Team", "Location (optional)", "Start", "End"])
        await expect(field(4, key)).toHaveValue("");
      await expect(present(4)).not.toBeChecked();
      await expect(field(5, "Team")).toHaveValue("Compute Team");
    },
  );

test("correct grouping moves only the checked assignment", async ({
  page,
  t,
}) => {
  const app = await startApp(t);
  await page.goto(app.base + "/#/resume");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "roles.md",
      mimeType: "text/markdown",
      buffer: Buffer.from(source),
    });
  const groups = page.locator(".resume-employer");
  await groups.last().getByText("Correct grouping").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: /Identity Team/ }).check();
  await dialog.getByText("Apply to selected").click();
  await expect(groups.first().locator(".assignment")).toHaveCount(3);
  await expect(groups.last().locator(".assignment")).toHaveCount(2);
  await expect(
    groups.last().getByLabel("Team", { exact: true }).first(),
  ).toHaveValue("Identity Team");
  await expect(
    groups.last().getByLabel("Achievements and responsibilities").first(),
  ).toHaveValue("• Moved authentication.");
  await expect(
    groups.first().getByLabel("Team", { exact: true }).first(),
  ).toHaveValue("Payments Team");
  await page.getByText("Save as version 1", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
  await page.reload();
  await expect(groups.last().locator(".assignment")).toHaveCount(2);
  await expect(
    groups.last().getByLabel("Company", { exact: true }),
  ).toHaveValue("Amazon Web Services");
});
