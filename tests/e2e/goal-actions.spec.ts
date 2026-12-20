// Intent: The approved Goal page keeps a ticked own step until reopening, names lateness and retains a reached goal.
// The Goal date follow-up requires the journey to pass across local time zones and day boundaries.
import { mock } from "node:test";
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

for (const timezoneId of ["America/Los_Angeles", "Pacific/Auckland"]) {
  test.describe(timezoneId, () => {
    test.use({ timezoneId });

    test("late steps, own steps and reaching the goal", async ({ page, t }) => {
      const previousZone = process.env.TZ;
      process.env.TZ = timezoneId;
      t.after(() => {
        if (previousZone === undefined) delete process.env.TZ;
        else process.env.TZ = previousZone;
      });
      // In Los Angeles the dates ahead cross the fall-back hour, so elapsed-hour offsets can land on the wrong day.
      const beforeMidnight = new Date(2026, 9, 31, 23, 55);
      const afterMidnight = new Date(2026, 10, 1, 0, 5);
      mock.timers.enable({ apis: ["Date"], now: beforeMidnight });
      t.after(() => mock.timers.reset());
      await page.clock.setFixedTime(beforeMidnight);

      const app = await startApp(t);
      await app.api("PUT", "/api/goal", { timing: "start", startBy: "2027-02-08", dates: { research: "2026-10-29" }, targets: [{ company: "Northwind", role: "Backend Engineer" }] });
      await page.goto(`${app.base}/#/goal`);
      const research = page.locator(".goal-timeline").getByRole("button", { name: /Research/ });
      await expect(research).toContainText("2 days late");
      await research.click();
      await expect(page.getByRole("heading", { name: /^Research:/ })).toBeVisible();
      await page.getByRole("button", { name: "+ Add your own step" }).click();
      await page.getByLabel("Your step").fill("Ask a former teammate about the team");
      await page.getByLabel("Do it by").fill("2026-11-03");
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
      await expect(page.getByRole("button", { name: "Change goal" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "+ Add a target" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "+ Add your own step" })).toHaveCount(0);
      const reached = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
      expect(reached.reachedOn).toBe("2026-10-31");
      expect(reached.ownSteps).toHaveLength(1);

      mock.timers.setTime(afterMidnight.getTime());
      await page.clock.setFixedTime(afterMidnight);
      await page.reload();
      await page.getByRole("button", { name: "Set a new goal" }).click();
      await expect(page.getByRole("button", { name: "Anytime", exact: true })).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "By a start date" }).click();
      await expect(page.getByLabel("Start by")).toHaveValue("2027-03-01");
      await expect(page.getByLabel("Research", { exact: true })).toHaveValue("2026-11-21");
      await page.getByRole("button", { name: "Save goal" }).click();
      await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
      const fresh = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
      expect(fresh.setOn).toBe("2026-11-01");
      expect(fresh.reachedOn).toBeNull();
      await page.setViewportSize({ width: 320, height: 800 });
      const apply = page.locator(".goal-timeline").getByRole("button", { name: /Apply/ });
      await apply.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: /^Apply:/ })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    });
  });
}
