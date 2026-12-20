// Intent: INR-119 prefills a concrete type and requires type and stage independently for a new question.
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("add uses a visible type and requires type and stage in cross-type search", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a question" });
  await expect(dialog.getByLabel("Question type", { exact: true })).toHaveValue("behavioral");
  await expect(dialog.getByLabel("Interview stage")).toHaveValue("");
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByLabel("Search", { exact: true }).fill("retry");
  await page.getByRole("button", { name: "Add a question" }).click();
  await expect(dialog.getByLabel("Question type", { exact: true })).toHaveValue("");
  await dialog.getByLabel("Question", { exact: true }).fill("Explain how to recover from a retry storm");
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose a question type.");
  await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Choose an interview stage.");
  await dialog.getByLabel("Interview stage").selectOption("take-home");
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "Explain how to recover from a retry storm" })).toBeVisible();
  await expect(page.getByLabel("Solution notes")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Explain how to recover from a retry storm" })).toBeVisible();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await page.getByRole("button", { name: /Unclassified/ }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await expect(dialog.getByLabel("Question type", { exact: true })).toHaveValue("");
  await dialog.getByLabel("Question", { exact: true }).fill("Describe an abandoned draft");
  await dialog.getByLabel("Question type", { exact: true }).selectOption("coding");
  await dialog.getByLabel("Interview stage").selectOption("take-home");
  await dialog.getByRole("button", { name: "Close" }).click();
  const questions = await app.api<{ prompt: string }[]>("GET", "/api/questions");
  expect(questions.some((question) => question.prompt === "Describe an abandoned draft")).toBe(false);
});

test("adding a private question clears an incompatible catalog-only filter", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "Catalog" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a question" });
  await dialog.getByLabel("Question", { exact: true }).fill("Describe a release rollback");
  await dialog.getByLabel("Interview stage").selectOption("behavioral");
  await dialog.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Filters cleared" })).toBeVisible();
  await page.getByRole("button", { name: "Back to questions" }).click();
  await expect(page.getByRole("group", { name: "Origin" }).getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: /Describe a release rollback/ })).toBeVisible();
});

test("a late Add cannot dismiss a newer Add form", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  let release = () => {};
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/questions", async (route) => { if (route.request().method() === "POST") await hold; await route.continue(); });
  await page.getByRole("button", { name: "Add a question" }).click();
  const add = page.getByRole("dialog", { name: "Add a question" });
  await add.getByLabel("Question", { exact: true }).fill("Describe the first incident");
  await add.getByLabel("Interview stage").selectOption("behavioral");
  const sent = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/questions"));
  await add.getByRole("button", { name: "Add question" }).click();
  await sent;
  await add.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await add.getByLabel("Question", { exact: true }).fill("Describe the second incident");
  const done = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/questions"));
  release();
  await done;
  await expect(page.locator(".bank-list a").filter({ hasText: "Describe the first incident" })).toHaveCount(1);
  await expect(add.getByLabel("Question", { exact: true })).toHaveValue("Describe the second incident");
  await add.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("link", { name: /Describe the first incident/ })).toBeVisible();
});

test("a saved Add does not need a separate question read before opening", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  await page.getByRole("button", { name: "Add a question" }).click();
  const add = page.getByRole("dialog", { name: "Add a question" });
  await add.getByLabel("Question", { exact: true }).fill("Describe a recovered delivery");
  await add.getByLabel("Interview stage").selectOption("behavioral");
  const detail = "**/api/questions/own*";
  await page.route(detail, (route) => route.fulfill({ status: 503, json: { error: "Detail temporarily unavailable" } }));
  await page.route("**/api/questions", async (route) => {
    if (route.request().method() === "GET") await page.unroute(detail);
    await route.continue();
  });
  await add.getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "Describe a recovered delivery" })).toBeVisible();
});
