// Intent: target progress follows the saved company and typed position rather than similarly named companies or inferred roles.
import type { GoalDetail } from "../../shared/types.ts";
import { position, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const plus = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");

test("a job can use the typed position saved at its company", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Northwind", role: "Senior Backend Engineer" }] });
  const job = await position(app, { company: "Northwind", title: "Senior Backend Engineer" });
  await page.goto(`${app.base}/#/position/${job.id}/posting`);
  await page.getByRole("button", { name: "Edit details" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Role")).toBeEnabled();
  await dialog.getByLabel("Role").selectOption({ label: "Senior Backend Engineer" });
  await dialog.getByRole("button", { name: "Save details" }).click();
  await page.goto(`${app.base}/#/goal`);
  await expect(page.locator(".goal-targets li")).toContainText("Opening saved");
  await expect(page.locator(".goal-targets li a").last()).toHaveAttribute("href", `#/position/${job.id}`);
  await expect(page.getByText("0 applications are outside this goal.")).toBeVisible();
});

test("company names differing by non-ASCII case remain distinct", async ({ page, t }) => {
  const app = await startApp(t);
  const { goal } = await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { offerBy: plus(90), startBy: plus(120), targets: [{ company: "Élan", role: "Backend Engineer" }] });
  const other = await position(app, { company: "élan", title: "Backend Engineer" });
  expect(other.companyId).not.toBe(goal.targets[0]!.companyId);
  await page.goto(`${app.base}/#/goal`);
  await expect(page.locator(".goal-targets li")).toContainText("No opening yet");
  await expect(page.getByText("1 application is outside this goal.")).toBeVisible();
});
