// Intent: the approved achievements box preserves selections, normalizes typed and pasted markers, and retains untouched saved lines.
import { generalResume, RESUME, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

const addJob = async (page: import("@playwright/test").Page) => {
  await page.getByRole("button", { name: "Add job to Experience" }).click();
  return page.getByLabel("Achievements and responsibilities").last();
};

test("replacing a selected empty marker and typing bold text keeps markup out of the field", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = await addJob(page);
  await box.fill("• Orphan");
  await expect(box).toHaveValue("• Orphan");
  await box.fill("");
  await box.pressSequentially("**Led** it");
  await expect(box).toHaveValue("• Led it");
});

test("typed markers retain the caret when inserting a middle bullet", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = await addJob(page);
  await box.focus();
  await box.pressSequentially("One");
  await box.press("Enter");
  await box.pressSequentially("- Two");
  await expect(box).toHaveValue("• One\n• Two");
  await box.evaluate((element) => (element as HTMLTextAreaElement).setSelectionRange(5, 5));
  await box.press("Enter");
  await box.pressSequentially("- Mid");
  await expect(box).toHaveValue("• One\n• Mid\n• Two");
});

test("pasting marked sample lines after the automatic marker does not duplicate it", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = await addJob(page);
  await box.focus();
  await box.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "- Maintained checkout; built webhook retries.\n* Added validation checks.");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(box).toHaveValue("• Maintained checkout; built webhook retries.\n• Added validation checks.");
});

test("pasting an unmarked line at an automatic marker keeps it plain", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = await addJob(page);
  await page.getByLabel("Role", { exact: true }).last().fill("Engineer");
  await box.focus();
  await box.evaluate((element) => {
    const data = new DataTransfer();
    data.setData("text/plain", "Payments platform\n- Maintained checkout");
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  });
  await expect(box).toHaveValue("Payments platform\n• Maintained checkout");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const resumes = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const saved = await (await page.request.get(`${app.base}/api/versions/${resumes[0].versions[1].id}`)).json();
  expect(saved.body).toContain("### Engineer\nPayments platform\n- Maintained checkout");
});

test("editing another line does not rewrite an existing nested dash", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app, RESUME.replace("- Added validation", "*  - nested dash\n- Added validation"));
  await page.goto(`${app.base}/#/resume`);
  const box = page.getByLabel("Achievements and responsibilities");
  await box.fill((await box.inputValue()).replace("Added validation", "Improved validation"));
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByRole("heading", { name: "General v2" })).toBeVisible();
  const versions = await (await page.request.get(`${app.base}/api/resumes`)).json();
  const saved = await (await page.request.get(`${app.base}/api/versions/${versions[0].versions[1].id}`)).json();
  expect(saved.body).toContain("*  - nested dash\n- Improved validation");
});
