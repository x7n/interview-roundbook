// Intent: INR-17's approved Goal page keeps a ticked own step until reopening, names lateness and retains a reached goal.
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");

test("late steps, own steps and reaching the goal", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), dates: { research: plus(-2) }, targets: [{ company: "Northwind", role: "Backend Engineer" }] });
  await page.goto(`${app.base}/#/goal`);
  const research = page.locator(".goal-timeline").getByRole("button", { name: /Research/ });
  await expect(research).toContainText("2 days late");
  await research.click();
  await expect(page.getByRole("heading", { name: /^Research:/ })).toBeVisible();
  await page.getByRole("button", { name: "+ Add your own step" }).click();
  await page.getByLabel("Your step").fill("Ask a former teammate about the team");
  await page.getByLabel("Do it by").fill(plus(3));
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const own = page.getByLabel("Ask a former teammate about the team");
  await own.click();
  await expect(own).toBeChecked();
  await expect(page.locator(".goal-done")).toContainText("Ask a former teammate");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
  await expect(page.getByLabel("Ask a former teammate about the team")).toHaveCount(0);
  await page.locator(".goal-timeline").getByRole("button", { name: /Start/ }).click();
  await page.getByRole("button", { name: "Goal reached", exact: true }).click();
  await expect(page.getByRole("button", { name: "Set a new goal" })).toBeVisible();
  expect((await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal.reachedOn).toBe(plus(0));
  await page.reload();
  await expect(page.getByRole("button", { name: "Set a new goal" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  const apply = page.locator(".goal-timeline").getByRole("button", { name: /Apply/ });
  await apply.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: /^Apply:/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
