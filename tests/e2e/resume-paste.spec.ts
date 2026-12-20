// Intent: pasted achievement lines retain plain text while marked lines become bullets.
import { readFileSync } from "node:fs";
import { generalResume, startApp } from "../support.ts";
import { expect, test } from "./browser.ts";

test("paste marked and unmarked sample résumé lines into an empty achievements box", async ({ page, t }) => {
  const app = await startApp(t);
  await generalResume(app);
  await page.goto(`${app.base}/#/resume`);
  const box = page.getByLabel("Achievements and responsibilities");
  await box.fill("");
  const fixture = readFileSync(new URL("../fixtures/resume.md", import.meta.url), "utf8").split("\n");
  const lines = [fixture.find((line) => line.startsWith("#### Payments platform"))!, fixture.find((line) => line.startsWith("* Added validation"))!, fixture.find((line) => line.trimStart().startsWith("- Nested detail"))!];
  await box.evaluate((element, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
  }, lines.join("\n"));
  await expect(box).toHaveValue("#### Payments platform\n• Added validation checks to nightly data loads. See [the write-up](https://maya.example.com/loads) and\n• Nested detail about the loads stays a bullet of its own.");
});
