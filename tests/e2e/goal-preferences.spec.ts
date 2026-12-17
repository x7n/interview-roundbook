// Intent: A personal Goal preference failure must not blank the app or silently lose a choice.
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("an unreadable preference leaves Goal open and a failed save is visible", async ({ page, t }) => {
  const app = await startApp(t);
  await page.addInitScript(() => {
    Object.defineProperty(window, "roundbookPersonal", { value: {
      readGoalSetupFolded() { throw new Error("Unreadable preference"); },
      writeGoalSetupFolded() { throw new Error("Unwritable preference"); },
    } });
  });
  await page.goto(app.base);
  await expect(page.getByRole("heading", { name: "Goal", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByText("Could not save the Goal preference. Please try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Not now" })).toBeVisible();
});
