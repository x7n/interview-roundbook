// Intent: the question catalog is shared, and answers and résumés stay in the
// workspace they were written in, until that person moves them with a backup.
import { generalResume, LOCAL_MODEL, localRuntime, RESUME, startApp, tempHome } from "../support.ts";
import { expect, test } from "./browser.ts";

test("a second profile shows the same question without the first one's work, until a backup is restored there", async ({ page, t }) => {
  const home = tempHome(t);
  const maya = await startApp(t, { home, profile: "maya" });
  const theo = await startApp(t, { home, profile: "theo" });
  await generalResume(maya);

  await page.goto(`${maya.base}/#/questions`);
  await page.getByRole("link", { name: /Describe a disagreement with a colleague/ }).click();
  const prompt = await page.locator(".work h2").innerText();
  await page.getByLabel("Your answer").fill("Only for Maya.");
  await page.getByRole("link", { name: "Workspace" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download a backup" }).click();
  const backup = await download;

  await page.goto(`${theo.base}/#/questions`);
  await page.getByRole("link", { name: /Describe a disagreement with a colleague/ }).click();
  await expect(page.locator(".work h2")).toHaveText(prompt);
  await expect(page.getByLabel("Your answer")).toHaveValue("");
  await page.getByRole("link", { name: "Résumé" }).click();
  await expect(page.getByRole("button", { name: "Save as version 1" })).toBeVisible();

  await page.getByRole("link", { name: "Workspace" }).click();
  await page.getByLabel("Backup file").setInputFiles({ name: backup.suggestedFilename(), mimeType: "application/octet-stream", buffer: await streamOf(await backup.createReadStream()) });
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText(/^Restored\. Your earlier work is kept as /)).toBeVisible();
  await page.getByRole("link", { name: "Question bank" }).click();
  await page.getByRole("link", { name: /Describe a disagreement with a colleague/ }).click();
  await expect(page.getByLabel("Your answer")).toHaveValue("Only for Maya.");
  await page.getByRole("link", { name: "Résumé" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
});

test("a suggested edit changes the draft only once it is accepted", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  const ollama = await localRuntime(t, [LOCAL_MODEL], {
    edits: [
      { find: "Maintained checkout; built webhook retries", replace: "Built webhook retries", reason: "Lead with delivery" },
      { find: "Added validation checks", replace: "Owned validation for 40 teams", reason: "Stronger" },
    ],
  });
  await app.api("PUT", "/api/ai", { port: ollama.port });
  await page.goto(`${app.base}/#/resume`);
  await page.getByText("More", { exact: true }).click();
  await page.getByRole("button", { name: "As text" }).click();
  const draft = page.getByLabel("Résumé text");
  await page.getByRole("button", { name: "Suggest edits with the local model" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Suggest edits" }).click();
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await expect(dialog.getByText("Not in your résumé: 40. Accept only if it is true.")).toBeVisible();
  await expect(draft).toHaveValue(RESUME.trimEnd());
  await dialog.getByRole("button", { name: "Accept" }).first().click();
  await dialog.getByRole("button", { name: "Skip" }).click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(draft).toHaveValue(RESUME.trimEnd().replace("Maintained checkout; built webhook retries", "Built webhook retries"));
});

async function streamOf(stream: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks);
}
