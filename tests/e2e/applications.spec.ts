// Intent: a person follows every job from Interested to Offer on the Applications page, ends another at a
// round, and each count matches the list it opens after every press, by keyboard and at phone width
// (INR-7 builder's spec: applications page).
import type { Page } from "@playwright/test";
import type { PositionDetail } from "../../shared/types.ts";
import { generalResume, position, startApp, type App } from "../support.ts";
import { expect, test } from "./browser.ts";

const list = (page: Page) => page.locator('section[aria-labelledby="list-title"]');
const job = (page: Page, company: string) => list(page).locator(".job", { hasText: company });
const counts = (page: Page) => page.locator(".count b");
const tab = (page: Page, name: string) => page.locator(".count", { hasText: name });

/** Presses every count and every stage number and checks the list under it has exactly that many rows. */
async function agree(page: Page): Promise<Record<string, number>> {
  const seen: Record<string, number> = {};
  for (const count of await page.locator(".count").all()) {
    await count.click();
    const n = Number(await count.locator("b").textContent());
    await expect(list(page).locator(".job")).toHaveCount(n);
    await expect(list(page).getByRole("heading", { level: 2 })).toContainText(String(n));
    seen[(await count.locator("span").textContent())!] = n;
  }
  for (const cell of await page.locator(".stage-n").all()) {
    await cell.click();
    const n = Number(await cell.locator("b").textContent());
    await expect(list(page).locator(".job")).toHaveCount(n);
    seen[(await cell.getAttribute("aria-label"))!] = n;
  }
  await tab(page, "Applied").click();
  return seen;
}

