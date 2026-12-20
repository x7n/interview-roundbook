// Intent: the approved Workspace plan removes local-model settings without removing local editing.
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("Workspace omits local model settings and status requests, including after restore", async ({ page, t }) => {
  const app = await startApp(t);
  const aiRequests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname === "/api/ai") aiRequests.push(request.url()); });
  await page.goto(`${app.base}/#/workspace`);
  await expect(page.getByRole("heading", { name: "Connect agent" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved prompts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Local model" })).toHaveCount(0);
  await expect(page.getByLabel("Port on this computer")).toHaveCount(0);
  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download a backup" }).click();
  const backup = await downloading;
  const chunks: Buffer[] = [];
  for await (const chunk of await backup.createReadStream()) chunks.push(chunk as Buffer);
  await page.getByLabel("Backup file").setInputFiles({ name: backup.suggestedFilename(), mimeType: "application/octet-stream", buffer: Buffer.concat(chunks) });
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText(/^Restored\. Your earlier work is kept as /)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Connect agent" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Saved prompts" })).toBeVisible();
  expect(aiRequests).toEqual([]);
});

test("unavailable local editing gives instructions in the dialog instead of a Workspace link", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  let state = "not-running";
  await page.route("**/api/ai", (route) => route.fulfill({ json: { state, model: null, models: [], hosted: [], port: 11434, recommended: "qwen3:8b" } }));
  await page.goto(`${app.base}/#/resume`);
  await page.getByText("More", { exact: true }).click();
  await page.getByRole("button", { name: "Suggest edits with the local model" }).click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Install or start Ollama on this computer, then reopen this tool.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Suggest edits" })).toBeDisabled();
  await expect(dialog.getByRole("link", { name: "Set up a local model" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();
  state = "no-model";
  await page.getByRole("button", { name: "Suggest edits with the local model" }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByText("ollama pull qwen3:8b")).toBeVisible();
  await expect(dialog.getByText("then reopen this tool.", { exact: false })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Suggest edits" })).toBeDisabled();
});
