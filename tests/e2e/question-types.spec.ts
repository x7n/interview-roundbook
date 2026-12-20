// Intent: INR-119 browses one question type at a time and keeps edits and result context while navigating.
import type { QuestionDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 800 }]) {
  test(`type browsing and answer navigation at ${viewport.width}px`, async ({ page, t }) => {
    const app = await startApp(t);
    const first = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Explain a retry incident", stages: ["behavioral"], type: "behavioral" });
    await app.api("POST", "/api/questions", { prompt: "Describe retry feedback", stages: ["behavioral"], type: "behavioral" });
    await app.api("POST", "/api/questions", { prompt: "Implement retry backoff", stages: ["take-home"], type: "coding" });
    await page.setViewportSize(viewport);
    await page.goto(`${app.base}/#/questions`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width > 800) {
      await expect(page.getByRole("group", { name: "Question types" })).toBeVisible();
      await expect(page.getByRole("button", { name: /All questions/ })).toHaveCount(0);
    } else {
      await expect(page.getByLabel("Question type", { exact: true })).toHaveValue("behavioral");
      await expect(page.getByLabel("Question type", { exact: true }).locator('option[value="all"]')).toHaveCount(0);
    }
    await expect(page.getByRole("link", { name: /Implement retry backoff/ })).toHaveCount(0);
    await page.getByLabel("Search", { exact: true }).fill("retry");
    const codingRow = page.getByRole("link", { name: /Implement retry backoff/ });
    await expect(codingRow.locator(".bank-type-badge")).toHaveText("Coding");
    await expect(codingRow).toContainText("Stage: Take-home");
    await page.getByRole("button", { name: "Search Behavioral" }).click();
    await expect(codingRow).toHaveCount(0);
    await expect(page.locator(".bank-type-badge")).toHaveCount(0);
    const row = page.getByRole("link", { name: /Explain a retry incident/ });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Explain a retry incident" })).toBeFocused();
    await expect(page.locator(".bank-list")).toHaveCount(0);
    await page.getByLabel("Your answer").fill("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(page.getByLabel("Your answer")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Back to questions" }).click();
    await expect(row).toBeFocused();
    await expect(page.getByLabel("Search", { exact: true })).toHaveValue("retry");
    await expect(page.getByText("Searching Behavioral.")).toBeVisible();
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(first.id)}`);
    await page.reload();
    await expect(page.getByLabel("Your answer")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await page.getByRole("button", { name: "Edit type" }).click();
    await page.getByLabel("Question type", { exact: true }).selectOption("coding");
    await page.getByRole("button", { name: "Save type" }).click();
    await expect(page.getByLabel("Solution notes")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    await expect(page.getByText("Type: Coding · Interview stage: Behavioral")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Solution notes")).toHaveValue("I traced the duplicate and fixed the retry policy.");
    expect((await app.api<QuestionDetail>("GET", `/api/questions/${encodeURIComponent(first.id)}`)).stages).toEqual(["behavioral"]);
  });
}

test("company, role, stage and origin filters stay together when returning to search results", async ({ page, t }) => {
  const app = await startApp(t);
  const company = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Explain retry ownership", stages: ["behavioral"], roles: ["Backend Engineer"], type: "behavioral" });
  await app.api("POST", "/api/questions", { prompt: "Explain retry failures", stages: ["behavioral"], roles: ["Backend Engineer"], type: "behavioral" });
  await app.api("PUT", `/api/companies/${company.id}/questions/${encodeURIComponent(question.id)}`);
  await page.goto(`${app.base}/#/questions`);
  await page.getByLabel("Search", { exact: true }).fill("retry");
  await page.getByLabel("Company", { exact: true }).selectOption({ label: "Alder Labs" });
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Backend Engineer" });
  await page.getByLabel("Interview stage").selectOption("behavioral");
  await page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" }).click();
  const row = page.getByRole("link", { name: /Explain retry ownership/ });
  await expect(page.locator(".bank-list li")).toHaveCount(1);
  await row.click();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(row).toBeFocused();
  await expect(page.getByLabel("Company", { exact: true })).toHaveValue("Alder Labs");
  await expect(page.getByLabel("Role", { exact: true })).toHaveValue("Backend Engineer");
  await expect(page.getByLabel("Interview stage")).toHaveValue("behavioral");
  await expect(page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Search", { exact: true })).toHaveValue("retry");
});

