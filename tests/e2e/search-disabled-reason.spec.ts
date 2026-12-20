// Intent: issue #35 (INR-103) explains beside a disabled Search why it is off, without changing when it is off.
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";
import type { Page } from "@playwright/test";

const company = (page: Page) => page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"));
const search = (page: Page) => page.getByRole("button", { name: "Search", exact: true });
const why = (page: Page) => page.locator("#search-why");
const MISSING_ROLE = "Enter a role or keyword, or tick Any role.";

test("a connected board without a role explains the missing role from both entry points, then clears", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("POST", "/api/sources", { url: "https://job-boards.greenhouse.io/alderlabs" });
  const alder = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  const list = await app.api<any[]>("GET", "/api/search/companies");
  await app.api("PUT", "/api/search/companies", { companies: [...list, { id: "alder", name: "Alder Labs", sourceId: "greenhouse:alderlabs", careersUrl: "https://job-boards.greenhouse.io/alderlabs" }] });

  await page.goto(`${app.base}/#/companies/${alder.id}`);
  await page.getByRole("link", { name: "Search positions" }).click();
  await expect(company(page)).toHaveValue("Alder Labs");
  await expect(search(page)).toBeDisabled();
  await expect(why(page)).toContainText(MISSING_ROLE);
  await expect(why(page)).not.toContainText("connected employer board");
  await expect(search(page)).toHaveAccessibleDescription(/Enter a role or keyword/);
  await page.getByRole("combobox", { name: "Role", exact: true }).fill("Backend Engineer");
  await expect(search(page)).toBeEnabled();
  await expect(why(page)).toHaveCount(0);
  await page.getByRole("combobox", { name: "Role", exact: true }).fill("");
  await expect(why(page)).toContainText(MISSING_ROLE);
  await page.getByRole("checkbox", { name: "Any role" }).check();
  await expect(search(page)).toBeEnabled();
  await expect(why(page)).toHaveCount(0);
  await expect(company(page)).toBeEditable();

  await page.goto(`${app.base}/#/openings`);
  await page.getByRole("button", { name: "One company" }).click();
  await company(page).fill("Alder Labs");
  await expect(search(page)).toBeDisabled();
  await expect(why(page)).toContainText(MISSING_ROLE);
  await page.getByLabel("Keywords").fill("api");
  await expect(search(page)).toBeEnabled();
  await expect(why(page)).toHaveCount(0);
});

test("a company without a connected board names the missing board and stays editable, from both entry points", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("POST", "/api/sources", { url: "https://job-boards.greenhouse.io/alderlabs" });
  const north = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });

  await page.goto(`${app.base}/#/companies/${north.id}`);
  await page.getByRole("link", { name: "Search positions" }).click();
  await page.getByRole("checkbox", { name: "Any role" }).check();
  await expect(search(page)).toBeDisabled();
  await expect(why(page)).toContainText("no connected employer board");
  await expect(why(page)).not.toContainText(MISSING_ROLE);
  await expect(company(page)).toBeEditable();
  await company(page).fill("Alder Labs");
  await expect(search(page)).toBeEnabled();
  await expect(why(page)).toHaveCount(0);

  await page.goto(`${app.base}/#/openings`);
  await page.getByRole("button", { name: "One company" }).click();
  await company(page).fill("Northwind");
  await page.getByRole("checkbox", { name: "Any role" }).check();
  await expect(search(page)).toBeDisabled();
  await expect(why(page)).toContainText("no connected employer board");
  await page.getByRole("checkbox", { name: "Any role" }).uncheck();
  await page.getByRole("combobox", { name: "Role", exact: true }).fill("x");
  await expect(why(page)).toContainText("no connected employer board");
});

test("with neither a role nor a board, both reasons are listed", async ({ page, t }) => {
  const app = await startApp(t);
  const north = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await page.goto(`${app.base}/#/companies/${north.id}`);
  await page.getByRole("link", { name: "Search positions" }).click();
  await expect(search(page)).toBeDisabled();
  await expect(why(page).getByRole("listitem")).toHaveCount(2);
});