/** A job that has really been applied for: a recorded submission moves it to Applied. */
async function applied(app: App, company: string, title: string, version: string): Promise<PositionDetail> {
  const made = await position(app, { company, title });
  await app.api("POST", `/api/positions/${made.id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
  return made;
}

test("a job goes from Interested to Offer and another ends at a round, with every count matching its list", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/applications`);
  await expect(page.getByRole("heading", { name: "No jobs yet" })).toBeVisible();
  await expect(counts(page)).toHaveText(["0", "0", "0", "0"]);

  const version = await generalResume(app);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const finch = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await page.reload();
  await expect(counts(page)).toHaveText(["0", "0", "0", "0"]);
  await expect(page.getByRole("heading", { name: /Not applied for yet/ })).toContainText("2");
  await expect(page.locator(".job", { hasText: "Alder Labs" })).toContainText("Next: Match");

  for (const made of [alder, finch]) {
    await app.api("POST", `/api/positions/${made.id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
  }
  await page.reload();
  await expect(counts(page)).toHaveText(["2", "0", "2", "0"]);
  await expect(job(page, "Alder Labs")).toContainText("Applied Dec 10, 2026");
  await expect(job(page, "Alder Labs")).toContainText("Sent General v1");
  // Before an answer, a job can end without any round being credited.
  const waiting = job(page, "Finch Works");
  await expect(waiting.getByRole("button", { name: "Heard back" })).toBeVisible();
  await expect(waiting.getByRole("button", { name: "Rejected", exact: true })).toBeVisible();
  await expect(waiting.getByRole("button", { name: "Withdrawn", exact: true })).toBeVisible();
  await expect(waiting.getByRole("button", { name: "Ended" })).toHaveCount(0);
  await agree(page);

  await job(page, "Alder Labs").getByRole("button", { name: "Heard back" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Alder Labs heard back" })).toBeVisible();
  await expect(job(page, "Alder Labs")).toContainText("Screen");
  await agree(page);

  // Undo returns the job to Applied with the same counts.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(job(page, "Alder Labs").getByRole("button", { name: "Heard back" })).toBeVisible();
  await expect(page.locator(".stage-row")).toHaveCount(0);
  await job(page, "Alder Labs").getByRole("button", { name: "Heard back" }).click();

  await job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true }).click();
  await expect(counts(page)).toHaveText(["2", "1", "2", "0"]);
  await agree(page);
  await job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true }).click();
  await agree(page);

  // The final pass leaves the choice of outcome to the person, and undoing it puts the last round back as it was.
  await page.getByRole("button", { name: "Behavioral: 1 there now" }).click();
  await job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true }).click();
  // Alder leaves that list at once, so the choices live in the move bar.
  await expect(job(page, "Alder Labs")).toHaveCount(0);
  for (const outcome of ["Offer", "Rejected", "Withdrawn"]) await expect(page.getByRole("status").getByRole("button", { name: outcome, exact: true })).toBeVisible();
  await expect(counts(page)).toHaveText(["2", "1", "2", "0"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Behavioral: 1 there now" })).toBeVisible();
  await expect.poll(async () => (await app.api<PositionDetail>("GET", `/api/positions/${alder.id}`)).rounds.map((x) => x.result)).toEqual(["passed", "passed", null]);
  await job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true }).click();

  await page.getByRole("status").getByRole("button", { name: "Offer", exact: true }).click();
  await expect(counts(page)).toHaveText(["2", "1", "1", "1"]);
  await agree(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(counts(page)).toHaveText(["2", "1", "2", "0"]);
  await job(page, "Alder Labs").getByRole("button", { name: "Offer", exact: true }).click();
  await tab(page, "Offers").click();
  await expect(list(page).locator(".job")).toHaveText([/Alder Labs/]);
  await expect(list(page).locator(".job")).toContainText("Offer");
  // A stage where nothing ended draws no Ended segment.
  await expect(page.locator(".bar-ended")).toHaveCount(0);

  // The other job ends at its second round; Undo reverses Ended itself, then it is marked Rejected.
  await tab(page, "Applied").click();
  await job(page, "Finch Works").getByRole("button", { name: "Heard back" }).click();
  await job(page, "Finch Works").getByRole("button", { name: "Passed", exact: true }).click();
  await expect(counts(page)).toHaveText(["2", "2", "1", "1"]);
  await tab(page, "Still going").click();
  await job(page, "Finch Works").getByRole("button", { name: "Ended" }).click();
  await expect(counts(page)).toHaveText(["2", "2", "0", "1"]);
  await expect(job(page, "Finch Works")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Finch Works" })).toBeVisible();
  for (const outcome of ["Rejected", "Withdrawn"]) await expect(page.getByRole("status").getByRole("button", { name: outcome, exact: true })).toBeVisible();
  await expect(page.getByRole("status").getByRole("button", { name: "Offer", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(counts(page)).toHaveText(["2", "2", "1", "1"]);
  await expect.poll(async () => {
    const back = await app.api<PositionDetail>("GET", `/api/positions/${finch.id}`);
    return [back.status, back.rounds.map((x) => x.result)];
  }).toEqual(["Interviewing", ["passed", null, null]]);
  await expect(job(page, "Finch Works")).toBeVisible();
  await job(page, "Finch Works").getByRole("button", { name: "Ended" }).click();
  await expect(counts(page)).toHaveText(["2", "2", "0", "1"]);
  const seen = await agree(page);
  await expect(page.locator(".bar-ended")).toHaveCount(1);
  expect(seen["System design: 1 ended there"]).toBe(1);
  await page.getByRole("button", { name: "System design", exact: true }).click();
  await expect(job(page, "Finch Works")).toContainText("Ended there: Ended at System design");
  await job(page, "Finch Works").getByRole("button", { name: "Rejected" }).click();
  await expect.poll(async () => (await app.api<PositionDetail>("GET", `/api/positions/${finch.id}`)).status).toBe("Rejected");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await app.api<PositionDetail>("GET", `/api/positions/${finch.id}`)).status).toBe("Interviewing");
  await expect(counts(page)).toHaveText(["2", "2", "0", "1"]);
});

test("the moves work by keyboard at phone width, stage numbers keep their labels and nothing scrolls sideways", async ({ page, t }) => {
  const app = await startApp(t);
  const made = await applied(app, "Alder Labs", "Backend Engineer", await generalResume(app));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.base}/#/applications`);
  await expect(counts(page)).toHaveText(["1", "0", "1", "0"]);

  const press = async (name: string) => {
    const target = page.getByRole("button", { name, exact: true }).first();
    for (let i = 0; i < 80 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
  };
  await press("Heard back");
  await expect(counts(page)).toHaveText(["1", "0", "1", "0"]);
  await press("Passed");
  await expect(counts(page)).toHaveText(["1", "1", "1", "0"]);
  await expect(page.locator(".stage-n .lab").first()).toBeVisible();
  await expect(page.locator(".stage-n").first()).toContainText(/Moved on|There now|Ended there/);
  await press("Ended");
  await expect(counts(page)).toHaveText(["1", "1", "0", "0"]);
  await press("Rejected");
  await press("Undo");
  await expect(counts(page)).toHaveText(["1", "1", "0", "0"]);
  await expect(page.getByRole("button", { name: "Rejected", exact: true })).toBeVisible();
  await agree(page);

  for (const [hash, heading] of [["applications", "Applications"], [`position/${made.id}`, "Alder Labs"]]) {
    await page.goto(`${app.base}/#/${hash}`);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  // The path stays on one line, in a strip the keyboard can scroll.
  const tops = await page.locator("ol.path li").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await page.locator("ol.path").focus();
  await expect(page.locator("ol.path")).toBeFocused();
});

test("a job already Interviewing says Stage not set until its round is picked, and its page shows the path and practice links", async ({ page, t }) => {
  const app = await startApp(t);
  const made = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${made.id}`, { status: "Interviewing" });
  await page.goto(`${app.base}/#/applications`);
  await expect(job(page, "Alder Labs")).toContainText("Stage not set");
  await expect(page.locator(".stage-row")).toHaveCount(0);

  await page.goto(`${app.base}/#/position/${made.id}`);
  await expect(page.getByText("Stage not set. Pick the round on Applications.")).toBeVisible();
  const steps = page.getByRole("list", { name: "Path from match to offer" }).locator("li");
  await expect(steps).toHaveText([
    "Matchskipped", "Tailorskipped", "Submitskipped", "Applieddone", "Screento do", "System designto do", "Collaborationto do", "Offerto do",
  ]);
  await expect(page.locator("ol.path li.path-now")).toHaveCount(0);

  await page.getByRole("link", { name: "Applications" }).first().click();
  await job(page, "Alder Labs").getByLabel("Pick the round for Alder Labs").selectOption({ label: "Screen" });
  await expect(page.locator(".stage-row")).toHaveCount(1);
  await job(page, "Alder Labs").getByRole("link", { name: /Alder Labs/ }).click();
  await expect(steps.nth(4)).toHaveText("Screennow");
  await page.getByRole("link", { name: "Practice Screen" }).click();
  await expect(page).toHaveURL(new RegExp(`/position/${made.id}/practice/${made.rounds[0]!.id}`));

  // At the middle round, then the last, the practice link follows the current round.
  await app.api("PUT", `/api/rounds/${made.rounds[0]!.id}/result`, { result: "passed" });
  await page.reload();
  await expect(steps.nth(5)).toHaveText("System designnow");
  await expect(page.getByRole("link", { name: "Practice System design" })).toHaveAttribute("href", `#/position/${made.id}/practice/${made.rounds[1]!.id}`);
  await app.api("PUT", `/api/rounds/${made.rounds[1]!.id}/result`, { result: "passed" });
  await page.reload();
  await expect(steps.nth(6)).toHaveText("Collaborationnow");
  await page.getByRole("link", { name: "Practice Collaboration" }).click();
  await expect(page).toHaveURL(new RegExp(`/position/${made.id}/practice/${made.rounds[2]!.id}`));
  await page.goBack();
  await page.getByRole("link", { name: "Alder Labs page" }).click();
  await expect(page).toHaveURL(`${app.base}/#/companies/${made.companyId}`);

  // A job with no rounds has nothing to practice and says where to add them.
  const bare = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  for (const round of bare.rounds) await app.api("DELETE", `/api/rounds/${round.id}`);
  await app.api("POST", `/api/positions/${bare.id}/submissions`, { resumeVersionId: await generalResume(app), submittedOn: "2026-12-10", note: "" });
  await page.goto(`${app.base}/#/applications`);
  await job(page, "Finch Works").getByRole("button", { name: "Heard back" }).click();
  await expect(job(page, "Finch Works")).toContainText("Stage not set");
  await page.goto(`${app.base}/#/position/${bare.id}`);
  await expect(page.getByText("Stage not set. Pick the round on Applications.")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Practice / })).toHaveCount(0);
  await page.goto(`${app.base}/#/applications`);
  await expect(job(page, "Finch Works").getByRole("link", { name: "Add its rounds" })).toHaveAttribute("href", `#/position/${bare.id}/practice`);
});

