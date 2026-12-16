// Intent: INR-17's approved Goal specification lets people edit targets without creating unwanted company-position pairs.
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
