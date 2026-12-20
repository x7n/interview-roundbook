// Intent: written work and hand-drawn architecture diagrams are saved on this
// computer, stay editable, and belong to the question, so another company that
// asks it shows the same work. Rounds and questions can be added at any time.
import { readFileSync } from "node:fs";
import type { PositionDetail } from "../../shared/types.ts";
import { position, startApp } from "../support.ts";
import { drawQueue, expect, test } from "./browser.ts";

const designRound = (detail: PositionDetail) => detail.rounds.find((round) => round.stage === "system-design")!;

test("design notes and a drawn diagram are there after a reload and at another company", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const finch = await position(app, { company: "Finch Works", title: "Backend Engineer" });
  const question = designRound(alder).questions[0]!;
  expect(designRound(finch).questions.map((q) => q.id)).toContain(question.id);
  const at = (p: PositionDetail) => `${app.base}/#/position/${p.id}/practice/${designRound(p).id}/${encodeURIComponent(question.id)}`;

  await app.api("PUT", `/api/questions/${question.id}/design/high-level`, { body: "Store the event, then deliver it." });
  await page.goto(at(alder));
  await page.getByLabel("Note for Alder Labs").fill("Ask about ordering.");
  await drawQueue(page);
  const diagram = page.getByRole("region", { name: "Architecture diagram" });
  await expect(diagram.getByText("Saved on this computer")).toBeVisible();

  await page.goto(at(finch));
  await page.reload();
  await page.getByText("Earlier design notes").click();
  await expect(page.getByText("Store the event, then deliver it.")).toBeVisible();
  await expect(page.getByLabel("Note for Finch Works")).toHaveValue("");
  const copy = page.waitForEvent("download");
  await diagram.getByRole("button", { name: "Save a copy" }).click();
  const { elements } = JSON.parse(readFileSync(await (await copy).path(), "utf8"));
  const boxes = elements.filter((element: any) => element.type === "rectangle");
  expect(elements.filter((element: any) => element.type === "text").map((element: any) => element.text)).toEqual(["API", "Queue"]);
  const arrow = elements.find((element: any) => element.type === "arrow");
  expect([arrow.startBinding?.elementId, arrow.endBinding?.elementId]).toEqual(boxes.map((box: any) => box.id));

  await page.locator(".excalidraw canvas").last().click({ position: { x: 600, y: 420 } });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Delete");
  await expect(page.locator(".question-list a[aria-current]").getByText("Answer", { exact: true })).toBeVisible();
});

test("text typed just before leaving the page is kept", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(`${app.base}/#/questions`);
  const question = page.getByRole("link", { name: /Describe a disagreement with a colleague/ });
  await question.click();
  await page.getByLabel("Your answer").fill("A disagreement about caching.");
  await page.getByRole("link", { name: "Workspace" }).click();
  await page.getByRole("link", { name: "Question bank" }).click();
  await question.click();
  await expect(page.getByLabel("Your answer")).toHaveValue("A disagreement about caching.");
});

test("a round and a private question can be added, and rounds put in order", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await page.goto(`${app.base}/#/position/${alder.id}/practice`);
  await page.getByRole("button", { name: "Add round" }).click();
  await page.getByLabel("Name").fill("Founder chat");
  await page.getByLabel("Kind of interview").selectOption("Behavioral");
  await page.getByRole("dialog").getByRole("button", { name: "Add round" }).click();
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Move earlier" }).click();
  await expect(page.locator(".rounds a > span")).toHaveText(["1. Screen", "2. System design", "3. Founder chat", "4. Collaboration"]);

  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("button", { name: "Write your own" }).click();
  await page.getByLabel("Question", { exact: true }).fill("Why a shop that sells only maps?");
  await page.getByRole("dialog").getByRole("button", { name: "Add question" }).click();
  await expect(page.getByRole("heading", { name: "Why a shop that sells only maps?" })).toBeVisible();
  await expect(page.getByText("Your own question. Saved locally. Evaluating shares it with Codex.")).toBeVisible();
});

test("Reuse asks before replacing prepared rounds, and keeping them changes nothing", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const saved = () => app.api<{ processes: { rounds: { name: string }[] }[] }>("GET", `/api/companies/${alder.companyId}`).then((c) => c.processes[0]!.rounds.map((r) => r.name));
  await page.goto(`${app.base}/#/position/${alder.id}/practice`);
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Reuse for Alder Labs" }).click();
  await expect(page.getByText("will start from these rounds")).toBeVisible();

  await app.api("PATCH", `/api/rounds/${alder.rounds[0]!.id}`, { name: "Recruiter call" });
  await page.reload();
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Reuse for Alder Labs" }).click();
  const ask = page.getByRole("group", { name: /already has prepared rounds/ });
  await expect(ask).toBeVisible();
  await ask.getByRole("button", { name: "Keep" }).click();
  expect(await saved()).toEqual(["Screen", "System design", "Collaboration"]);

  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Reuse for Alder Labs" }).click();
  await page.getByRole("group", { name: /already has prepared rounds/ }).getByRole("button", { name: "Replace" }).click();
  await expect(page.getByText("will start from these rounds").last()).toBeVisible();
  expect(await saved()).toEqual(["Recruiter call", "System design", "Collaboration"]);
});

test("a Replace clicked after the company's prep changed elsewhere discards nothing and asks to start again", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const company = () => app.api<{ processes: { id: string; rounds: { name: string }[] }[] }>("GET", `/api/companies/${alder.companyId}`);
  await page.goto(`${app.base}/#/position/${alder.id}/practice`);
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Reuse for Alder Labs" }).click();
  await expect(page.getByText("will start from these rounds")).toBeVisible();
  await app.api("PATCH", `/api/rounds/${alder.rounds[0]!.id}`, { name: "Recruiter call" });
  await page.reload();
  await page.getByText("Round tools").click();
  await page.getByRole("button", { name: "Reuse for Alder Labs" }).click();
  const ask = page.getByRole("group", { name: /already has prepared rounds/ });
  await expect(ask).toBeVisible();

  const process = (await company()).processes[0]!;
  await app.api("POST", `/api/processes/${process.id}/rounds`, { name: "Founder chat", stage: "behavioral" });
  await ask.getByRole("button", { name: "Replace" }).click();
  await expect(page.getByText("The rounds changed since you were asked")).toBeVisible();
  await expect(page.getByRole("group", { name: /already has prepared rounds/ })).toHaveCount(0);
  expect((await company()).processes[0]!.rounds.map((r) => r.name)).toEqual(["Screen", "System design", "Collaboration", "Founder chat"]);
});
