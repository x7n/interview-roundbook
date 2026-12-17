// Intent: INR-39's approved research workflow stays offline until an explicit search and imports only chosen rows.
import { expect, test } from "./browser.ts";
import { recordedWeb, startApp } from "../support.ts";
import type { CompanyDetail } from "../../shared/types.ts";

test("a company can be added with research, a query preview and selected-only local import", async ({ page, t }) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await page.goto(`${app.base}/#/companies`);
  await page.getByLabel("Add a company").fill("Microsoft");
  await page.getByRole("button", { name: "Add and research" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Research Microsoft" })).toBeVisible();
  await expect(dialog.getByLabel("Behavioral", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("System Design", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("Coding", { exact: true })).not.toBeChecked();
  await dialog.getByLabel("Role or level (optional)").fill("Backend Engineer");
  await dialog.getByRole("button", { name: "Find source links" }).click();
  await dialog.getByRole("button", { name: "Preview Hello Interview" }).click();
  await expect(dialog.getByText("Exact query:", { exact: false })).toContainText("Microsoft core values Behavioral interview questions System Design interview questions Backend Engineer site:hellointerview.com");
  await dialog.getByLabel("Value label").fill("Respect");
  await dialog.getByLabel("Source name").fill("Microsoft");
  await dialog.getByLabel("Source URL").fill("https://www.microsoft.com/en-us/about/values");
  await dialog.getByRole("button", { name: "Add to review", exact: true }).click();
  const row = dialog.getByLabel("Respect", { exact: true });
  await expect(row).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Import 0 selected" })).toBeDisabled();
  await row.check();
  await dialog.getByRole("button", { name: "Import 1 selected" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Sourced values and references" })).toBeVisible();
  await expect(page.getByText("Respect", { exact: true })).toBeVisible();
  const companies = await app.api<CompanyDetail[]>("GET", "/api/companies");
  expect(companies).toHaveLength(1);
  const stored = await app.api<CompanyDetail>("GET", `/api/companies/${companies[0]!.id}`);
  expect(stored.culture).toBe("");
  expect(web.requests).toEqual([]);
});

test("manual add and cancel stay offline, and a dated matching candidate report can be reviewed by keyboard", async ({ page, t }) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await page.clock.setFixedTime(new Date("2026-12-16T12:00:00Z"));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${app.base}/#/companies`);
  await page.getByLabel("Add a company").fill("Airbnb");
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await page.getByRole("button", { name: "Research company" }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await app.api("GET", `/api/companies/${(await app.api<{ id: string }[]>("GET", "/api/companies"))[0]!.id}/research`)).toEqual([]);
  await page.getByRole("button", { name: "Research company" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role or level (optional)").fill("Backend Engineer");
  await dialog.getByLabel("Item type").selectOption("reference");
  await dialog.getByLabel("Evidence").selectOption("candidate-report");
  await dialog.getByLabel("Source name").fill("Hello Interview");
  await dialog.getByLabel("Source URL").fill("https://www.hellointerview.com/guides/airbnb/g9");
  await dialog.getByLabel("Reported theme in your own words").fill("Designing a booking service");
  await dialog.getByLabel("Employer explicitly named").fill("Airbnb");
  await dialog.getByLabel("Interview date").fill("2026-10-01");
  await dialog.getByLabel("Reported role").fill("Backend Engineer");
  await dialog.getByRole("button", { name: "Add to review", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Recent candidate-reported" })).toBeVisible();
  const candidate = dialog.getByLabel("Designing a booking service");
  await candidate.focus();
  await page.keyboard.press("Space");
  await expect(candidate).toBeChecked();
  await dialog.getByRole("button", { name: "Import 1 selected" }).click();
  await expect(page.getByText("theme: Designing a booking service", { exact: false })).toBeVisible();
  expect(web.requests).toEqual([]);
});

test("matching prompts are grouped and topic broadening remains deliberate", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/companies`);
  await page.getByLabel("Add a company").fill("Microsoft");
  await page.getByRole("button", { name: "Add and research" }).click();
  const dialog = page.getByRole("dialog");
  for (const question of ["How do you design a notification service?", "How do you design a notification service"]) {
    await dialog.getByLabel("Item type").selectOption("question");
    await dialog.getByLabel("Question or theme").fill(question);
    await dialog.getByLabel("Question stage").selectOption("coding");
    await dialog.getByRole("button", { name: "Add to review", exact: true }).click();
  }
  await expect(dialog.getByRole("heading", { name: "Outside selected topics · grouped duplicates" })).toBeVisible();
  const rows = dialog.getByRole("checkbox", { name: /How do you design a notification service/ });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toBeDisabled();
  await dialog.getByLabel("Coding", { exact: true }).check();
  await expect(dialog.getByRole("heading", { name: "General practice · grouped duplicates" })).toBeVisible();
  await expect(rows.first()).not.toBeChecked();
  await expect(rows.first()).toBeEnabled();
});
