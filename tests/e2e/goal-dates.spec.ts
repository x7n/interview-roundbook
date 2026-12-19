// Intent: issue #27 allows coincident and out-of-order phase dates on the saved timeline.
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");

test("independent phase dates survive editing and reload in chronological timeline order", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { targets: [{ company: "Alder Labs", role: "Backend Engineer" }], offerBy: plus(90), startBy: plus(120), dates: { research: plus(20), apply: plus(20), practice: plus(40), interview: plus(60) } });
  await page.goto(`${app.base}/#/goal`);
  const timeline = page.locator(".goal-timeline");
  await expect(timeline.locator("li")).toHaveCount(6);
  await expect(timeline.locator("li").nth(0)).toContainText("Research");
  await expect(timeline.locator("li").nth(1)).toContainText("Apply");
  await page.getByRole("button", { name: "Change goal" }).click();
  await page.getByLabel("Apply", { exact: true }).fill(plus(8));
  await page.getByLabel("Practice", { exact: true }).fill(plus(8));
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(timeline.locator("li").nth(0)).toContainText("Apply");
  await expect(timeline.locator("li").nth(1)).toContainText("Practice");
  await expect(timeline.locator("li").nth(2)).toContainText("Research");
  await page.reload();
  await expect(timeline.locator("li").nth(0)).toContainText("Apply");
  await expect(timeline.locator("li").nth(1)).toContainText("Practice");
  const goal = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
  expect(goal.dates.apply).toEqual({ date: plus(8), edited: true });
  expect(goal.dates.practice).toEqual({ date: plus(8), edited: true });
  expect(goal.dates.research).toEqual({ date: plus(20), edited: true });
  await timeline.getByRole("button", { name: /Practice/ }).click();
  await expect(page.getByRole("heading", { name: /Practice:/ })).toBeVisible();
});
