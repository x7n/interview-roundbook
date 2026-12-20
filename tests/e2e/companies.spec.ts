// Intent: a person prepares for a target company with no job, from a side menu that never lists companies;
// the menu, pages and old addresses hold at phone width and with a long company list.
import type { Page } from "@playwright/test";
import type { CompanyDetail } from "../../shared/types.ts";
import { position, saveManual, SCENE, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

// The captain's order: Openings comes right after Goal, at every width.
const PLACES = ["Goal", "Openings", "Applications", "Companies", "Question bank", "Résumé", "Workspace"];
const current = async (page: Page, name: string) => {
  await expect(menu(page).locator('[aria-current="page"]')).toHaveCount(1);
  await expect(menu(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
};
const menu = (page: Page) => page.getByRole("navigation", { name: "Roundbook" });

test("from an empty workspace a company is prepared with no job, and a question is added to two companies from the bank", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(app.base);
  await expect(page.getByRole("link", { name: "Add a company" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Find openings" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Upload a résumé" })).toBeVisible();
  await expect(menu(page).getByRole("link")).toHaveText(["Roundbook", ...PLACES]);

  await page.getByRole("link", { name: "Add a company" }).click();
  await page.getByLabel("Add a company").fill("Northwind");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
  await page.getByLabel("Culture and core values").fill("Ownership, plain writing, small teams.");
  await expect(page.getByText("Saved on this computer")).toBeVisible();

  for (const role of ["Backend Engineer", "Platform Engineer", "Product Designer"]) {
    await page.getByLabel("Add a role").fill(role);
    await page.getByRole("button", { name: "Add a role" }).click();
    await expect(page.locator(".role-row > summary", {hasText:role})).toBeVisible();
  }
  const detail = () => app.api<CompanyDetail>("GET", `/api/companies/${new URL(page.url().split("#")[1]!, app.base).pathname.split("/")[2]}`);
  expect((await detail()).processes).toHaveLength(3);

  // Two roles share one process; the third keeps its own.
  await page.locator("summary", { hasText: "Platform Engineer" }).click();
  await page.getByLabel("Make Platform Engineer share a process with").selectOption({ label: "Backend Engineer" });
  await page.getByRole("button", { name: "Share process" }).click();
  await expect(page.getByRole("alert")).toContainText("have different rounds");
  await page.getByRole("button", { name: "Keep the rounds of Platform Engineer" }).click();
  await expect(page.locator("summary", { hasText: "Platform Engineer" })).toContainText("2 roles share this process");
  await expect(page.locator(".role-row")).toHaveCount(2);

  // Prepare a behavioral question in a round; the culture text sits above the answer.
  await page.getByRole("button", { name: /Behavioral|Collaboration/ }).first().click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Write a new question" }).click();
  await page.getByLabel("Question", { exact: true }).fill("Tell me about a time you owned a hard outcome.");
  await page.getByRole("button", { name: "Add question" }).click();
  await page.getByRole("button", { name: /Tell me about a time you owned/ }).click();
  await expect(page.getByLabel("Northwind culture")).toContainText("Ownership, plain writing, small teams.");
  await page.getByRole("button", { name: "Mark practiced" }).click();
  await expect(page.getByRole("button", { name: "✓ Practiced" })).toBeVisible();

  // From the bank: one new question for an existing company and a new one.
  await app.api("POST", "/api/companies", { name: "Alder Labs" });
  await page.getByRole("link", { name: "Question bank" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("How do you size a migration?");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  await dialog.getByLabel("Find a company").fill("alder");
  await dialog.getByRole("option", { name: "Alder Labs Saved" }).click();
  await dialog.getByLabel("Find a company").fill("Finch Works");
  await dialog.getByRole("option", { name: "Use “Finch Works” as typed" }).click();
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "How do you size a migration?" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Companies that hold this question" }).getByRole("link")).toHaveText(["Alder Labs", "Finch Works"]);

  await page.getByRole("link", { name: "Companies" }).click();
  await expect(page.locator(".company-link")).toHaveCount(3);
  await page.getByLabel("Add a company").fill("northwind");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
});

test("the menu keeps seven places and no company names with 100 companies, by keyboard and at phone width", async ({ page, t }) => {
  const app = await startApp(t);
  const plain = await (async () => { await page.goto(app.base); return menu(page).innerText(); })();
  for (let i = 1; i <= 100; i++) await app.api("POST", "/api/companies", { name: `Company ${String(i).padStart(3, "0")}` });
  await page.reload();
  expect(await menu(page).innerText()).toBe(plain);
  await expect(menu(page)).not.toContainText("Company 001");

  // Keyboard: the menu is reachable and opens its places with Enter.
  await menu(page).getByRole("link", { name: "Openings" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/openings$/);
  await expect(page.getByRole("heading", { name: "Find openings", level: 1 })).toBeVisible();
  await current(page, "Openings");
  await menu(page).getByRole("link", { name: "Companies" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();
  await expect(page.locator(".company-link")).toHaveCount(100);
  await page.getByLabel("Find a company").fill("Company 042");
  await expect(page.locator(".company-link")).toHaveCount(1);
  await page.locator(".company-link").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Company 042", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "← Companies" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(menu(page).getByRole("link")).toHaveText(["Roundbook", ...PLACES]);
  await menu(page).getByRole("link", { name: "Goal", exact: true }).focus();
  for (const place of PLACES.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(menu(page).getByRole("link", { name: place, exact: true })).toBeFocused();
  }
  await menu(page).getByRole("link", { name: "Openings" }).click();
  await expect(page).toHaveURL(/#\/openings$/);
  await current(page, "Openings");
  const first = (await app.api<{ id: string; name: string }[]>("GET", "/api/companies"))[0]!;
  const pages: [string, string][] = [["today", "Goal"], ["companies", "Companies"], [`companies/${first.id}`, first.name], ["questions", "Question bank"], ["resume", "Résumé"], ["workspace", "Workspace"], ["board", "Position board"]];
  for (const [hash, heading] of pages) {
    await page.goto(`${app.base}/#/${hash}`);
    await expect(page.getByRole("heading", { name: heading, level: 1 }), `${hash} has not loaded`).toBeVisible();
    await expect(menu(page).getByRole("link")).toHaveCount(8);
    const box = (await menu(page).boundingBox())!;
    expect(box.x).toBe(0);
    expect(box.width).toBeLessThan(100);
    for (const place of PLACES) {
      const link = menu(page).getByRole("link", { name: place });
      await expect(link).toBeVisible();
      const bounds = (await link.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(box.x);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(box.x + box.width);
      expect(bounds.y).toBeGreaterThanOrEqual(box.y);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(box.y + box.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${hash} is wider than the window`).toBeLessThanOrEqual(0);
  }
});

test("existing addresses open the right page and Applications and the position board open", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const heading = (name: string) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  await page.goto(`${app.base}/#/board`);
  await heading("Position board");
  await current(page, "Applications");
  await page.goto(`${app.base}/#/applications`);
  await heading("Applications");
  await expect(menu(page).getByRole("link", { name: "Applications" })).toHaveAttribute("aria-current", "page");
  await page.goto(`${app.base}/#/openings`);
  await heading("Find openings");
  await current(page, "Openings");
  await page.goto(`${app.base}/#/position/${alder.id}`);
  await heading("Alder Labs");
  await current(page, "Applications");
  await page.goto(`${app.base}/#/questions`);
  await heading("Question bank");
  await page.goto(`${app.base}/#/workspace`);
  await expect(menu(page).getByRole("link", { name: "Workspace" })).toHaveAttribute("aria-current", "page");
  await page.goto(`${app.base}/#/resume`);
  await expect(menu(page).getByRole("link", { name: "Résumé" })).toHaveAttribute("aria-current", "page");
});

// Intent: INR-96 keeps company entry context across saved selection but resets it from the menu.
test("company entry, menu and saved opening keep their own search context", async ({ page, t }) => {
  const app = await startApp(t);
  const company = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  const saved = await saveManual(app, { company: "Alder Labs", title: "Backend Engineer" });
  await page.goto(`${app.base}/#/companies/${company.id}`);
  await page.getByRole("link", { name: "Search positions" }).click();
  await expect(page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"))).toHaveValue("Alder Labs");
  await current(page, "Openings");
  await page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input")).fill("Alder Labs edited");
  await page.getByRole("link", { name: /Backend Engineer/ }).click();
  await expect(page).toHaveURL(new RegExp(`#/openings/${saved.id}$`));
  await expect(page.getByRole("complementary", { name: "Opening details" }).getByRole("heading", { name: "Backend Engineer" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"))).toHaveValue("Alder Labs edited");
  await current(page, "Openings");
  await page.reload();
  await expect(page.getByRole("complementary", { name: "Opening details" }).getByRole("heading", { name: "Backend Engineer" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Backend Engineer/ })).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("button", { name: "My company list", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.goto(`${app.base}/#/companies/${company.id}`);
  await page.getByRole("link", { name: "Search positions" }).click();
  await expect(page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"))).toHaveValue("Alder Labs");
  await menu(page).getByRole("link", { name: "Openings" }).click();
  await expect(page.getByRole("button", { name: "My company list", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"))).toHaveCount(0);
  await page.goBack();
  await expect(page.getByRole("combobox", { name: "Company", exact: true }).and(page.locator("input"))).toHaveValue("Alder Labs");
  await current(page, "Openings");
});

test("a job's behavioral question shows the company's culture above the answer", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("PATCH", `/api/companies/${alder.companyId}`, { culture: "Customers first." });
  const round = alder.rounds.find((r) => r.stage === "behavioral")!;
  await page.goto(`${app.base}/#/position/${alder.id}/practice/${round.id}`);
  await expect(page.getByLabel("Alder Labs culture")).toContainText("Customers first.");
  const guide = (await page.getByLabel("Alder Labs culture").boundingBox())!;
  const answer = (await page.locator("main textarea").first().boundingBox())!;
  expect(guide.y + guide.height, "the culture text sits above the first answer field").toBeLessThanOrEqual(answer.y);
  const system = alder.rounds.find((r) => r.stage === "system-design")!;
  await page.goto(`${app.base}/#/position/${alder.id}/practice/${system.id}`);
  await expect(page.getByRole("heading", { name: system.questions[0]!.prompt })).toBeVisible();
  await expect(page.getByLabel("Alder Labs culture")).toHaveCount(0);
});

test("every round of a process is prepared by keyboard at phone width, and saved culture shows above the answer with no reload", async ({ page, t }) => {
  const app = await startApp(t);
  await page.setViewportSize({ width: 320, height: 800 });
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const before = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const rounds = before.processes[0]!.rounds;
  expect(rounds.length).toBeGreaterThan(2);
  const flush = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  await page.goto(`${app.base}/#/companies/${id}`);
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
  await page.getByLabel("Culture and core values").fill("Write it down before you build it.");
  await expect(page.getByText("Saved on this computer")).toBeVisible();

  for (const [index, round] of rounds.entries()) {
    const button = page.getByRole("group", { name: "Interview rounds" }).getByRole("button", { name: `${index + 1}. ${round.name}` });
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "Add a question" }).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Write a new question" }).click();
    await page.getByLabel("Question", { exact: true }).fill(`Prepared for ${round.name}`);
    await page.getByRole("button", { name: "Add question" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: new RegExp(`Prepared for ${round.name}`) })).toBeVisible();
    expect(await flush()).toBeLessThanOrEqual(0);
  }
  const after = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  expect(after.processes[0]!.rounds.map((r) => r.questions.some((q) => q.prompt === `Prepared for ${r.name}`))).toEqual(rounds.map(() => true));

  // The culture just saved reaches the guide above a behavioral answer without reloading the page.
  const behavioral = rounds.findIndex((r) => r.stage === "behavioral");
  expect(behavioral).toBeGreaterThanOrEqual(0);
  await page.getByRole("group", { name: "Interview rounds" }).getByRole("button", { name: `${behavioral + 1}. ${rounds[behavioral]!.name}` }).click();
  await page.getByRole("button", { name: /Prepared for/ }).click();
  await expect(page.getByLabel("Northwind culture")).toContainText("Write it down before you build it.");
  // A question's own note is still there after the page's data is refreshed.
  await page.getByLabel("Note for Northwind").fill("Ask about design docs.");
  await expect(page.locator("article").getByText("Saved on this computer")).toBeVisible();
  const roundButton = (i: number) => page.getByRole("group", { name: "Interview rounds" }).getByRole("button", { name: `${i + 1}. ${rounds[i]!.name}` });
  // Leaving the question and coming back, with and without leaving the page, shows the note just saved.
  await page.getByRole("button", { name: "← Back to Northwind" }).click();
  await roundButton(0).click();
  await roundButton(behavioral).click();
  await page.getByRole("button", { name: /Prepared for/ }).click();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("Ask about design docs.");
  await page.getByRole("link", { name: "Companies", exact: true }).click();
  await page.getByRole("link", { name: /Northwind/ }).click();
  await roundButton(behavioral).click();
  await page.getByRole("button", { name: /Prepared for/ }).click();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("Ask about design docs.");
});

test("a failed company link keeps the saved question, retrying adds no second one, and the bank shows company rounds and notes", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const finch = await app.api<{ id: string }>("POST", "/api/companies", { name: "Finch Works" });
  await page.goto(`${app.base}/#/questions`);
  let links = 0;
  await page.route("**/api/companies/*/questions/*", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    links += 1;
    if (links === 2) await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Linking failed." }) });
    else await route.continue();
  });
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("Describe a rollback you ran.");
  await dialog.getByLabel("Interview stage").selectOption("System design");
  await dialog.getByLabel("Find a company").fill("alder");
  await dialog.getByRole("option", { name: "Alder Labs Saved" }).click();
  await dialog.getByLabel("Find a company").fill("finch");
  await dialog.getByRole("option", { name: "Finch Works Saved" }).click();
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Linking failed.");
  // What is saved is now fixed on screen: the question's fields are locked and the linked company cannot be unticked.
  await expect(dialog.getByLabel("Question", { exact: true })).toBeDisabled();
  await expect(dialog.getByLabel("Interview stage")).toBeDisabled();
  await expect(dialog.getByText("Alder Labs (linked)")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove Alder Labs" })).toHaveCount(0);
  const mine = async () => (await app.api<{ prompt: string }[]>("GET", "/api/questions")).filter((q) => q.prompt === "Describe a rollback you ran.");
  expect(await mine()).toHaveLength(1);
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await mine()).toHaveLength(1);
  // The retry sent only the link that was missing: two on the first try, one more on the second.
  expect(links).toBe(3);
  expect((await app.api<{ heldBy: { companyId: string }[] }[]>("GET", "/api/questions")).find((q) => (q as unknown as { prompt: string }).prompt === "Describe a rollback you ran.")!.heldBy.map((h) => h.companyId).sort()).toEqual([id, finch.id].sort());

  // The bank names the company round that holds it, and keeps that company's note and mark.
  await expect(page.getByRole("heading", { name: "Describe a rollback you ran." })).toBeVisible();
  await expect(page.getByRole("list").filter({ hasText: "Backend Engineer" }).getByRole("link", { name: "Alder Labs" })).toBeVisible();
  await page.locator("summary", { hasText: "Alder Labs" }).click();
  await page.getByLabel("Note for Alder Labs").fill("Mention the feature flag.");
  await page.getByRole("button", { name: "Mark practiced" }).click();
  await expect(page.getByRole("button", { name: "✓ Practiced" })).toBeVisible();
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  expect(detail.questions.find((q) => q.prompt === "Describe a rollback you ran.")).toMatchObject({ note: "Mention the feature flag.", practicedAt: expect.any(String) });

  // Removing the link says what goes with it.
  await page.getByRole("button", { name: "Remove from Alder Labs" }).click();
  await expect(page.getByText("also deletes Alder Labs's note and practiced mark")).toBeVisible();
});

test("Goal without a saved goal shows the three newest companies with no job and links to the rest; a name with an extra space opens the company", async ({ page, t }) => {
  const app = await startApp(t);
  for (const name of ["Aster", "Birch", "Cedar", "Dune"]) await app.api("POST", "/api/companies", { name });
  await page.goto(app.base);
  await expect(page.getByRole("heading", { name: "Companies with no job yet" })).toBeVisible();
  await expect(page.locator(".company-link")).toHaveText([/^Dune/, /^Cedar/, /^Birch/]);
  await page.getByRole("link", { name: "All 4 companies" }).click();
  await page.getByLabel("Add a company").fill("  Aster  ");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Aster", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "← Companies" }).click();
  await page.getByLabel("Add a company").fill("Birch");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Birch", level: 1 })).toBeVisible();
  expect(await app.api<unknown[]>("GET", "/api/companies")).toHaveLength(4);
  await app.api("POST", "/api/companies", { name: "Blue Heron" });
  await page.getByRole("link", { name: "← Companies" }).click();
  await page.getByLabel("Add a company").fill("  blue    HERON ");
  await page.getByRole("button", { name: "Add a company" }).click();
  await expect(page.getByRole("heading", { name: "Blue Heron", level: 1 })).toBeVisible();
  expect(await app.api<unknown[]>("GET", "/api/companies")).toHaveLength(5);
});

test("companies whose names differ only by a non-ASCII capital stay separate and both can be chosen", async ({ page, t }) => {
  const app = await startApp(t);
  const upper = await app.api<{ id: string }>("POST", "/api/companies", { name: "Élan" });
  const lower = await app.api<{ id: string }>("POST", "/api/companies", { name: "élan" });
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("How do you plan a quarter?");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  // Typing a whole name picks the company the server would match, not its look-alike.
  await dialog.getByLabel("Find a company").fill("élan");
  await dialog.getByLabel("Find a company").press("Enter");
  await dialog.getByLabel("Find a company").fill("Élan");
  await dialog.getByLabel("Find a company").press("Enter");
  await expect(dialog.getByRole("button", { name: "Remove Élan", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Remove élan", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(dialog).toHaveCount(0);
  const held = (await app.api<{ prompt: string; heldBy: { companyId: string }[] }[]>("GET", "/api/questions")).find((q) => q.prompt === "How do you plan a quarter?")!;
  expect(held.heldBy.map((h) => h.companyId).sort()).toEqual([upper.id, lower.id].sort());
});

test("the bank keeps one note for a job that uses a question in two rounds, with practice marked per round", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const system = alder.rounds.find((r) => r.stage === "system-design")!;
  const other = alder.rounds.find((r) => r !== system)!;
  const question = system.questions[0]!;
  await app.api("PUT", `/api/rounds/${other.id}/questions/${encodeURIComponent(question.id)}`);
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(question.id)}`);
  await expect(page.getByRole("heading", { name: question.prompt })).toBeVisible();
  await page.locator("summary", { hasText: "Alder Labs · Backend Engineer" }).click();
  await expect(page.getByLabel("Note for Backend Engineer at Alder Labs")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Mark practiced" })).toHaveCount(2);
  await page.getByLabel("Note for Backend Engineer at Alder Labs").fill("One note per job.");
  await page.getByRole("button", { name: "Mark practiced" }).first().click();
  await expect(page.getByRole("button", { name: "✓ Practiced" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Mark practiced" })).toHaveCount(1);
  const saved = await app.api<{ rounds: { id: string; questions: { id: string; practicedAt: string | null }[] }[] }>("GET", `/api/positions/${alder.id}`);
  expect(saved.rounds.filter((r) => r.questions.some((q) => q.id === question.id && q.practicedAt)).length).toBe(1);
  await page.reload();
  await page.locator("summary", { hasText: "Alder Labs · Backend Engineer" }).click();
  await expect(page.getByLabel("Note for Backend Engineer at Alder Labs")).toHaveValue("One note per job.");
  for (const r of [system, other]) {
    await page.goto(`${app.base}/#/position/${alder.id}/practice/${r.id}/${encodeURIComponent(question.id)}`);
    await expect(page.getByRole("heading", { name: question.prompt })).toBeVisible();
    await expect(page.getByLabel("Note for Alder Labs")).toHaveValue("One note per job.");
  }
});

test("a company note reopened while its refresh is still pending shows the saved text", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const rounds = detail.processes[0]!.rounds;
  const own = await app.api<{ id: string }>("POST", "/api/questions", { prompt: "Walk me through a launch.", stages: [rounds[0]!.stage], roles: [], topics: [] });
  await app.api("PUT", `/api/process-rounds/${rounds[0]!.id}/questions/${encodeURIComponent(own.id)}`);
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toBeVisible();
  // Hold the page's refresh back so the question is reopened with the older note.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/api/companies/${id}`, async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  await page.getByLabel("Note for Northwind").fill("Name the metric.");
  await expect(page.locator("article").getByText("Saved on this computer")).toBeVisible();
  await page.getByRole("button", { name: "← Back to Northwind" }).click();
  await page.getByRole("button", { name: `2. ${rounds[1]!.name}` }).click();
  await page.getByRole("button", { name: `1. ${rounds[0]!.name}` }).click();
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("Name the metric.");
  release();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("Name the metric.");
});

test("culture saved on the page reaches the behavioral guide at once, with nothing else changed", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const round = detail.processes[0]!.rounds.find((r) => r.stage === "behavioral")!;
  const own = await app.api<{ id: string }>("POST", "/api/questions", { prompt: "Describe a conflict.", stages: ["behavioral"], roles: [], topics: [] });
  await app.api("PUT", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(own.id)}`);
  await page.goto(`${app.base}/#/companies/${id}`);
  await expect(page.getByRole("heading", { name: "Northwind", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`${detail.processes[0]!.rounds.indexOf(round) + 1}\\. ${round.name}`) }).click();
  await page.getByLabel("Culture and core values").fill("Disagree and commit.");
  await expect(page.getByText("Saved on this computer").first()).toBeVisible();
  await page.getByRole("button", { name: /Describe a conflict/ }).click();
  await expect(page.getByLabel("Northwind culture")).toContainText("Disagree and commit.");
  const guide = (await page.getByLabel("Northwind culture").boundingBox())!;
  const answer = (await page.getByLabel("Your answer").boundingBox())!;
  expect(guide.y + guide.height, "the culture text sits above the answer on the company page").toBeLessThanOrEqual(answer.y);
});

test("an older page refresh that arrives after a newer one does not replace the saved note", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await northwind(app);
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toBeVisible();
  // The first refresh reads the server, then waits; the second one finishes before it is let go.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let reads = 0;
  let done = () => {};
  const fulfilled = new Promise<void>((resolve) => { done = resolve; });
  let older = () => {};
  const olderRead = new Promise<void>((resolve) => { older = resolve; });
  await page.route(`**/api/companies/${id}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    reads += 1;
    if (reads !== 1) return route.continue();
    const response = await route.fetch();
    older();
    await held;
    await route.fulfill({ response });
    done();
  });
  const note = page.getByLabel("Note for Northwind");
  await note.fill("first draft");
  await olderRead;
  await note.fill("second draft");
  await expect(page.locator("article").getByText("Saved on this computer")).toBeVisible();
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
  release();
  await fulfilled;
  // Give the late answer time to be read and drawn, then check what the editor shows.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 500)));
  await expect(note).toHaveValue("second draft");
  await page.reload();
  await expect(note).toHaveValue("second draft");
});

test("a long company name and the removal prompt fit a 320 px bank page", async ({ page, t }) => {
  const app = await startApp(t);
  await page.setViewportSize({ width: 320, height: 800 });
  const names = ["The Extraordinarily Long Named Interview Preparation Company Incorporated", "Second Remarkably Lengthy Company Name Holdings", "Third Company", "Fourth Company"];
  const ids: string[] = [];
  for (const name of names) ids.push((await app.api<{ id: string }>("POST", "/api/companies", { name })).id);
  const own = await app.api<{ id: string }>("POST", "/api/questions", { prompt: "Tell me about a launch.", stages: ["behavioral"], roles: [], topics: [] });
  for (const id of ids) await app.api("PUT", `/api/companies/${id}/questions/${encodeURIComponent(own.id)}`);
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(own.id)}`);
  await expect(page.getByRole("heading", { name: "Tell me about a launch." })).toBeVisible();
  await expect(page.getByRole("button", { name: /and 1 more/ })).toBeVisible();
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: /and 1 more/ }).click();
  await page.getByRole("button", { name: `Remove from ${names[0]}` }).click();
  await expect(page.getByText(/also deletes|This also deletes/)).toBeVisible();
  expect(await over()).toBeLessThanOrEqual(0);
});

async function northwind(app: Awaited<ReturnType<typeof startApp>>) {
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const rounds = detail.processes[0]!.rounds;
  const own = await app.api<{ id: string }>("POST", "/api/questions", { prompt: "Walk me through a launch.", stages: [rounds[0]!.stage], roles: [], topics: [] });
  await app.api("PUT", `/api/process-rounds/${rounds[0]!.id}/questions/${encodeURIComponent(own.id)}`);
  return { id, rounds, question: own.id };
}

test("edits made while the first save is held, across a round switch, end as the newest text after a reload", async ({ page, t }) => {
  const app = await startApp(t);
  const { id, rounds } = await northwind(app);
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toBeVisible();
  // Hold the first save of the note on its way to the server.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let puts = 0;
  const first = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/note"));
  await page.route("**/api/companies/*/questions/*/note", async (route) => {
    puts += 1;
    if (puts === 1) await held;
    await route.continue();
  });
  const note = page.getByLabel("Note for Northwind");
  await note.fill("one");
  await first;
  await note.fill("two");
  await page.getByRole("button", { name: "← Back to Northwind" }).click();
  await page.getByRole("button", { name: `2. ${rounds[1]!.name}` }).click();
  await page.getByRole("button", { name: `1. ${rounds[0]!.name}` }).click();
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  // Reads wait for saves on their way, so the reopened editor appears once the held save ends.
  release();
  await expect(note).toHaveValue("two");
  await note.fill("three");
  await expect(page.locator("article").getByText("Saved on this computer")).toBeVisible();
  const saved = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  expect(JSON.stringify(saved)).toContain("three");
  expect(JSON.stringify(saved)).not.toContain('"note":"two"');
  await page.reload();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("three");
});

test("a note removed with its company link does not come back when the link is added again", async ({ page, t }) => {
  const app = await startApp(t);
  const { id, rounds, question } = await northwind(app);
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toBeVisible();
  // Hold the page's refresh so the remembered text is still waiting for the server when the link is removed.
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`**/api/companies/${id}`, async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  await page.getByLabel("Note for Northwind").fill("Name the metric.");
  await expect(page.locator("article").getByText("Saved on this computer")).toBeVisible();
  await page.getByRole("button", { name: "Remove from Northwind" }).click();
  await page.getByRole("group").getByRole("button", { name: "Remove from Northwind" }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toHaveCount(0);
  release();
  await app.api("PUT", `/api/companies/${id}/questions/${encodeURIComponent(question)}`);
  await app.api("PUT", `/api/process-rounds/${rounds[0]!.id}/questions/${encodeURIComponent(question)}`);
  await page.goto(`${app.base}/#/questions`);
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: /Walk me through a launch/ }).click();
  await expect(page.getByRole("heading", { name: "Walk me through a launch." })).toBeVisible();
  await expect(page.getByLabel("Note for Northwind")).toHaveValue("");
});

test("a save still on its way finishes before a backup is restored, so the backup's value is what remains", async ({ page, t }) => {
  const app = await startApp(t);
  const first = (await app.api<{ id: string }[]>("GET", "/api/questions"))[0]!.id;
  const answer = `/api/questions/${encodeURIComponent(first)}/answer`;
  await app.api("PUT", answer, { body: "older" });
  const backup = Buffer.from(await (await fetch(`${app.base}/api/backup`)).arrayBuffer());
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(first)}`);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const order: string[] = [];
  let restoreSent = () => {};
  const restoring = new Promise<void>((resolve) => { restoreSent = resolve; });
  const putSeen = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/answer"));
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() === "PUT" && request.url().endsWith("/answer")) { await held; order.push("answer"); }
    if (request.url().endsWith("/api/restore")) { order.push("restore"); restoreSent(); }
    await route.continue();
  });
  await page.getByLabel("Your answer").fill("newer");
  await putSeen;
  await page.getByRole("link", { name: "Workspace" }).click();
  await page.getByLabel("Backup file").setInputFiles({ name: "kept.roundbook-backup", mimeType: "application/octet-stream", buffer: backup });
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  // The restore may only start after the held save ends; wait a bounded time to see whether it starts early.
  await Promise.race([restoring, new Promise((resolve) => setTimeout(resolve, 1500))]);
  release();
  await expect(page.getByText(/^Restored\. Your earlier work is kept as /)).toBeVisible();
  expect(order).toEqual(["answer", "restore"]);
  expect((await app.api<{ answer: string }>("GET", `/api/questions/${encodeURIComponent(first)}`)).answer).toBe("older");
});

test("while a question or a link is being saved, its fields and the company picker cannot be changed", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("POST", "/api/companies", { name: "Finch Works" });
  await page.goto(`${app.base}/#/questions`);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const posted = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/questions"));
  await page.route("**/api/questions", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Question", { exact: true }).fill("Describe a rollback you ran.");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  await dialog.getByLabel("Find a company").fill("alder");
  await dialog.getByRole("option", { name: "Alder Labs Saved" }).click();
  await dialog.getByRole("button", { name: "Add question" }).click();
  await posted;
  await expect(dialog.getByLabel("Question", { exact: true })).toBeDisabled();
  await expect(dialog.getByLabel("Interview stage")).toBeDisabled();
  await expect(dialog.getByLabel("Find a company")).toBeDisabled();
  release();
  await expect(dialog).toHaveCount(0);

  // The bank's own Link button freezes its picker the same way.
  let linked = () => {};
  const linkHeld = new Promise<void>((resolve) => { linked = resolve; });
  const put = page.waitForRequest((r) => r.method() === "PUT" && /\/api\/companies\/[^/]+\/questions\//.test(r.url()));
  await page.route("**/api/companies/*/questions/*", async (route) => {
    if (route.request().method() === "PUT") await linkHeld;
    await route.continue();
  });
  const picker = page.getByRole("group", { name: "Add companies" }).getByLabel("Find a company");
  await picker.fill("finch");
  await page.getByRole("option", { name: "Finch Works Saved" }).click();
  await page.getByRole("button", { name: /^Link to 1 company/ }).click();
  await put;
  await expect(picker).toBeDisabled();
  linked();
  await expect(page.getByRole("list", { name: "Companies that hold this question" }).getByRole("link", { name: "Finch Works" })).toBeVisible();
});

test("a company with no job keeps its question findable in the bank, its answer and diagram match job practice, and Goal without a saved goal leaves out a newer company with a job", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api<{ id: string }>("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const detail = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const design = detail.processes[0]!.rounds.find((r) => r.stage === "system-design")!;
  const own = await app.api<{ id: string }>("POST", "/api/questions", { prompt: "Design a rate limiter.", stages: ["system-design"], roles: [], topics: [] });
  const qid = encodeURIComponent(own.id);
  await app.api("PUT", `/api/process-rounds/${design.id}/questions/${qid}`);
  await app.api("PUT", `/api/questions/${qid}/answer`, { body: "Token bucket per key." });
  await app.api("PUT", `/api/questions/${qid}/diagram`, SCENE);
  // Created after Northwind, and it has a job.
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const round = alder.rounds.find((r) => r.stage === "system-design")!;
  await app.api("PUT", `/api/rounds/${round.id}/questions/${qid}`);

  await page.goto(app.base);
  await expect(page.getByRole("heading", { name: "Companies with no job yet" })).toBeVisible();
  const noJob = page.getByRole("heading", { name: "Companies with no job yet" }).locator("xpath=following-sibling::ul[1]").getByRole("listitem");
  await expect(noJob).toHaveText([/^Northwind/]);

  const loaded: number[] = [];
  page.on("response", (r) => { if (r.request().method() === "GET" && decodeURIComponent(r.url()).endsWith(`/api/questions/${own.id}/diagram`)) loaded.push(r.status()); });
  const diagramLoaded = async (from: number) => { await expect.poll(() => loaded.length).toBeGreaterThan(from); expect(loaded.slice(from).every((status) => status === 200)).toBe(true); };
  // Bank: the Company filter lists the question for a company that has no job.
  let from = loaded.length;
  await page.goto(`${app.base}/#/questions`);
  await page.getByLabel("Company", { exact: true }).selectOption({ label: "Northwind" });
  await page.getByRole("button", { name: /System Design/ }).click();
  const row = page.getByRole("link", { name: /Design a rate limiter\./ });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByLabel("Your earlier answer")).toHaveValue("Token bucket per key.");
  await expect(page.getByLabel("Architecture diagram")).toBeVisible();
  await diagramLoaded(from);
  // Company prep and job practice open the same saved answer and diagram.
  from = loaded.length;
  await page.goto(`${app.base}/#/companies/${id}`);
  await page.getByRole("button", { name: `${detail.processes[0]!.rounds.indexOf(design) + 1}. ${design.name}` }).click();
  await page.getByRole("button", {name:/Design a rate limiter/}).click();
  await expect(page.getByLabel("Your earlier answer")).toHaveValue("Token bucket per key.");
  await expect(page.getByLabel("Architecture diagram")).toBeVisible();
  await diagramLoaded(from);
  from = loaded.length;
  await page.goto(`${app.base}/#/position/${alder.id}/practice/${round.id}/${qid}`);
  await expect(page.getByLabel("Your earlier answer")).toHaveValue("Token bucket per key.");
  await expect(page.getByLabel("Architecture diagram")).toBeVisible();
  await diagramLoaded(from);
});

test("a long profile name wraps inside the phone menu rail instead of being clipped", async ({ page, t }) => {
  const app = await startApp(t, { profile: "p".repeat(40) });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${app.base}/#/today`);
  await expect(page.getByRole("heading", { name: "Goal", level: 1 })).toBeVisible();
  // The profile name loads separately from the page, so wait for it before measuring the rail.
  await expect(menu(page).getByRole("link", { name: /^Workspace/ })).toContainText("p".repeat(40));
  const rail = await menu(page).evaluate((nav) => ({
    clipped: [nav, ...nav.querySelectorAll("a.place, a.place span")].filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent?.trim().slice(0, 20)),
  }));
  expect(rail.clipped, "menu parts wider than their box").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});

test("Delete company and Remove role say when a position is a target of the saved goal", async ({ page, t }) => {
  const app = await startApp(t);
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");
  const QUESTION = "design-webhook-delivery";
  const { id } = await app.api("POST", "/api/companies", { name: "Northwind" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Product Designer" });
  await app.api("PUT", `/api/companies/${id}/questions/${QUESTION}`);
  await app.api("PUT", `/api/companies/${id}/questions/${QUESTION}/note`, { body: "Ask about the retry budget" });
  await app.api("PUT", "/api/goal", { timing: "start", startBy: day(90), targets: [{ company: "Northwind", role: "Backend Engineer" }] });

  await page.goto(`${app.base}/#/companies/${id}`);
  // Each role's process panel starts closed and only an open panel shows its Remove role button.
  const panel = (role: string) => page.locator("details.role-row", { has: page.locator("summary", { hasText: role }) });
  // The confirmation is found by its own prompt, since the panel's group of interview rounds is also a group.
  const confirmation = (role: string) => page.getByRole("group", { name: new RegExp(`^Remove ${role}\\?`) });
  const asking = async (role: string) => {
    if (!(await panel(role).getByRole("button", { name: "Remove role" }).isVisible())) await panel(role).locator(":scope > summary").click();
    await panel(role).getByRole("button", { name: "Remove role" }).click();
  };

  await asking("Backend Engineer");
  await expect(confirmation("Backend Engineer")).toContainText("It is also a target of your goal, so this removes that target.");
  await confirmation("Backend Engineer").getByRole("button", { name: "Keep" }).click();

  await asking("Product Designer");
  await expect(confirmation("Product Designer")).toContainText("If it became a target of your goal in another window");
  await expect(confirmation("Product Designer")).not.toContainText("It is also a target");
  await confirmation("Product Designer").getByRole("button", { name: "Keep" }).click();

  await page.getByRole("button", { name: "Delete company" }).click();
  await expect(page.getByRole("group", { name: /^This deletes the culture text/ })).toContainText("It also removes its positions from your goal.");
  await page.getByRole("group", { name: /^This deletes the culture text/ }).getByRole("button", { name: "Keep" }).click();

  // Opening Product Designer's panel closed Backend Engineer's, so open it again before accepting.
  await asking("Backend Engineer");
  await expect(confirmation("Backend Engineer")).toContainText("It is also a target of your goal");
  await confirmation("Backend Engineer").getByRole("button", { name: "Remove role" }).click();
  await expect(panel("Backend Engineer")).toHaveCount(0);
  expect((await app.api<{ goal: { targets: unknown[] } }>("GET", "/api/goal")).goal.targets).toEqual([]);
  const company = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  expect(company.name).toBe("Northwind");
  expect(company.roles.map((r) => r.name)).toEqual(["Product Designer"]);
  expect(company.questions.map((q) => [q.id, q.note])).toEqual([[QUESTION, "Ask about the retry budget"]]);
});