for (const width of [1440, 390]) {
  test(`empty results recover by pointer and keyboard at ${width}px`, async ({ page, t }) => {
    const app = await startApp(t);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`${app.base}/#/questions`);
    const search = page.getByLabel("Search", { exact: true });
    await search.fill("a question that does not exist");
    const clear = page.getByRole("button", { name: "Clear search and filters" });
    await clear.click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await search.fill("a question that does not exist");
    await clear.focus();
    await page.keyboard.press("Enter");
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(page.getByRole("link", { name: /Describe a disagreement with a colleague/ })).toBeVisible();
  });
}

test("Back reveals the last result and falls back to the list heading for a hidden deep link", async ({ page, t }) => {
  const app = await startApp(t);
  const ids: string[] = [];
  for (let n = 1; n <= 12; n++) ids.push((await app.api<QuestionDetail>("POST", "/api/questions", { prompt: `Describe ownership example ${n}`, stages: ["behavioral"], type: "behavioral" })).id);
  const coding = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Implement a retry queue", stages: ["take-home"], type: "coding" });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("link", { name: /Describe ownership example 1\b/ }).click();
  for (let n = 1; n < 12; n++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Back to questions" }).click();
  const last = page.getByRole("link", { name: /Describe ownership example 12\b/ });
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(coding.id)}`);
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByRole("heading", { name: "Behavioral", exact: true })).toBeFocused();
  await page.goto(`${app.base}/#/questions/does-not-exist`);
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByRole("heading", { name: "Behavioral", exact: true })).toBeFocused();
});

test("compatible filters survive adding and reclassification, and a failed type save is retryable", async ({ page, t }) => {
  const app = await startApp(t);
  const company = await app.api<{ id: string }>("POST", "/api/companies", { name: "Alder Labs" });
  await app.api("PUT", `/api/companies/${company.id}/questions/behavioral-disagreement`);
  await page.goto(`${app.base}/#/questions`);
  await page.getByLabel("Company", { exact: true }).selectOption({ label: "Alder Labs" });
  await page.getByLabel("Interview stage").selectOption("behavioral");
  await page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  const add = page.getByRole("dialog", { name: "Add a question" });
  await add.getByLabel("Question", { exact: true }).fill("Describe a recovery plan");
  await add.getByLabel("Find a company").fill("Alder Labs");
  await add.getByLabel("Find a company").press("Enter");
  await add.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "Describe a recovery plan" })).toBeVisible();
  await page.getByRole("button", { name: "Edit type" }).click();
  const dialog = page.getByRole("dialog", { name: "Change question type" });
  await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const request = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/type"));
  await page.route("**/api/questions/*/type", async (route) => { await hold; await route.fulfill({ status: 500, json: { error: "Type could not be saved." } }); });
  await dialog.getByRole("button", { name: "Save type" }).click();
  await request;
  await expect(dialog.getByLabel("Question type", { exact: true })).toBeDisabled();
  release();
  await expect(dialog.getByRole("alert")).toHaveText("Type could not be saved.");
  await page.unroute("**/api/questions/*/type");
  await dialog.getByRole("button", { name: "Save type" }).click();
  await expect(page.getByLabel("Solution notes")).toBeVisible();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByLabel("Company", { exact: true })).toHaveValue("Alder Labs");
  await expect(page.getByLabel("Interview stage")).toHaveValue("behavioral");
  await expect(page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Yours" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: /Describe a recovery plan/ })).toBeVisible();
});

