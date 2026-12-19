// Intent: Issue #28 clears only the Goal save error after a successful retry.
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (days: number) => new Date(Date.now() + days * 86_400_000).toLocaleDateString("sv-SE");

for (const replaceNotice of [false, true]) {
  test(replaceNotice ? "a successful Goal retry preserves a newer unrelated notice" : "a successful Goal retry clears its failed-save notice", async ({ page, t }) => {
    const app = await startApp(t);
    await app.api("PUT", "/api/goal", { timing: "start", startBy: plus(120), targets: [{ company: "Alder Labs", role: "Software Engineer" }] });
    if (replaceNotice) {
      await page.addInitScript(() => {
        Object.defineProperty(window, "roundbookPersonal", { value: {
          readGoalSetupFolded: () => false,
          writeGoalSetupFolded: () => { throw new Error("Unwritable preference"); },
        } });
      });
    }
    await page.goto(`${app.base}/#/goal`);
    await page.getByRole("button", { name: "Change goal" }).click();
    await page.getByLabel("Start by").fill(plus(4));
    const failed = page.waitForResponse((response) => response.url().endsWith("/api/goal") && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Save goal" }).click();
    expect((await failed).status()).toBe(400);
    await expect(page.locator(".notice-error")).toHaveText(/Set the start date at least 5 days after the day the goal was set/);
    expect((await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal.startBy).toBe(plus(120));
    if (replaceNotice) {
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.locator(".notice-error")).toContainText("Could not save the Goal preference. Please try again.");
    }
    await page.getByLabel("Start by").fill(plus(125));
    const succeeded = page.waitForResponse((response) => response.url().endsWith("/api/goal") && response.request().method() === "PUT");
    await page.getByRole("button", { name: "Save goal" }).click();
    expect((await succeeded).status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
    expect((await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal.startBy).toBe(plus(125));
    if (replaceNotice) await expect(page.locator(".notice-error")).toContainText("Could not save the Goal preference. Please try again.");
    else await expect(page.locator(".notice-error")).toHaveCount(0);
  });
}
