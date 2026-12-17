// Intent: INR-40 searches only the chosen company and saves a result only on request.
import { greenhouseJob } from "../fixtures/postings.ts";
import { recordedWeb, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("company search previews before saving", async ({ page, t }) => {
  const address = "https://boards-api.greenhouse.io/v1/boards/stripe/jobs";
  const web = recordedWeb({ [address]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) } });
  const app = await startApp(t, { transport: web.transport });
  await page.goto(`${app.base}/#/openings/target?company=Stripe&role=Backend%20Engineer`);
  await expect(page.getByRole("button", { name: "One company" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText(/Stripe · 1 checked/)).toBeVisible();
  await expect(page.getByText("Senior Backend Engineer").first()).toBeVisible();
  expect(web.requests.filter((r) => !r.url.endsWith("/robots.txt")).map((r) => r.url)).toEqual([address]);
  expect(await app.api("GET", "/api/postings")).toEqual([]);
  web.set(address, { status: 503, body: "" });
  await page.getByRole("button", { name: "Check source again" }).click();
  await expect(page.getByText(/cached, unverified/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "Select Senior Backend Engineer, Alder Labs" })).toBeDisabled();
  web.set(address, { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) });
  await page.getByRole("button", { name: "Check source again" }).click();
  await page.getByRole("checkbox", { name: "Select Senior Backend Engineer, Alder Labs" }).check();
  await page.getByRole("button", { name: "Save selected for later" }).click();
  await expect.poll(async () => (await app.api<any[]>("GET", "/api/postings")).length).toBe(1);
  web.set(address, { status: 503, body: "" });
  await page.getByRole("button", { name: "Check source again" }).click();
  await expect(page.getByLabel("Opening details").getByText("Unverified", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("verified requisitions group while same-title roles with different requisitions stay separate", async ({ page, t }) => {
  const address = "https://boards-api.greenhouse.io/v1/boards/stripe/jobs";
  const original = { ...greenhouseJob, company_name: "Stripe" };
  const alternate = { ...original, id: 8955474003, absolute_url: "https://job-boards.greenhouse.io/stripe/jobs/8955474003" };
  const separate = { ...original, id: 8955474004, requisition_id: "7469", absolute_url: "https://job-boards.greenhouse.io/stripe/jobs/8955474004" };
  const web = recordedWeb({ [address]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [original, alternate, separate] }) } });
  const app = await startApp(t, { transport: web.transport });
  await page.goto(`${app.base}/#/openings/target?company=Stripe&role=Backend%20Engineer`);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const choices = page.getByRole("checkbox", { name: "Select Senior Backend Engineer, Stripe" });
  await expect(choices).toHaveCount(2);
  expect(await app.api("GET", "/api/postings")).toEqual([]);
  await choices.first().check();
  await choices.last().check();
  await page.getByRole("button", { name: "Save selected for later" }).click();
  await expect.poll(async () => (await app.api<any[]>("GET", "/api/postings")).length).toBe(2);
  const saved = await app.api<any[]>("GET", "/api/postings");
  const details = await Promise.all(saved.map((posting) => app.api<any>("GET", `/api/postings/${posting.id}`)));
  expect(details.map((posting) => posting.sourceReferences.length).sort()).toEqual([1, 2]);
});