test("a late type save cannot dismiss a newer edit form", async ({ page, t }) => {
  const app = await startApp(t);
  const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe a delayed release", stages: ["behavioral"], type: "behavioral" });
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(question.id)}`);
  await page.getByRole("button", { name: "Edit type" }).click();
  const typeDialog = page.getByRole("dialog", { name: "Change question type" });
  await typeDialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/questions/*/type", async (route) => { await hold; await route.continue(); });
  const sent = page.waitForRequest((request) => request.method() === "PUT" && request.url().endsWith("/type"));
  await typeDialog.getByRole("button", { name: "Save type" }).click();
  await sent;
  await typeDialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Edit question" }).click();
  const edit = page.getByRole("dialog", { name: "Edit question" });
  await edit.getByLabel("Question", { exact: true }).fill("Draft still being edited");
  const done = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/type"));
  release();
  await done;
  await expect(page.locator("p.eyebrow").filter({ hasText: "Type:" })).toHaveText("Type: Coding · Interview stage: Behavioral");
  await expect(edit.getByLabel("Question", { exact: true })).toHaveValue("Draft still being edited");
  await edit.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Type: Coding · Interview stage: Behavioral")).toBeVisible();
});

test("browser history cannot retarget an open type form", async ({ page, t }) => {
  const app = await startApp(t);
  const first = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe an incident review", stages: ["behavioral"], type: "behavioral" });
  const second = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe a delivery review", stages: ["behavioral"], type: "behavioral" });
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(first.id)}`);
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(second.id)}`);
  await page.getByRole("button", { name: "Edit type" }).click();
  const dialog = page.getByRole("dialog", { name: "Change question type" });
  await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Describe an incident review" })).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Type: Behavioral · Interview stage: Behavioral")).toBeVisible();
});

test("a failed list refresh keeps the saved question open after Add and type changes", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  await page.route("**/api/questions", (route) => route.request().method() === "GET" ? route.fulfill({ status: 503, json: { error: "List unavailable" } }) : route.continue());
  await page.getByRole("button", { name: "Add a question" }).click();
  const add = page.getByRole("dialog", { name: "Add a question" });
  await add.getByLabel("Question", { exact: true }).fill("Describe a failed refresh");
  await add.getByLabel("Interview stage").selectOption("behavioral");
  await add.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "Describe a failed refresh" })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "could not be refreshed" })).toBeVisible();
  await page.getByRole("button", { name: "Edit type" }).click();
  const typeDialog = page.getByRole("dialog", { name: "Change question type" });
  await typeDialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  await typeDialog.getByRole("button", { name: "Save type" }).click();
  await expect(page.getByLabel("Solution notes")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "could not be refreshed" })).toBeVisible();
});

for (const result of ["stale", "failed", "missing"] as const) {
  test(`a ${result} save refresh cannot restore a deleted question`, async ({ page, t }) => {
    const app = await startApp(t);
    const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: `Describe the ${result} deployment`, stages: ["behavioral"], type: "behavioral" });
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(question.id)}`);
    let release = () => {};
    let captured = () => {};
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { captured = resolve; });
    let reads = 0;
    await page.route("**/api/questions", async (route) => {
      if (route.request().method() !== "GET" || reads++ > 0) { await route.continue(); return; }
      const snapshot = result === "stale" ? await route.fetch() : undefined;
      captured();
      await hold;
      if (snapshot) await route.fulfill({ response: snapshot });
      else if (result === "failed") await route.fulfill({ status: 503, json: { error: "List unavailable" } });
      else await route.continue();
    });
    await page.getByRole("button", { name: "Edit type" }).click();
    const dialog = page.getByRole("dialog", { name: "Change question type" });
    await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
    await dialog.getByRole("button", { name: "Save type" }).click();
    await started;
    if (result === "missing") {
      await app.api("DELETE", `/api/questions/${encodeURIComponent(question.id)}`);
    } else {
      await dialog.getByRole("button", { name: "Close" }).click();
      await page.getByRole("button", { name: "Delete", exact: true }).click();
      await page.getByRole("group", { name: /This deletes the question/ }).getByRole("button", { name: "Delete" }).click();
      await page.waitForURL("**/#/questions");
    }
    const completed = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/api/questions"));
    release();
    await completed;
    if (result === "missing") {
      await expect(page.getByText("The question is no longer available.")).toBeVisible();
      await page.getByRole("button", { name: "Back to questions" }).click();
    } else {
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    }
    await page.getByRole("button", { name: /^Coding \d+$/ }).click();
    await expect(page.getByRole("link", { name: `Describe the ${result} deployment` })).toHaveCount(0);
  });
}

