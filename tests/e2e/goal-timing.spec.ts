// Intent: "add a new option as anytime or by a start date. Remove the offer by." A new goal opens on Anytime,
// which shows no due, late or Today text; a start date drives the countdown and the suggested step dates, and
// the Offer step has none (INR-11's approved spec and checks).
import { mock } from "node:test";
import type { Page } from "@playwright/test";
import type { GoalDetail, PositionDetail } from "../../shared/types.ts";
import { generalResume, position, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const ZONE = "America/Los_Angeles";
test.use({ timezoneId: ZONE, locale: "en-US" });
// The server runs in this process and decides which day a goal was set, so it needs the browser's zone.
let previousZone: string | undefined;
test.beforeEach(() => { previousZone = process.env.TZ; process.env.TZ = ZONE; });
test.afterEach(() => {
  if (previousZone === undefined) delete process.env.TZ;
  else process.env.TZ = previousZone;
});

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
  // A year past 9999 gets no suggestions, and saving it is refused with the form still filled in.
  await startBy.fill("20270-04-18");
  await expect.poll(() => values(page)).toEqual(["", "", "", ""]);
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.locator(".notice-error")).toHaveText(/year-month-day/);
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
  await expect(page.locator(".goal-countdown b")).toHaveText("3");
  await expect(page.locator(".goal-countdown span")).toHaveText("days past your start dateStart by Dec 24, 2026");
});

// Intent: the choice made on the review of INR-11's build: a tab left open across the update shows a reload notice for Goal.
test("a page that sends no format header is shown the reload notice instead of Goal", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { timing: "anytime", targets: [{ company: "Northwind", role: "Backend Engineer" }] });
  await page.route("**/api/goal", (route) => {
    const headers = route.request().headers();
    delete headers["x-roundbook-goal-format"];
    return route.continue({ headers });
  });
  await page.goto(`${app.base}/#/goal`);
  await expect(page.getByRole("main")).toContainText("This page is out of date. Reload it to use Goal. Nothing was changed.");
  await page.unroute("**/api/goal");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
});

// Intent: the choice made on the review of INR-11's build: an older tab shows a reload notice before it can search
// the company list without the Goal roles.
test("Openings on a page that sends no format header asks for a reload before the company list is searched", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", "/api/goal", { timing: "anytime", targets: [{ company: "Northwind", role: "Backend Engineer" }] });
  const guarded = "**/api/{goal,search/companies}";
  await page.route(guarded, (route) => {
    const headers = route.request().headers();
    delete headers["x-roundbook-goal-format"];
    return route.continue({ headers });
  });
  await page.goto(`${app.base}/#/openings`);
  const main = page.getByRole("main");
  await expect(main).toContainText("This page is out of date. Reload it to search your company list.");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeDisabled();
  await page.unroute(guarded);
  await page.reload();
  await expect(page.getByRole("group", { name: "Goal roles for this search" }).getByLabel("Backend Engineer")).toBeChecked();
  await expect(main).not.toContainText("This page is out of date");
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeEnabled();
});

// Intent: INR-11's approved spec, points 10 and 11: Next up leads with the current round, then your own dated
// steps, then the rest in step order; an own step left blank takes its group's date if there is one.
test("Next up puts your own dated steps first, and a blank own step takes only its group's date", async ({ page, t }) => {
  mock.timers.enable({ apis: ["Date"], now: SET_ON });
  t.after(() => mock.timers.reset());
  await page.clock.setFixedTime(SET_ON);
  const app = await startApp(t);
  const job = await position(app, { company: "Northwind", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: await generalResume(app), submittedOn: "2026-12-19", note: "" });
  // Hearing back puts the job at its first round, which makes that round the current one.
  const sent = await app.api<PositionDetail>("GET", `/api/positions/${job.id}`);
  const round = (await app.api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`, { expected: sent.updatedAt })).rounds[0]!;
  await app.api("PUT", `/api/rounds/${round.id}/questions/design-webhook-delivery`);  const goal = { startBy: "2027-04-18", targets: [{ company: "Northwind", role: "Backend Engineer" }] };
  const { goal: saved } = await app.api<{ goal: GoalDetail }>("PUT", "/api/goal", { ...goal, timing: "start" });
  // Due after every built-in step, and after the other dated own step, which is added later.
  await app.api("POST", "/api/goal/steps", { text: "Ask for references", step: "research", due: "2027-05-01" });
  await app.api("POST", "/api/goal/steps", { text: "Book a mock interview", step: "offer", due: "2027-03-20" });
  await app.api("POST", "/api/goal/steps", { text: "Tidy the portfolio", step: "apply" });
  await app.api("POST", "/api/goal/steps", { text: "Compare the offers", step: "offer" });
  await page.goto(`${app.base}/#/goal`);

  const next = page.locator("ul.company-list").first().locator("li");
  // "Tidy the portfolio" was left blank under Apply, so it is one of your dated steps, with Apply's date.
  const expected = [`Practice ${round.name} for Northwind`, "Tidy the portfolio", "Book a mock interview", "Ask for references", "Write Northwind’s culture", "Check the interview process at Northwind"];
  const showAll = async () => { await page.getByRole("button", { name: /\d+ more$/ }).click(); };
  await showAll();
  await expect(next).toContainText([...expected, "Compare the offers"]);
  await expect(next.filter({ hasText: "Tidy the portfolio" })).toContainText("by Jan 28, 2027");
  await expect(next.filter({ hasText: "Compare the offers" })).not.toContainText("· by");

  await app.api("PUT", "/api/goal", { timing: "anytime", targets: saved.targets.map(({ roleId }) => ({ roleId })) });
  await app.api("POST", "/api/goal/steps", { text: "Thank the referrer", step: "research" });
  await page.reload();
  await showAll();
  await expect(next).toContainText([`Practice ${round.name} for Northwind`, "Tidy the portfolio", "Book a mock interview", "Ask for references", "Write Northwind’s culture"]);
  await expect(next.filter({ hasText: "Thank the referrer" })).not.toContainText("· by");
  await expect(next.filter({ hasText: "Write Northwind’s culture" }).locator("small")).toHaveCount(0);
});
