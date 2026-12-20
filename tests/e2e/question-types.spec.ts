// Intent: INR-119 browses one question type at a time and keeps edits and result context while navigating.
import type { QuestionDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 800 }]) {
  test(`type browsing and answer navigation at ${viewport.width}px`, async ({ page, t }) => {
    const app = await startApp(t);
    const first = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Explain a retry incident", stages: ["behavioral"], type: "behavioral" });
    await app.api("POST", "/api/questions", { prompt: "Describe retry feedback", stages: ["behavioral"], type: "behavioral" });
    await app.api("POST", "/api/questions", { prompt: "Implement retry backoff", stages: ["coding"], type: "coding" });
    await page.setViewportSize(viewport);
    await page.goto(`${app.base}/#/questions`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width > 800) {
      await expect(page.getByRole("group", { name: "Question types" })).toBeVisible();
      await expect(page.getByRole("button", { name: /All questions/ })).toHaveCount(0);
    } else {
      await expect(page.getByLabel("Question type", { exact: true })).toHaveValue("behavioral");
      await expect(page.getByLabel("Question type", { exact: true }).locator('option[value="all"]')).toHaveCount(0);
    }
    await expect(page.getByRole("link", { name: /Implement retry backoff/ })).toHaveCount(0);
    await page.getByLabel("Search", { exact: true }).fill("retry");
    await expect(page.getByRole("link", { name: /Implement retry backoff/ })).toContainText("Coding");
    await page.getByRole("button", { name: "Search Behavioral" }).click();
    await expect(page.getByRole("link", { name: /Implement retry backoff/ })).toHaveCount(0);
    const row = page.getByRole("link", { name: /Explain a retry incident/ });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Explain a retry incident" })).toBeFocused();
    await expect(page.locator(".bank-list")).toHaveCount(0);
    await page.getByLabel("Your answer").fill("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(page.getByLabel("Your answer")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Back to questions" }).click();
    await expect(row).toBeFocused();
    await expect(page.getByLabel("Search", { exact: true })).toHaveValue("retry");
    await expect(page.getByText("Searching Behavioral.")).toBeVisible();
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(first.id)}`);
    await page.reload();
    await expect(page.getByLabel("Your answer")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Edit type" }).click();
    await page.getByLabel("Question type", { exact: true }).selectOption("coding");
    await page.getByRole("button", { name: "Save type" }).click();
    await expect(page.getByLabel("Solution notes")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await page.reload();
    await expect(page.getByLabel("Solution notes")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    expect((await app.api<QuestionDetail>("GET", `/api/questions/${encodeURIComponent(first.id)}`)).stages).toEqual(["behavioral"]);
  });
}

test("company, role, stage and origin filters stay together when returning to search results", async ({ page, t }) => {
  const app = await startApp(t);
  const company = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Explain retry ownership", stages: ["behavioral"], roles: ["Backend Engineer"], type: "behavioral" });
  await app.api("POST", "/api/questions", { prompt: "Explain retry failures", stages: ["behavioral"], roles: ["Backend Engineer"], type: "behavioral" });
  await app.api("PUT", `/api/companies/${company.id}/questions/${encodeURIComponent(question.id)}`);
  await page.goto(`${app.base}/#/questions`);
  await page.getByLabel("Search", { exact: true }).fill("retry");
  await page.getByLabel("Company", { exact: true }).selectOption({ label: "Alder Labs" });
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Backend Engineer" });
  await page.getByLabel("Interview stage").selectOption("behavioral");
  await page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" }).click();
  const row = page.getByRole("link", { name: /Explain retry ownership/ });
  await expect(page.locator(".bank-list li")).toHaveCount(1);
  await row.click();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(row).toBeFocused();
  await expect(page.getByLabel("Company", { exact: true })).toHaveValue("Alder Labs");
  await expect(page.getByLabel("Role", { exact: true })).toHaveValue("Backend Engineer");
  await expect(page.getByLabel("Interview stage")).toHaveValue("behavioral");
  await expect(page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("retry");
});