test("a failed refresh after a late save cannot restore an already deleted question", async ({ page, t }) => {
  const app = await startApp(t);
  const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe a delayed change", stages: ["behavioral"], type: "behavioral" });
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(question.id)}`);
  let release = () => {};
  let captured = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  const started = new Promise<void>((resolve) => { captured = resolve; });
  await page.route("**/api/questions/*/type", async (route) => {
    const saved = await route.fetch();
    captured();
    await hold;
    await route.fulfill({ response: saved });
  });
  await page.getByRole("button", { name: "Edit type" }).click();
  const dialog = page.getByRole("dialog", { name: "Change question type" });
  await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  await dialog.getByRole("button", { name: "Save type" }).click();
  await started;
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("group", { name: /This deletes the question/ }).getByRole("button", { name: "Delete" }).click();
  await page.waitForURL("**/#/questions");
  await page.route("**/api/questions", (route) => route.fulfill({ status: 503, json: { error: "List unavailable" } }));
  const completed = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/api/questions"));
  release();
  await completed;
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.getByRole("button", { name: /^Coding \d+$/ }).click();
  await expect(page.getByRole("link", { name: /Describe a delayed change/ })).toHaveCount(0);
});

for (const [order, failNewer] of [["newer-first", false], ["older-first", false], ["newer-first", true], ["older-first", true]] as const) {
  test(`a superseded type-save refresh completes from the ${failNewer ? "failed" : "successful"} autosave read (${order})`, async ({ page, t }) => {
    const app = await startApp(t);
    const question = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe an autosave handoff", stages: ["behavioral"], type: "behavioral" });
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(question.id)}`);
    let releaseFirst = () => {};
    let releaseSecond = () => {};
    let firstSeen = () => {};
    let secondSeen = () => {};
    const firstHold = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const secondHold = new Promise<void>((resolve) => { releaseSecond = resolve; });
    const first = new Promise<void>((resolve) => { firstSeen = resolve; });
    const second = new Promise<void>((resolve) => { secondSeen = resolve; });
    let reads = 0;
    let typeWrites = 0;
    page.on("request", (request) => { if (request.method() === "PUT" && request.url().endsWith("/type")) typeWrites++; });
    await page.route("**/api/questions", async (route) => {
      if (route.request().method() !== "GET") { await route.continue(); return; }
      reads++;
      if (reads === 1) { const snapshot = await route.fetch(); firstSeen(); await firstHold; await route.fulfill({ response: snapshot }); }
      else if (reads === 2) { const snapshot = failNewer ? undefined : await route.fetch(); secondSeen(); await secondHold; if (snapshot) await route.fulfill({ response: snapshot }); else await route.fulfill({ status: 503, json: { error: "List unavailable" } }); }
      else await route.continue();
    });
    await page.getByRole("button", { name: "Edit type" }).click();
    const dialog = page.getByRole("dialog", { name: "Change question type" });
    await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
    await dialog.getByRole("button", { name: "Save type" }).click();
    await first;
    await page.locator('textarea[id$="/answer"]').evaluate((element: HTMLTextAreaElement) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, "Record the handoff before retrying.");
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await second;
    if (order === "newer-first") {
      const response = page.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith("/api/questions"));
      releaseSecond();
      await response;
      releaseFirst();
    } else {
      const response = page.waitForResponse((r) => r.request().method() === "GET" && r.url().endsWith("/api/questions"));
      releaseFirst();
      await response;
      await expect(dialog).toBeVisible();
      releaseSecond();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel("Solution notes")).toHaveValue("Record the handoff before retrying.");
    if (failNewer) await expect(page.getByRole("status").filter({ hasText: "could not be refreshed" })).toBeVisible();
    expect(typeWrites).toBe(1);
  });
}

for (const target of ["same", "different"] as const) {
  test(`an older failed-read fallback preserves a newer ${target} question save`, async ({ page, t }) => {
    const app = await startApp(t);
    const first = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe the first handoff", stages: ["behavioral"], type: "behavioral" });
    const second = target === "same" ? first : await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Describe the second handoff", stages: ["behavioral"], type: "behavioral" });
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(first.id)}`);
    let release = () => {};
    let captured = () => {};
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { captured = resolve; });
    let reads = 0;
    await page.route("**/api/questions", async (route) => {
      if (route.request().method() !== "GET") { await route.continue(); return; }
      reads++;
      if (reads === 1) { const snapshot = await route.fetch(); captured(); await hold; await route.fulfill({ response: snapshot }); }
      else await route.fulfill({ status: 503, json: { error: "List unavailable" } });
    });
    await page.getByRole("button", { name: "Edit type" }).click();
    const dialog = page.getByRole("dialog", { name: "Change question type" });
    await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
    await dialog.getByRole("button", { name: "Save type" }).click();
    await started;
    await dialog.getByRole("button", { name: "Close" }).click();
    if (target === "different") {
      await page.goto(`${app.base}/#/questions/${encodeURIComponent(second.id)}`);
    }
    await page.getByRole("button", { name: "Edit type" }).click();
    await dialog.getByLabel("Question type", { exact: true }).selectOption("ai-coding");
    await dialog.getByRole("button", { name: "Save type" }).click();
    await expect(page.getByLabel("Review notes")).toBeVisible();
    const completed = page.waitForResponse((response) => response.request().method() === "GET" && response.url().endsWith("/api/questions"));
    release();
    await completed;
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await page.getByRole("button", { name: "Back to questions" }).click();
    await expect(page.getByRole("link", { name: new RegExp(target === "same" ? "Describe the first handoff" : "Describe the second handoff") })).toBeVisible();
    if (target === "different") {
      await page.getByRole("button", { name: /^Coding \d+$/ }).click();
      await expect(page.getByRole("link", { name: /Describe the first handoff/ })).toBeVisible();
    }
  });
}
