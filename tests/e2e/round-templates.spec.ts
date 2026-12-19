import type { CompanyDetail } from "../../shared/types.ts";
import { startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

// Intent: issue #33 asks for editable copies, duplicate handling, and unchanged custom creation.
test("templates work in empty and prefilled company processes", async ({ page, t }) => {
  const app = await startApp(t);
  const { id } = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Northwind", culture: "Write decisions down." });
  await app.api("POST", `/api/companies/${id}/roles`, { name: "Backend Engineer" });
  const original = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  const process = original.processes[0]!;
  for (const round of process.rounds) await app.api("DELETE", `/api/process-rounds/${round.id}`);
  await page.goto(`${app.base}/#/companies/${id}`);
  await expect(page.getByText("No rounds yet. Add the first one below.")).toBeVisible();
  await page.getByLabel("Round template").selectOption({ label: "Recruiter screen" });
  await page.getByRole("button", { name: "Add template round" }).click();
  await expect(page.getByRole("button", { name: "1. Recruiter screen" })).toBeVisible();
  await page.getByLabel("Round template").selectOption({ label: "Recruiter screen" });
  await expect(page.getByRole("status").filter({ hasText: "A round named Recruiter screen already exists" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add template round" })).toBeDisabled();
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Edit round" }).click();
  await page.getByRole("dialog").getByLabel("Name").fill("Recruiter conversation");
  await page.getByRole("button", { name: "Save round" }).click();
  await expect(page.getByRole("button", { name: "1. Recruiter conversation" })).toBeVisible();
  await page.getByLabel("New round").fill("Founder chat");
  await page.getByLabel("Kind of interview").selectOption("behavioral");
  await page.getByRole("button", { name: "Add a round" }).click();
  await expect(page.getByRole("button", { name: "2. Founder chat" })).toBeVisible();
  await page.getByLabel("Round template").selectOption({ label: "Coding screen" });
  await page.getByRole("button", { name: "Add template round" }).click();
  await page.getByRole("button", { name: "3. Coding screen" }).click();
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Delete round" }).click();
  await page.getByRole("group", { name: /This deletes the round/ }).getByRole("button", { name: "Delete round" }).click();
  await expect(page.getByRole("button", { name: "3. Coding screen" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "1. Recruiter conversation" })).toBeVisible();
  await expect(page.getByRole("button", { name: "2. Founder chat" })).toBeVisible();
  const saved = await app.api<CompanyDetail>("GET", `/api/companies/${id}`);
  expect(saved.culture).toBe("Write decisions down.");
  expect(saved.processes[0]!.rounds.map(({ name, stage }) => ({ name, stage }))).toEqual([
    { name: "Recruiter conversation", stage: "screen" },
    { name: "Founder chat", stage: "behavioral" },
  ]);
});
