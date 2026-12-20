import type { CompanyDetail, GoalDetail } from "../../shared/types.ts";
import employers from "../../server/discovery/employers.json" with { type: "json" };
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

// Intent: INR-60 selects the board seed plus eight independently sourced employer names.
test("the approved starter names are available without creating companies", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await expect(input).toBeVisible();
  for (const name of [...employers.map((employer) => employer.name), "Google", "Microsoft", "Apple", "Amazon", "Meta", "NVIDIA", "Salesforce", "Oracle"]) {
    await input.fill(name);
    await expect(page.getByRole("option", { name: `${name} Suggested`, exact: true })).toBeVisible();
  }
  expect(await app.api("GET", "/api/companies")).toEqual([]);
});

// Intent: INR-60's approved picker keeps company choices local until an explicit save and reuses saved IDs.
test("company suggestions stay local across Companies, Goal and question linking", async ({ page, t }) => {
  const app = await startApp(t);
  const saved = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Anthropic", culture: "Write decisions down." });
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await expect(input).toBeVisible();
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.method()} ${new URL(request.url()).pathname}`));
  await input.fill("an");
  await expect(page.getByRole("option", { name: "Anthropic Saved" })).toBeVisible();
  await input.press("ArrowDown");
  await expect(input).toHaveAttribute("aria-activedescendant", /.+/);
  await input.press("Enter");
  await expect(input).toHaveValue("Anthropic");
  expect(requests).toEqual([]);
  expect((await app.api<CompanyDetail[]>("GET", "/api/companies")).map((company) => company.id)).toEqual([saved.id]);
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Anthropic", level: 1 })).toBeVisible();
  expect(page.url()).toContain(saved.id);

  await page.goto(`${app.base}/#/goal`);
  const target = page.getByRole("group", { name: "Target companies" });
  const goalInput = target.getByLabel("Find a company");
  await goalInput.fill("anthropic");
  await expect(target.getByRole("option", { name: "Anthropic Saved" })).toBeVisible();
  requests.length = 0;
  await goalInput.fill("anthrop");
  await target.getByRole("option", { name: "Anthropic Saved" }).click();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Backend Engineer", exact: true }).click();
  await page.getByRole("button", { name: "Save goal" }).click();
  await expect(page.getByRole("heading", { name: "Target companies" })).toBeVisible();
  const goal = (await app.api<{ goal: GoalDetail }>("GET", "/api/goal")).goal;
  expect(goal.targets[0]!.companyId).toBe(saved.id);

  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("How would you investigate a slow checkout service?");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  await dialog.getByLabel("Find a company").fill("anthropic");
  await expect(dialog.getByRole("option", { name: "Anthropic Saved" })).toBeVisible();
  requests.length = 0;
  await dialog.getByLabel("Find a company").fill("anthrop");
  await dialog.getByRole("option", { name: "Anthropic Saved" }).click();
  expect(requests).toEqual([]);
  await dialog.getByRole("button", { name: "Add question", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How would you investigate a slow checkout service?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Companies that hold this question" }).getByRole("link", { name: "Anthropic" })).toBeVisible();
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${saved.id}`);
  expect(detail.culture).toBe("Write decisions down.");
  expect(detail.questions.some((question) => question.prompt === "How would you investigate a slow checkout service?")).toBe(true);
  const linkPicker = page.getByRole("group", { name: "Add companies" });
  const linkInput = linkPicker.getByLabel("Find a company");
  await linkInput.fill("google");
  await expect(linkPicker.getByRole("option", { name: "Google Suggested" })).toBeVisible();
  requests.length = 0;
  await linkInput.fill("goog");
  await linkPicker.getByRole("option", { name: "Google Suggested" }).click();
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: /^Link to 1 company/ }).click();
  await expect(page.getByRole("list", { name: "Companies that hold this question" }).getByRole("link", { name: "Google" })).toBeVisible();
});

test("new directory suggestions and saved aliases select locally", async ({ page, t }) => {
  const app = await startApp(t);
  const saved = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Facebook" });
  await page.goto(`${app.base}/#/companies`);
  const input = page.getByRole("combobox", { name: "Add a company" });
  await input.fill("Advanced Micro Devices");
  await page.getByRole("option", { name: "AMD Suggested", exact: true }).click();
  await expect(input).toHaveValue("AMD");
  await input.fill("meta");
  await page.getByRole("option", { name: "Facebook Saved" }).click();
  await page.getByRole("button", { name: "Add a company", exact: true }).click();
  await expect(page).toHaveURL(`${app.base}/#/companies/${saved.id}`);
  expect((await app.api<CompanyDetail[]>("GET", "/api/companies")).map(({ id }) => id)).toEqual([saved.id]);
});
