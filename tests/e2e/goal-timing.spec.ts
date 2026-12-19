// Intent: "add a new option as anytime or by a start date. Remove the offer by." A new goal opens on Anytime,
// which shows no due, late or Today text; a start date drives the countdown and the suggested step dates, and
// the Offer step has none (INR-11's approved spec and checks).
import { mock } from "node:test";
import type { Page } from "@playwright/test";
import type { GoalDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });

const SET_ON = new Date("2026-12-19T12:00:00-08:00");
const DATED = ["Research", "Apply", "Practice", "Interview"];
const steps = (page: Page) => page.locator(".goal-timeline li");
const goalOf = async (app: Awaited<ReturnType<typeof startApp>>) => (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
const values = async (page: Page) => Promise.all(DATED.map((name) => page.getByLabel(name, { exact: true }).inputValue()));
const save = async (page: Page) => {
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
};

test("Anytime shows counts only, and a start date and Anytime switch without losing a date", async ({ page, t }) => {
  mock.timers.enable({ apis: ["Date"], now: SET_ON });
  t.after(() => mock.timers.reset());
  await page.clock.setFixedTime(SET_ON);
  const app = await startApp(t);
  await page.goto(`${app.base}/#/goal`);

  const anytime = page.getByRole("button", { name: "Anytime", exact: true });
  const byStart = page.getByRole("button", { name: "By a start date" });
  await expect(anytime).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("No dates. Work through the steps in any order.")).toBeVisible();
  await expect(page.locator("input[type=date]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use suggested dates" })).toHaveCount(0);
  const picker = page.getByRole("group", { name: "Target companies" });
  await picker.getByLabel("Find a company").fill("Northwind");
  await picker.getByRole("option", { name: "Use “Northwind” as typed" }).click();
  await page.getByRole("button", { name: "Backend Engineer", exact: true }).click();
  await save(page);

  const noDates = async () => {
    await expect(page.locator(".goal-countdown")).toHaveText("AnytimeNo start dateGoal set Dec 19, 2026");
    await expect(steps(page).locator("b")).toHaveText([...DATED, "Offer", "Start"]);
    await expect(steps(page).locator("small")).toHaveCount(0);
    await expect(page.locator(".goal-today")).toHaveCount(0);
    await expect(page.locator(".goal-timeline .late")).toHaveCount(0);
    await expect(page.getByRole("main")).not.toContainText(/\bDue\b|\blate\b|\bToday\b/);
  };
  await noDates();
  const yearAhead = new Date("2027-12-19T12:00:00-08:00");
  mock.timers.setTime(yearAhead.getTime());
  await page.clock.setFixedTime(yearAhead);
  await page.reload();
  await noDates();
  mock.timers.setTime(SET_ON.getTime());
  await page.clock.setFixedTime(SET_ON);
  await page.reload();

  await page.getByRole("button", { name: "Change goal" }).click();
  await byStart.click();
  const startBy = page.getByLabel("Start by");
  await expect(startBy).toHaveValue("2027-04-18");
  await expect.poll(() => values(page)).toEqual(["2027-01-08", "2027-01-28", "2027-02-17", "2027-03-09"]);
  await startBy.fill("");
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.locator(".notice-error")).toHaveText(/Choose a start date, or pick Anytime\./);
  expect((await goalOf(app)).timing).toBe("anytime");
  await startBy.fill("2027-04-18");
  await save(page);

  await expect(page.locator(".goal-countdown")).toHaveText("120days to your start dateStart by Apr 18, 2027");
  await expect(steps(page).locator("small")).toHaveText([
    "Due in 20 days · Jan 8, 2027", "Due in 40 days · Jan 28, 2027", "Due in 60 days · Feb 17, 2027",
    "Due in 80 days · Mar 9, 2027", "No due date", "Due in 120 days · Apr 18, 2027",
  ]);
  await expect(steps(page).nth(4)).toContainText("None yet");
  await expect(page.locator(".goal-today")).toHaveText("Today, Dec 19, 2026");

  await page.getByRole("button", { name: "Change goal" }).click();
  await page.getByLabel("Apply", { exact: true }).fill("2027-02-01");
  await save(page);
  await page.getByRole("button", { name: "Change goal" }).click();
  await anytime.click();
  await save(page);
  await noDates();
  await page.getByRole("button", { name: "Change goal" }).click();
  await expect(anytime).toHaveAttribute("aria-pressed", "true");
  await byStart.click();
  await expect(startBy).toHaveValue("2027-04-18");
  await expect.poll(() => values(page)).toEqual(["2027-01-08", "2027-02-01", "2027-02-17", "2027-03-09"]);
  await save(page);
  await expect(steps(page).nth(1)).toContainText("Feb 1, 2027");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("with a start date passed, the countdown says by how many days", async ({ page, t }) => {
  mock.timers.enable({ apis: ["Date"], now: SET_ON });
  t.after(() => mock.timers.reset());
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { timing: "start", startBy: "2026-12-24", targets: [{ company: "Northwind", role: "Backend Engineer" }] });
  await page.clock.setFixedTime(new Date("2026-12-27T12:00:00-08:00"));
  await page.goto(`${app.base}/#/goal`);
  await expect(page.locator(".goal-countdown")).toHaveText("03 days past your start dateStart by Dec 24, 2026");
});
