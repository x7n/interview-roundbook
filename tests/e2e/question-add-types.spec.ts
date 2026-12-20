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
});
