// Intent: INR-40 keeps list membership separate and manual previews temporary.
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("remove a board and preview pasted text without saving", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/openings`);
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeDisabled();
  await page.getByLabel("Any role", { exact: true }).check();
  await expect(page.getByRole("button", { name: "Search", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: /My company list ·/ }).click();
  const list = page.getByRole("dialog", { name: "My company list" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await expect(list.locator('#suggested-search-companies option[value="AMD"]')).toHaveCount(1);
  await expect(list.locator('#suggested-search-companies option[value="Stripe"]')).toHaveCount(0);
  const stripe = list.locator('li:has(> span:text-is("Stripe"))');
  await stripe.getByRole("button", { name: "Remove from list" }).click();
  await expect(stripe).toHaveCount(0);
  await list.getByRole("button", { name: "Close" }).click();
  await page.reload();
  const entries = await app.api<any[]>("GET", "/api/search/companies");
  expect(entries.some((entry) => entry.name === "Stripe")).toBe(false);
  await page.getByRole("button", { name: "Add an opening" }).click();
  const dialog = page.getByRole("dialog", { name: "Add an opening" });
  await dialog.getByRole("button", { name: "Paste the text" }).click();
  await dialog.getByLabel("Company").fill("Harbor Data");
  await dialog.getByLabel("Job title").fill("Platform Engineer");
  await dialog.getByLabel("Description").fill("Keep the platform running.");
  await dialog.getByRole("button", { name: "Preview opening" }).click();
  await expect(dialog.getByText("Pasted text · unverified")).toBeVisible();
  expect(await app.api("GET", "/api/postings")).toEqual([]);
  expect(await app.api("GET", "/api/companies")).toEqual([]);
});


test("connect a supported company board from the search list", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/openings`);
  await page.getByRole("button", { name: /My company list ·/ }).click();
  const list = page.getByRole("dialog", { name: "My company list" });
  await list.getByLabel("Company name").fill("Alder Labs");
  await list.getByLabel("Official careers address (optional)").fill("https://job-boards.greenhouse.io/alderlabs");
  await list.getByRole("button", { name: "Add to list" }).click();
  const entry = list.locator('li:has(> span:text-is("Alder Labs"))');
  await expect(entry.getByRole("button", { name: "Connect board for Alder Labs" })).toBeVisible();
  await entry.getByRole("button", { name: "Connect board for Alder Labs" }).click();
  await expect(entry.getByLabel("Board for Alder Labs")).toHaveValue("greenhouse:alderlabs");
  expect((await app.api<any[]>("GET", "/api/search/companies")).find((item) => item.name === "Alder Labs").sourceId).toBe("greenhouse:alderlabs");
  expect(await app.api("GET", "/api/companies")).toEqual([]);
});