test("filters keep company, role and status, Find openings opens, and the status history stays", async ({ page, t }) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const alder = await applied(app, "Alder Labs", "Backend Engineer", version);
  const finch = await applied(app, "Finch Works", "Backend Engineer", version);
  const design = await applied(app, "Finch Works", "Product Designer", version);
  await position(app, { company: "Reed Health", title: "Backend Engineer" });
  for (const made of [alder, finch]) await app.api("POST", `/api/positions/${made.id}/heard-back`);
  await page.goto(`${app.base}/#/applications`);
  await expect(counts(page).first()).toHaveText("3");
  await page.locator(".stage-n").first().click();
  await expect(list(page).locator(".job")).toHaveCount(0);

  await page.getByLabel("Company", { exact: true }).selectOption("Finch Works");
  await expect(counts(page).first()).toHaveText("2");
  // The stage rows follow the filter: only Finch Works reached the first screen.
  await page.getByRole("button", { name: "Screen: 1 there now" }).click();
  await expect(list(page).locator(".job")).toHaveText([/Finch Works.*Backend Engineer/]);
  await page.getByLabel("Role", { exact: true }).selectOption("Product Designer");
  await expect(counts(page).first()).toHaveText("1");
  await expect(page.locator(".stage-row")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Not applied for yet/ })).toContainText("0");
  await page.getByLabel("Status", { exact: true }).selectOption("Offer");
  await expect(page.getByRole("heading", { name: "No jobs match these filters" })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(counts(page).first()).toHaveText("3");

  await page.getByRole("link", { name: "Find openings" }).click();
  await expect(page.getByRole("heading", { name: "Find openings", level: 1 })).toBeVisible();

  // A focused address still opens the board row.
  await page.goto(`${app.base}/#/applications/${alder.id}`);
  await expect(page.getByRole("heading", { name: "Position board", level: 1 })).toBeVisible();
  await expect(page.locator('.board-row[aria-pressed="true"]')).toContainText("Alder Labs");

  await page.goto(`${app.base}/#/position/${design.id}`);
  await page.getByRole("link", { name: "3 · Posting" }).click();
  await expect(page.getByRole("heading", { name: "Status history" })).toBeVisible();
  await expect(page.locator("ul.plain li")).toHaveText([/^Applied/, /^Interested/]);
});
