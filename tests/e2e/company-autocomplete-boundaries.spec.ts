import type { CompanyDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

// Intent: INR-60 requires touch, narrow layout, local-only drafts, and no job-search enrollment.
test("touching a suggestion makes no request or write before save", async ({ page, t }) => {
  const app = await startApp(t);
  const beforeBoards = await app.api("GET", "/api/search/companies");
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await expect(input).toBeVisible();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${request.url()}`));
  await input.fill("goog");
  const option = page.getByRole("option", { name: "Google Suggested" });
  await expect(option).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await option.tap();
  await expect(input).toHaveValue("Google");
  expect(requests).toEqual([]);
  expect(await app.api("GET", "/api/companies")).toEqual([]);
  expect(await app.api("GET", "/api/search/companies")).toEqual(beforeBoards);
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Google", level: 1 })).toBeVisible();
  expect((await app.api<CompanyDetail[]>("GET", "/api/companies")).map((company) => company.name)).toEqual(["Google"]);
  expect(await app.api("GET", "/api/search/companies")).toEqual(beforeBoards);
});

// Intent: INR-60 requires stale create conflicts to reuse the saved ID in both Companies and Question bank.
test("a company added after the picker loads is reused without a duplicate", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await expect(input).toBeVisible();
  await input.fill("  Finch   Works ");
  const existing = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Finch Works", culture: "Write decisions down." });
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Finch Works", level: 1 })).toBeVisible();
  expect(page.url()).toContain(existing.id);

  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("How would you investigate a slow checkout service?");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  const picker = dialog.getByLabel("Find a company");
  await picker.fill("Alder Labs");
  await picker.press("Enter");
  const late = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs", culture: "Keep ownership clear." });
  await dialog.getByRole("button", { name: "Add question", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How would you investigate a slow checkout service?" })).toBeVisible();
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${late.id}`);
  expect(detail.culture).toBe("Keep ownership clear.");
  expect(detail.questions.some((question) => question.prompt === "How would you investigate a slow checkout service?")).toBe(true);
  expect((await app.api<CompanyDetail[]>("GET", "/api/companies")).map((company) => company.id).sort()).toEqual([existing.id, late.id].sort());
});

// Intent: INR-60 requires an explicit ID choice when older company names normalize to the same identity.
test("ambiguous legacy names remain separate and can be selected by ID", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Finch Works" });
  const second = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Alder Labs" });
  app.workspace.db.prepare("UPDATE companies SET name = ? WHERE id = ?").run(" Finch  Works ", second.id);
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await input.fill("finch works");
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page.locator(".notice-area")).toContainText("More than one saved company matches");
  await input.focus();
  await page.getByRole("option", { name: new RegExp(second.id) }).click();
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(second.id));
  await page.goto(`${app.base}/#/goal`);
  const picker = page.getByRole("group", { name: "Target companies" });
  const search = picker.getByLabel("Find a company");
  await search.fill("finch works");
  await picker.getByRole("option", { name: new RegExp(first.id) }).click();
  await search.fill("finch works");
  await picker.getByRole("option", { name: new RegExp(second.id) }).click();
  await page.getByRole("button", { name: "Backend Engineer", exact: true }).click();
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
  const { goal } = await app.api<{ goal: { targets: { companyId: string }[] } }>("GET", "/api/goal");
  expect(goal.targets.map((target) => target.companyId).sort()).toEqual([first.id, second.id].sort());
});

// Intent: INR-60 requires manual-selection keyboard behavior without implicit partial choices.
test("arrow keys, Escape, Tab and Enter preserve manual selection", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("POST", "/api/companies", { name: "Anthropic" });
  await page.goto(`${app.base}/#/goal`);
  const picker = page.getByRole("group", { name: "Target companies" });
  const input = picker.getByLabel("Find a company");
  await input.fill("ant");
  await expect(picker.getByRole("option", { name: "Anthropic Saved" })).toBeVisible();
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-expanded", "true");
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  await input.press("Escape");
  await expect(input).toHaveValue("ant");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.press("Tab");
  await expect(picker.getByRole("button", { name: /Remove Anthropic/ })).toHaveCount(0);
  await input.focus();
  await input.press("Enter");
  await expect(picker.getByRole("button", { name: "Remove ant" })).toBeVisible();
  await expect(picker.getByRole("button", { name: /Remove Anthropic/ })).toHaveCount(0);
  await input.fill("ant");
  await input.press("Enter");
  await expect(picker.getByRole("button", { name: "Remove ant" })).toBeVisible();
  await input.fill("Anthropic");
  await input.press("Enter");
  await input.fill("Anthropic");
  await input.press("Enter");
  await expect(picker.getByRole("button", { name: "Remove Anthropic" })).toBeVisible();
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a question" });
  await dialog.getByLabel("Question", { exact: true }).fill("How would you investigate a slow checkout service?");
  const company = dialog.getByLabel("Find a company");
  await company.fill("goog");
  await expect(dialog.getByRole("option", { name: "Google Suggested" })).toBeVisible();
  await company.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Question", { exact: true })).toHaveValue("How would you investigate a slow checkout service?");
  await expect(company).toHaveValue("goog");
  await company.press("Escape");
  await expect(dialog).toHaveCount(0);
});
