// Intent: a person follows every job from Interested to Offer on the Applications page, ends another at a
// round, and each count matches the list it opens after every press, by keyboard and at phone width
// (INR-7 builder's spec: applications page).
import type { Page } from "@playwright/test";
import type { PositionDetail } from "../../shared/types.ts";
import { position, startApp, type App } from "../support.ts";
import { expect, test } from "./browser.ts";

const list = (page: Page) => page.locator('section[aria-labelledby="list-title"]');
const job = (page: Page, company: string) => list(page).locator(".job", { hasText: company });
const number = async (text: string | null) => Number((text ?? "").trim());

/** Presses every count and every stage number and checks the list under it has exactly that many rows. */
async function agree(page: Page): Promise<Record<string, number>> {
  const seen: Record<string, number> = {};
  for (const count of await page.locator(".count").all()) {
    await count.click();
    const n = await number(await count.locator("b").textContent());
    await expect(list(page).locator(".job")).toHaveCount(n);
    await expect(list(page).getByRole("heading", { level: 2 })).toContainText(String(n));
    seen[(await count.locator("span").textContent())!] = n;
  }
  for (const cell of await page.locator(".stage-n").all()) {
    await cell.click();
    const n = await number(await cell.textContent());
    await expect(list(page).locator(".job")).toHaveCount(n);
    seen[(await cell.getAttribute("aria-label"))!] = n;
  }
  await page.locator(".count").first().click();
  return seen;
}

async function applied(app: App, company: string, title: string): Promise<PositionDetail> {
  const made = await position(app, { company, title });
  await app.api("PATCH", `/api/positions/${made.id}`, { status: "Applied" });
  return made;
}

