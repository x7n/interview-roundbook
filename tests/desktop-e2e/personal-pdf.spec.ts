// Intent: the packaged personal app can import a selectable PDF and keep an uploaded PDF as a submission attachment.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test as base } from "@playwright/test";
import PDFDocument from "pdfkit";
import { _electron as electron, type ElectronApplication, type Page } from "playwright";

const bundle = resolve("out/Interview Roundbook-darwin-arm64/Interview Roundbook.app");
const require = createRequire(import.meta.url);
const font = require.resolve("@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf");

async function resumePdf() {
  const doc = new PDFDocument();
  const bytes = new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.once("end", () => resolve(Buffer.concat(chunks)));
    doc.once("error", reject);
  });
  doc.font(font).fontSize(18).text("Maya Okafor");
  doc.fontSize(12).text("Senior Backend Engineer");
  doc.moveDown().text("Experience").text("Built webhook retries for Northwind Checkout.");
  doc.addPage().text("Education").text("BSc Computer Science, Oregon State University");
  doc.end();
  return bytes;
}

const test = base.extend<{ personal: { page: Page; pdf: string } }>({
  personal: async ({}, use) => {
    const root = mkdtempSync(join(tmpdir(), "roundbook-personal-pdf-"));
    const copy = join(root, "Roundbook.app");
    const data = join(root, "data");
    const pdf = join(root, "Maya Okafor.pdf");
    let app: ElectronApplication | undefined;
    try {
      mkdirSync(data);
      execFileSync("cp", ["-cR", bundle, copy]);
      const main = join(copy, "Contents/Resources/app/desktop/main.cjs");
      const source = readFileSync(main, "utf8");
      const isolated = source.replace("try {\n  const home = personal ?", `app.setPath("appData", ${JSON.stringify(realpathSync(data))});\ntry {\n  const home = personal ?`);
      if (isolated === source) throw new Error("Cannot isolate the personal app's data path.");
      writeFileSync(main, isolated);
      writeFileSync(pdf, await resumePdf());
      app = await electron.launch({ executablePath: join(copy, "Contents/MacOS/InterviewRoundbook") });
      const chooser = await app.firstWindow();
      const next = app.waitForEvent("window");
      await chooser.locator("#new").click();
      const page = await next;
      await page.waitForLoadState("domcontentloaded");
      await use({ page, pdf });
    } finally {
      try {
        if (app) {
          await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
          await app.close();
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }
  },
});

const upload = (page: Page, path: string) => page.waitForResponse((res) => new URL(res.url()).pathname === path && res.request().method() === "POST");

test("the packaged app imports both pages of an embedded-font résumé", async ({ personal: { page, pdf } }) => {
  await page.getByRole("link", { name: "Résumé", exact: true }).click();
  const [response] = await Promise.all([
    upload(page, "/api/resumes/import"),
    page.getByLabel("Import a PDF or Markdown file").setInputFiles(pdf),
  ]);
  expect(response.status()).toBe(200);
  await expect(page.getByText("Read 2 pages of Maya Okafor.pdf on this computer.")).toBeVisible();
  await expect(page.getByLabel("Résumé text")).toHaveValue(
    "# Maya Okafor\nSenior Backend Engineer\n\n## Experience\nBuilt webhook retries for Northwind Checkout.\n\n## Education\nBSc Computer Science, Oregon State University",
  );
  await page.getByRole("button", { name: "Save as version 1" }).click();
  await expect(page.getByRole("heading", { name: "General v1" })).toBeVisible();
});

test("the packaged app validates and keeps the PDF attached to a submission", async ({ personal: { page, pdf } }) => {
  const position = await page.evaluate(async () => {
    const post = async (path: string, body?: unknown) => {
      const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`Could not prepare a posting: ${path} returned ${res.status}`);
      return res.json();
    };
    const preview = await post("/api/search/manual-preview", { company: "Alder Labs", title: "Backend Engineer", location: "Remote" });
    const posting = await post(`/api/search/preview/${preview.id}/save`);
    const { positions } = await post("/api/postings/triage", { ids: [posting.id], triage: "interested" });
    return positions[0] as string;
  });
  await page.goto(new URL(`/#/position/${position}/submit`, page.url()).href);
  await page.getByLabel("PDF you sent").setInputFiles(pdf);
  await page.getByLabel("Date sent").fill("2025-02-14");
  const [response] = await Promise.all([
    upload(page, "/api/files"),
    page.getByRole("button", { name: "Record submission", exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  const record = page.getByRole("listitem").filter({ hasText: "Maya Okafor.pdf" });
  await expect(record).toBeVisible();
  const download = record.getByRole("link", { name: "Download", exact: true });
  const bytes = await download.evaluate(async (link: HTMLAnchorElement) => {
    const res = await fetch(link.href);
    if (!res.ok) throw new Error(`Could not read the attached PDF: ${res.status}`);
    return Array.from(new Uint8Array(await res.arrayBuffer()));
  });
  const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
  expect(hash(Buffer.from(bytes))).toBe(hash(readFileSync(pdf)));
});
