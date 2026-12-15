// Intent: a person prepares for a target company with no job, from a side menu that never lists companies;
// the menu, pages and old addresses hold at phone width and with a long company list.
import type { Page } from "@playwright/test";
import type { CompanyDetail } from "../../shared/types.ts";
import { position, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const PLACES = ["Today", "Applications", "Companies", "Question bank", "Résumé", "Workspace"];
const menu = (page: Page) => page.getByRole("navigation", { name: "Roundbook" });

test("from an empty workspace a company is prepared with no job, and a question is added to two companies from the bank", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await expect(page.getByRole("link", { name: "Add a company" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Find openings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload a résumé" })).toBeVisible();
  await expect(menu(page).getByRole("link")).toHaveText(["Roundbook", ...PLACES]);

  await page.getByRole("link", { name: "Add a company" }).click();
  await page.getByLabel("Add a company").fill("Northwind");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
  await page.getByLabel("Culture and core values").fill("Ownership, plain writing, small teams.");
  await expect(page.getByText("Saved on this computer")).toBeVisible();

  for (const role of ["Backend Engineer", "Platform Engineer", "Product Designer"]) {
    await page.getByLabel("Add a role").fill(role);
    await page.getByRole("button", { name: "Add a role" }).click();
    await expect(page.getByText(role).first()).toBeVisible();
  }
  const detail = () => app.api<CompanyDetail>("GET", `/api/companies/${new URL(page.url().split("#")[1]!, app.base).pathname.split("/").pop()}`);
  expect((await detail()).processes).toHaveLength(3);

  // Two roles share one process; the third keeps its own.
  await page.locator("summary", { hasText: "Platform Engineer" }).click();
  await page.getByLabel("Make Platform Engineer share a process with").selectOption({ label: "Backend Engineer" });
  await page.getByRole("button", { name: "Share process" }).click();
  await expect(page.getByRole("alert")).toContainText("have different rounds");
  await page.getByRole("button", { name: "Keep the rounds of Platform Engineer" }).click();
  await expect(page.locator("summary", { hasText: "Platform Engineer" })).toContainText("2 roles share this process");
  await expect(page.locator(".role-row")).toHaveCount(2);

  // Prepare a behavioral question in a round; the culture text sits above the answer.
  await page.getByRole("button", { name: /Behavioral|Collaboration/ }).first().click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Write a new question" }).click();
  await page.getByLabel("Question", { exact: true }).fill("Tell me about a time you owned a hard outcome.");
  await page.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByLabel("Northwind culture")).toContainText("Ownership, plain writing, small teams.");
  await page.getByRole("button", { name: "Mark practiced" }).click();
  await expect(page.getByRole("button", { name: "✓ Practiced" })).toBeVisible();

  // From the bank: one new question for an existing company and a new one.
  await app.api("POST", "/api/companies", { name: "Alder Labs" });
  await page.getByRole("link", { name: "Question bank" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("How do you size a migration?");
  await dialog.getByLabel("Find a company").fill("alder");
  await dialog.getByRole("button", { name: "Alder Labs" }).click();
  await dialog.getByLabel("Find a company").fill("Finch Works");
  await dialog.getByRole("button", { name: "Add “Finch Works” as a new company" }).click();
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "How do you size a migration?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Companies that hold this question" }).getByRole("link")).toHaveText(["Alder Labs", "Finch Works"]);

  await page.getByRole("link", { name: "Companies" }).click();
  await expect(page.locator(".company-link")).toHaveCount(3);
  await page.getByLabel("Add a company").fill("northwind");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
});

test("the menu keeps six places and no company names with 100 companies, by keyboard and at phone width", async ({ page, t }) => {
  const app = await startApp(t);
  const plain = await (async () => { await page.goto(app.base); return menu(page).innerText(); })();
  for (let i = 1; i <= 100; i++) await app.api("POST", "/api/companies", { name: `Company ${String(i).padStart(3, "0")}` });
  await page.reload();
  expect(await menu(page).innerText()).toBe(plain);
  await expect(menu(page)).not.toContainText("Company 001");

  // Keyboard: the menu is reachable and opens its places with Enter.
  await menu(page).getByRole("link", { name: "Companies" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();
  await expect(page.locator(".company-link")).toHaveCount(100);
  await page.getByLabel("Find a company").fill("Company 042");
  await expect(page.locator(".company-link")).toHaveCount(1);
  await page.locator(".company-link").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Company 042", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "← Companies" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  for (const hash of ["today", "companies", `companies/${(await app.api<{ id: string }[]>("GET", "/api/companies"))[0]!.id}`, "questions", "resume", "workspace", "board"]) {
    await page.goto(`${app.base}/#/${hash}`);
    await expect(menu(page).getByRole("link")).toHaveCount(7);
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBe(0);
    expect(box.width).toBeLessThan(100);
    for (const place of PLACES) await expect(menu(page).getByRole("link", { name: place })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${hash} is wider than the window`).toBeLessThanOrEqual(0);
  }
});

test("existing addresses open the right page and Applications opens the position board", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const heading = (name: string) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.goto(`${app.base}/#/board`);
  await heading("Position board");
  await page.goto(`${app.base}/#/applications`);
  await heading("Position board");
  await expect(menu(page).getByRole("link", { name: "Applications" })).toHaveAttribute("aria-current", "page");
  await page.goto(`${app.base}/#/openings`);
  await heading("Find openings");
  await expect(menu(page).getByRole("link", { name: "Applications" })).toHaveAttribute("aria-current", "page");
  await page.goto(`${app.base}/#/position/${alder.id}`);
  await heading("Alder Labs");
  await page.goto(`${app.base}/#/questions`);
  await heading("Question bank");
  await page.goto(`${app.base}/#/workspace`);
  await expect(menu(page).getByRole("link", { name: "Workspace" })).toHaveAttribute("aria-current", "page");
  await page.goto(`${app.base}/#/resume`);
  await expect(menu(page).getByRole("link", { name: "Résumé" })).toHaveAttribute("aria-current", "page");
});

test("a job's behavioral question shows the company's culture above the answer", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/companies/${alder.companyId}`, { culture: "Customers first." });
  const round = alder.rounds.find((r) => r.stage === "behavioral")!;
  await page.goto(`${app.base}/#/position/${alder.id}/practice/${round.id}`);
  await expect(page.getByLabel("Alder Labs culture")).toContainText("Customers first.");
  const system = alder.rounds.find((r) => r.stage === "system-design")!;
  await page.goto(`${app.base}/#/position/${alder.id}/practice/${system.id}`);
  await expect(page.getByLabel("Alder Labs culture")).toHaveCount(0);
});
