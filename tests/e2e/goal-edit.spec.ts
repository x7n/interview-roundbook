// Intent: The approved Goal specification lets people edit targets without creating unwanted company-position pairs.
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");

test("editing keeps positions that differ only in case as the same choice", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Backend Engineer" }, { company: "Finch Works", role: "backend engineer" }] });
  await page.goto(`${app.base}/#/goal`);
  await page.getByRole("button", { name: "Change goal" }).click();
  await expect(page.getByRole("button", { name: /backend engineer/i })).toHaveCount(1);
  await expect(page.getByText("2 targets", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
  const saved = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
  expect(saved.targets.map((target) => [target.company, target.role])).toEqual([["Northwind", "Backend Engineer"], ["Finch Works", "backend engineer"]]);
});

test("a hidden exclusion does not block the last remaining position", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Backend Engineer" }, { company: "Northwind", role: "Product Designer" }, { company: "Finch Works", role: "Backend Engineer" }, { company: "Finch Works", role: "Product Designer" }] });
  await page.goto(`${app.base}/#/goal`);
  await page.getByRole("button", { name: "Change goal" }).click();
  await page.getByRole("button", { name: "Backend Engineer at Northwind" }).click();
  await page.getByRole("button", { name: /Product Designer/, exact: false }).first().click();
  await expect(page.getByText("2 targets", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
  const goal = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
  expect(goal.targets.map((target) => [target.company, target.role])).toEqual([["Northwind", "Backend Engineer"], ["Finch Works", "Backend Engineer"]]);
});

test("a target added in another window loads after ticking an own step", async ({ page, t }) => {
  const app = await startApp(t);
  const initial = (await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Backend Engineer" }] })).goal;
  await app.api("POST", "/api/goal/steps", { text: "Ask for a referral", step: "apply", due: plus(3) });
  await page.goto(`${app.base}/#/goal`);
  await expect(page.getByLabel("Ask for a referral")).toBeVisible();
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ roleId: initial.targets[0]!.roleId }, { company: "Finch Works", role: "Product Designer" }] });
  await page.getByLabel("Ask for a referral").click();
  await expect(page.locator(".goal-targets li")).toHaveCount(2);
  await expect(page.locator(".goal-targets")).toContainText("Finch Works");
});