test("a job goes from Interested to Offer and another ends at a round, with every count matching its list", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/applications`);
  await expect(page.getByRole("heading", { name: "No jobs yet" })).toBeVisible();
  await expect(page.locator(".count")).toHaveCount(0);

  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const finch = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  await page.reload();
  await expect(page.locator(".count b")).toHaveText(["0", "0", "0", "0"]);
  await expect(page.getByRole("heading", { name: /Not applied for yet/ })).toContainText("2");
  await expect(page.locator(".job", { hasText: "Alder Labs" })).toContainText("Next: Match");

  for (const made of [alder, finch]) await app.api("PATCH", `/api/positions/${made.id}`, { status: "Applied" });
  await page.reload();
  await expect(page.locator(".count b")).toHaveText(["2", "0", "2", "0"]);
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
  await expect(page.locator(".count b")).toHaveText(["2", "1", "2", "0"]);
  await agree(page);
  await job(page, "Alder Labs").getByRole("button", { name: "Passed", exact: true }).click();
  await agree(page);
  await job(page, "Alder Labs").getByRole("button", { name: "Passed, offer" }).click();
  await expect(page.locator(".count b")).toHaveText(["2", "1", "1", "1"]);
  await agree(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".count b")).toHaveText(["2", "1", "2", "0"]);
  await job(page, "Alder Labs").getByRole("button", { name: "Passed, offer" }).click();
  await page.locator(".count", { hasText: "Offers" }).click();
  await expect(list(page).locator(".job")).toHaveText([/Alder Labs/]);
  await expect(list(page).locator(".job")).toContainText("Offer");

  // The other job ends at its second round.
  await job(page, "Finch Works").getByRole("button", { name: "Heard back" }).click();
  await job(page, "Finch Works").getByRole("button", { name: "Passed", exact: true }).click();
  await job(page, "Finch Works").getByRole("button", { name: "Ended" }).click();
  await expect(page.locator(".count b")).toHaveText(["2", "2", "0", "1"]);
  const seen = await agree(page);
  expect(seen["System design: 1 ended there"]).toBe(1);
  await page.getByRole("button", { name: "System design", exact: true }).click();
  await expect(job(page, "Finch Works")).toContainText("Ended there: Ended at System design");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".count b")).toHaveText(["2", "2", "1", "1"]);
  await expect(app.api<PositionDetail>("GET", `/api/positions/${finch.id}`)).resolves.toMatchObject({ status: "Interviewing" });
});

test("the moves work by keyboard at phone width and the page never scrolls sideways", async ({ page, t }) => {
  const app = await startApp(t);
  await applied(app, "Alder Labs", "Backend Engineer");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.base}/#/applications`);
  await expect(page.locator(".count b")).toHaveText(["1", "0", "1", "0"]);

  const press = async (name: string) => {
    const target = page.getByRole("button", { name, exact: true }).first();
    for (let i = 0; i < 80 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
    await page.keyboard.press("Enter");
  };
  await press("Heard back");
  await expect(page.locator(".count b")).toHaveText(["1", "0", "1", "0"]);
  await press("Passed");
  await expect(page.locator(".count b")).toHaveText(["1", "1", "1", "0"]);
  await press("Ended");
  await expect(page.locator(".count b")).toHaveText(["1", "1", "0", "0"]);
  await press("Undo");
  await expect(page.locator(".count b")).toHaveText(["1", "1", "1", "0"]);
  await agree(page);

  for (const hash of ["applications", `position/${(await app.api("GET", "/api/applications")).applied[0].id}`]) {
    await page.goto(`${app.base}/#/${hash}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("a job already Interviewing says Stage not set until its round is picked, and its page shows the path", async ({ page, t }) => {
  const app = await startApp(t);
  const made = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/positions/${made.id}`, { status: "Interviewing" });
  await page.goto(`${app.base}/#/applications`);
  await expect(job(page, "Alder Labs")).toContainText("Stage not set");
  await expect(page.locator(".stage-row")).toHaveCount(0);

  await page.goto(`${app.base}/#/position/${made.id}`);
  await expect(page.getByText("Stage not set. Pick the round on Applications.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Path from match to offer" }).locator("li")).toHaveText([
    "Matchnow", "Tailorto do", "Submitto do", "Applieddone", "Screento do", "System designto do", "Collaborationto do", "Offerto do",
  ]);

  await page.getByRole("link", { name: "Applications" }).first().click();
  await job(page, "Alder Labs").getByLabel("Pick the round for Alder Labs").selectOption({ label: "System design" });
  await expect(job(page, "Alder Labs")).toContainText("System design");
  await expect(page.locator(".stage-row")).toHaveText([/System design1/]);
  await job(page, "Alder Labs").getByRole("link", { name: /Alder Labs/ }).click();
  const path = page.getByRole("list", { name: "Path from match to offer" }).locator("li");
  await expect(path.nth(5)).toHaveText("System designnow");
  await page.getByRole("link", { name: "Practice System design" }).click();
  await expect(page).toHaveURL(new RegExp(`/position/${made.id}/practice/`));
  await page.goBack();
  await page.getByRole("link", { name: "Alder Labs page" }).click();
  await expect(page.getByRole("heading", { name: "Alder Labs", level: 1 })).toBeVisible();
});

test("filters keep company, role and status, Find openings opens, and the status history stays", async ({ page, t }) => {
  const app = await startApp(t);
  await applied(app, "Alder Labs", "Backend Engineer");
  await applied(app, "Finch Works", "Backend Engineer");
  const design = await applied(app, "Finch Works", "Product Designer");
  await position(app, { company: "Reed Health", title: "Backend Engineer" });
  await page.goto(`${app.base}/#/applications`);
  await expect(page.locator(".count b").first()).toHaveText("3");
  await page.getByLabel("Company", { exact: true }).selectOption("Finch Works");
  await expect(page.locator(".count b").first()).toHaveText("2");
  await page.getByLabel("Role", { exact: true }).selectOption("Product Designer");
  await expect(page.locator(".count b").first()).toHaveText("1");
  await expect(page.getByRole("heading", { name: /Not applied for yet/ })).toContainText("0");
  await page.getByLabel("Status", { exact: true }).selectOption("Offer");
  await expect(page.locator(".count b").first()).toHaveText("0");

  await page.getByRole("link", { name: "Find openings" }).click();
  await expect(page.getByRole("heading", { name: "Find openings", level: 1 })).toBeVisible();

  await page.goto(`${app.base}/#/position/${design.id}`);
  await page.getByRole("link", { name: "1 · Posting" }).click();
  await expect(page.getByRole("heading", { name: "Status history" })).toBeVisible();
  await expect(page.locator("ul.plain li")).toHaveText([/^Applied/, /^Interested/]);
});
