// Intent: one opening goes through the seven steps: a general résumé, a search
// of public job pages, interest, match, a tailored version, the submission and
// practice by round. The board shows which step is next.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { RESUME, saveManual, startApp, useBoards } from "../support.ts";
import { expect, row, test } from "./browser.ts";

const step = (page: Page, name: string) => page.getByRole("link", { name: new RegExp(`^\\d · ${name}`) });

test("one opening goes from a general résumé to a practiced round", async ({ page, t }) => {
  const app = await startApp(t);
  await useBoards(app, "https://job-boards.greenhouse.io/alderlabs", "https://jobs.ashbyhq.com/reedhealth");
  await page.goto(app.base);

  await page.getByRole("link", { name: "Upload a résumé" }).click();
  await page.getByText("More", { exact: true }).click();
  await page.getByRole("button", { name: "As text" }).click();
  await page.getByLabel("Résumé text").fill(RESUME);
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();

  await page.getByRole("link", { name: "Applications" }).click();
  await page.getByRole("button", { name: "Find openings" }).click();
  await page.getByLabel("Role", { exact: true }).first().fill("Engineer");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();
  const opening = page.locator("li").filter({ has: page.getByText("Senior Backend Engineer", { exact: true }) });
  await expect(opening.getByText("Mark Interested creates a company record for Alder Labs.")).toBeVisible();
  await opening.getByRole("button", { name: "Mark Interested", exact: true }).click();

  const now = row(page, "Alder Labs").locator(".now");
  await expect(now).toHaveText("Match: Now");
  await page.getByRole("button", { name: "Score the match" }).click();
  await page.getByRole("button", { name: "Draft from the posting" }).click();
  await expect(page.getByLabel("Criterion 3", { exact: true })).toHaveValue("A record of mentoring other engineers");
  await page.getByRole("button", { name: "Save criteria" }).click();
  await page.getByLabel(/^Points for Experience building reliable delivery/).fill("4");
  await page.locator(".sheet").getByText("Maintained checkout; built webhook retries and failure logs.").selectText();
  await page.getByRole("button", { name: "Quote selection" }).first().click();
  await page.getByRole("button", { name: "Save score" }).click();
  await expect(page.locator(".score-large")).toHaveText("4 of 10 points");

  await page.getByRole("button", { name: "Tailor the résumé" }).click();
  await page.getByLabel("Résumé text").fill(RESUME.replace("Maintained checkout; built", "Built"));
  await page.getByLabel("What changed").fill("Lead with delivery");
  await page.getByRole("button", { name: "Save tailored version" }).click();
  await expect(page.getByText("General v1 is unchanged.")).toBeVisible();

  await page.getByRole("button", { name: "Record submission" }).click();
  const exported = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const sent = readFileSync(await (await exported).path());
  await page.getByLabel("Date sent").fill("2026-12-09");
  await page.getByRole("button", { name: "Record submission" }).click();
  await expect(page.getByText("Dec 9, 2026")).toBeVisible();

  await step(page, "Tailor").click();
  await page.getByLabel("Résumé text").fill(RESUME.replace("Maintained checkout; built", "Rewrote"));
  await page.getByRole("button", { name: "Save tailored version" }).click();
  await step(page, "Submit").click();
  const frozen = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download", exact: true }).click();
  expect(readFileSync(await (await frozen).path()).equals(sent)).toBe(true);

  await page.getByRole("button", { name: "Practice by round" }).click();
  await expect(page.getByText("Suggested · not employer-confirmed")).toBeVisible();
  await page.getByRole("button", { name: "Mark practiced" }).click();
  await expect(page.getByRole("button", { name: "✓ Practiced" })).toBeVisible();

  await page.goto(`${app.base}/#/board`);
  await expect(now).toHaveText("Practice: Now");
  await expect(page.getByLabel("Application status")).toHaveValue("Applied");
  await expect(page.getByText("1 of 9 questions practiced.")).toBeVisible();
});

test("the board filters by company and role and lists every interview process", async ({ page, t }) => {
  const app = await startApp(t);
  const add = async (company: string, title: string) => {
    const { id } = await saveManual(app, { company, title, location: "Remote", description: "", url: "" });
    await app.api("POST", "/api/postings/triage", { ids: [id], triage: "interested" });
  };
  await add("Alder Labs", "Backend Engineer");
  await add("Finch Works", "Backend Engineer");
  await add("Finch Works", "Product Designer");
  await page.goto(`${app.base}/#/board`);
  await expect(page.locator(".board-row")).toHaveCount(3);
  await page.getByRole("button", { name: "Rounds", exact: true }).click();
  await page.getByLabel("Role", { exact: true }).selectOption("Backend Engineer");
  await expect(page.locator(".board-row")).toHaveCount(2);
  await page.getByLabel("Company", { exact: true }).selectOption("Finch Works");
  await expect(page.locator(".board-row")).toHaveCount(1);
  await expect(row(page, "Finch Works").locator(".chip")).toHaveText(["Screen0/3", "System design0/3", "Collaboration0/3"]);
  await row(page, "Finch Works").getByRole("link", { name: /^System design/ }).click();
  await expect(page.locator('.rounds a[aria-current="step"]')).toContainText("2. System design");
});
