// Intent: a system design question is answered in Hello Interview's steps on one
// page. Requirements are a checklist to edit, remove and tick off, out of scope
// is optional, an added data flow has a drawing editor of its own, and what is entered is all still there
// after a restart or a restore.
import type { Locator, Page } from "@playwright/test";
import type { CompanyDetail, QuestionDetail } from "../../shared/types.ts";
import { position, SCENE, startApp, tempHome, type App } from "../support.ts";
import { drawQueue, expect, test } from "./browser.ts";

const QUESTION = "design-webhook-delivery";
const bank = (app: App) => `${app.base}/#/questions/${QUESTION}`;
const saved = (app: App) => app.api<QuestionDetail>("GET", `/api/questions/${QUESTION}`);
const texts = (list: Locator) => list.getByRole("textbox").evaluateAll((all) => all.map((e) => (e as HTMLTextAreaElement).value));
const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

test("requirements are added, edited, ticked off and removed, and every view of the question shows them", async ({ page, t }) => {
  const app = await startApp(t);
  const alder = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await page.goto(bank(app));
  await expect(page.getByRole("link", { name: "Hello Interview's delivery framework" })).toHaveAttribute(
    "href", "https://www.hellointerview.com/learn/system-design/in-a-hurry/delivery",
  );
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  await expect(page.getByLabel("Your earlier answer")).toHaveCount(0);

  const functional = group(page, "Functional requirements");
  await functional.getByRole("button", { name: "Add functional requirement" }).press("Enter");
  await page.keyboard.type("Customers register a URL");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Customers resend failed deliveries");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Customers see a chart");
  await functional.getByLabel("Functional requirements 1").fill("Customers register a URL for events");
  await functional.getByRole("checkbox", { name: "Answered: Customers register a URL for events" }).press("Space");
  await functional.getByRole("button", { name: "Remove Customers see a chart" }).click();
  await expect(functional.getByText("1 of 2 answered")).toBeVisible();

  const slow = group(page, "Non-functional requirements");
  await slow.getByRole("button", { name: "Add non-functional requirement" }).click();
  await page.keyboard.type("Never lose an accepted event");
  await expect(page.getByRole("complementary", { name: "Show how you meet each one" })).toContainText("Never lose an accepted event");

  await expect(group(page, "Out of scope")).toHaveCount(0);
  await page.getByRole("button", { name: "Add out of scope" }).click();
  await page.keyboard.type("Billing");
  await page.keyboard.press("Enter");
  await page.keyboard.type("A mobile app");
  const excluded = group(page, "Out of scope");
  await excluded.getByLabel("Out of scope 1").fill("Billing and invoices");
  await excluded.getByRole("button", { name: "Remove A mobile app" }).click();
  await page.getByLabel("API", { exact: true }).fill("POST /events");
  await expect(page.getByRole("complementary", { name: "Draw the path for each call" })).toHaveCount(0);
  // Leave at once, before the save's delay has passed.
  await page.getByRole("link", { name: "Workspace" }).click();

  const company = await app.api<CompanyDetail>("GET", `/api/companies/${alder.companyId}`);
  const round = company.processes[0]!.rounds.find((r) => r.stage === "system-design")!;
  await app.api("PUT", `/api/process-rounds/${round.id}/questions/${QUESTION}`);
  const openOnCompany = async () => {
    await page.goto(`${app.base}/#/companies/${alder.companyId}`);
    await page.reload();
    await page.getByRole("button", { name: `${company.processes[0]!.rounds.indexOf(round) + 1}. ${round.name}` }).click();
    await page.getByRole("button", { name: "Design a webhook delivery service. · Practice", exact: true }).click();
  };
  const jobRound = alder.rounds.find((r) => r.stage === "system-design")!;
  const openInJob = async () => {
    await page.goto(`${app.base}/#/position/${alder.id}/practice/${jobRound.id}/${QUESTION}`);
    await page.reload();
  };
  const openInBank = async () => {
    await page.goto(bank(app));
    await page.reload();
  };
  for (const open of [openOnCompany, openInJob, openInBank]) {
    await open();
    await expect(page.getByRole("heading", { name: "Design a webhook delivery service." })).toBeVisible();
    await expect.poll(() => texts(functional)).toEqual(["Customers register a URL for events", "Customers resend failed deliveries"]);
    await expect(functional.getByRole("checkbox").first()).toBeChecked();
    await expect(functional.getByRole("checkbox").last()).not.toBeChecked();
    await expect.poll(() => texts(slow)).toEqual(["Never lose an accepted event"]);
    await expect.poll(() => texts(group(page, "Out of scope"))).toEqual(["Billing and invoices"]);
    await expect(page.getByLabel("API", { exact: true })).toHaveValue("POST /events");
  }
});

test("a data flow is added with its own drawing, kept apart from the architecture diagram", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(bank(app));
  const flow = page.getByRole("region", { name: "Data flow diagram" });
  const architecture = page.getByRole("region", { name: "Architecture diagram" });
  await expect(architecture).toBeVisible();
  await expect(flow).toHaveCount(0);
  await expect(page.getByLabel("Data flow", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add data flow" }).click();
  await page.getByLabel("Data flow", { exact: true }).fill("Event, queue, worker, customer");
  await drawQueue(page, flow);
  await expect(flow.getByText("Saved on this computer")).toBeVisible();

  // Lines added above move the canvas without scrolling or resizing it; a shape must still land under the pointer.
  await architecture.locator("canvas").last().scrollIntoViewIfNeeded();
  const canvas = architecture.locator("canvas").last();
  const draw = async () => {
    const box = (await canvas.boundingBox())!;
    await page.keyboard.press("r");
    await page.mouse.move(box.x + 300, box.y + 150);
    await page.mouse.down();
    await page.mouse.move(box.x + 420, box.y + 230, { steps: 4 });
    await page.mouse.up();
  };
  await canvas.click({ position: { x: 600, y: 300 } });
  await draw();
  await page.getByLabel("API", { exact: true }).evaluate((e) => { (e as HTMLElement).style.height = `${e.clientHeight + 90}px`; });
  await draw();
  await expect(architecture.getByText("Saved on this computer")).toBeVisible();

  const boxes = async (address: string) => (await app.api<{ elements: { type: string; x: number; y: number }[] }>("GET", `/api/questions/${QUESTION}/${address}`)).elements.filter((e) => e.type === "rectangle");
  await expect.poll(async () => (await boxes("diagram")).length).toBe(2);
  const [first, second] = await boxes("diagram");
  expect([Math.round(second!.x - first!.x), Math.round(second!.y - first!.y)]).toEqual([0, 0]);
  expect(await boxes("flow-diagram")).toHaveLength(2);

  await page.reload();
  await expect(page.getByLabel("Data flow", { exact: true })).toHaveValue("Event, queue, worker, customer");
  await expect(flow.locator("canvas").last()).toBeVisible();
});

test("an earlier answer stays whole above the steps, and other stages keep one answer box", async ({ page, t }) => {
  const app = await startApp(t);
  const earlier = "Accept events through an API.\n\nKeep a log of failures.";
  await app.api("PUT", `/api/questions/${QUESTION}/answer`, { body: earlier });
  await app.api("PUT", `/api/questions/${QUESTION}/diagram`, SCENE);
  await page.goto(bank(app));
  await expect(page.getByLabel("Your earlier answer")).toHaveValue(earlier);
  await expect(page.getByText("Earlier design notes")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Design steps" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Architecture diagram" })).toHaveCount(1);
  expect((await saved(app)).answer).toBe(earlier);

  for (const stages of [["behavioral"], ["data-modeling"]]) {
    const own = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: `A ${stages[0]} question`, stages });
    await page.goto(`${app.base}/#/questions/${encodeURIComponent(own.id)}`);
    // The bank read its list before this question was added.
    await page.reload();
    await expect(page.getByRole("heading", { name: `A ${stages[0]} question` })).toBeVisible();
    await expect(page.getByLabel("Your answer")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Design steps" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Architecture diagram" })).toHaveCount(stages[0] === "data-modeling" ? 1 : 0);
  }
});

test("the steps fit a phone, and a step's button moves to it", async ({ page, t }) => {
  const app = await startApp(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(bank(app));
  await group(page, "Functional requirements").getByRole("button", { name: "Add functional requirement" }).click();
  await page.keyboard.type("Customers register a URL for the events they want to receive from us");
  await page.getByRole("navigation", { name: "Design steps" }).getByRole("button", { name: /Deep dives/ }).press("Enter");
  await expect(page.getByRole("region", { name: "6. Deep dives" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "6. Deep dives" })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("clearing one drawing leaves the other, from the menu and from the key, and the section stays for the visit", async ({ page, t }) => {
  const app = await startApp(t);
  await page.goto(bank(app));
  const flow = page.getByRole("region", { name: "Data flow diagram" });
  const architecture = page.getByRole("region", { name: "Architecture diagram" });
  await page.getByRole("button", { name: "Add data flow" }).click();
  await drawQueue(page, flow);
  await drawQueue(page, architecture);
  const count = async (address: string) => (await app.api<{ elements: unknown[] } | null>("GET", `/api/questions/${QUESTION}/${address}`))?.elements.length ?? 0;
  await expect.poll(() => count("flow-diagram")).toBeGreaterThan(0);
  await expect.poll(() => count("diagram")).toBeGreaterThan(0);
  const drawn = { flow: await count("flow-diagram"), architecture: await count("diagram") };
  const dialogs = page.locator("dialog");

  await architecture.getByTestId("main-menu-trigger").click();
  await page.getByRole("button", { name: "Clear canvas" }).or(page.getByRole("menuitem", { name: "Clear canvas" })).click();
  await expect(dialogs).toHaveCount(1);
  await expect(dialogs).toContainText("architecture diagram");
  // Excalidraw's own confirmation, which the two editors share, never opens.
  await expect(page.locator(".confirm-dialog")).toHaveCount(0);
  await dialogs.getByRole("button", { name: "Clear canvas" }).click();
  await expect.poll(() => count("diagram")).toBe(0);
  expect(await count("flow-diagram")).toBe(drawn.flow);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => count("diagram")).toBe(drawn.architecture);

  await flow.locator("canvas").last().click({ position: { x: 600, y: 420 } });
  await page.keyboard.press("ControlOrMeta+Backspace");
  await expect(dialogs).toHaveCount(1);
  await expect(page.locator(".confirm-dialog")).toHaveCount(0);
  await dialogs.getByRole("button", { name: "Keep" }).click();
  await expect(dialogs).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Backspace");
  await expect(dialogs).toContainText("data flow diagram");
  await dialogs.getByRole("button", { name: "Clear canvas" }).click();
  await expect.poll(() => count("flow-diagram")).toBe(0);
  expect(await count("diagram")).toBe(drawn.architecture);

  // View mode offers no clearing, by menu or by key.
  const toggleViewMode = async () => {
    await architecture.locator("canvas").last().click({ position: { x: 600, y: 420 } });
    await page.keyboard.press("Alt+r");
  };
  await toggleViewMode();
  await architecture.getByTestId("main-menu-trigger").click();
  await expect(page.getByTestId("dropdown-menu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear canvas" }).or(page.getByRole("menuitem", { name: "Clear canvas" }))).toHaveCount(0);
  await page.keyboard.press("Escape");
  await architecture.locator("canvas").last().click({ position: { x: 600, y: 420 } });
  await page.keyboard.press("ControlOrMeta+Backspace");
  await expect(dialogs).toHaveCount(0);
  expect(await count("diagram")).toBe(drawn.architecture);
  await toggleViewMode();

  // Nor while the editor waits for an element to link to.
  await architecture.locator("canvas").last().click({ position: { x: 260, y: 200 } });
  await page.keyboard.press("ControlOrMeta+k");
  await architecture.getByRole("button", { name: "Link to object" }).click();
  await architecture.getByTestId("main-menu-trigger").press("Space");
  await expect(page.getByTestId("dropdown-menu")).toBeVisible();
  await expect(page.getByRole("button", { name: "Clear canvas" }).or(page.getByRole("menuitem", { name: "Clear canvas" }))).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Backspace");
  await expect(dialogs).toHaveCount(0);
  expect(await count("diagram")).toBe(drawn.architecture);

  // Emptied, both optional sections stay until the question is opened again.
  await page.getByRole("button", { name: "Add out of scope" }).click();
  await page.keyboard.type("Billing");
  const excluded = group(page, "Out of scope");
  await excluded.getByRole("button", { name: "Remove Billing" }).click();
  await expect(excluded.getByRole("button", { name: "Add out-of-scope item" })).toBeFocused();
  const words = page.getByLabel("Data flow", { exact: true });
  await words.fill("Queue");
  await words.fill("");
  await expect(words).toBeFocused();
  await expect(flow).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Add data flow" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add out of scope" })).toBeVisible();
  await expect(flow).toHaveCount(0);
});

test("every step entered in the page is still there after a restart and after a restore", async ({ page, t }) => {
  const home = tempHome(t);
  const first = await startApp(t, { home });
  await page.goto(bank(first));
  const add = async (list: string, button: string, text: string) => {
    await group(page, list).getByRole("button", { name: button }).click();
    await page.keyboard.type(text);
  };
  await add("Functional requirements", "Add functional requirement", "Register a URL");
  await group(page, "Functional requirements").getByRole("checkbox", { name: "Answered: Register a URL" }).check();
  await add("Non-functional requirements", "Add non-functional requirement", "Deliver within 5 seconds");
  await page.getByRole("button", { name: "Add out of scope" }).click();
  await page.keyboard.type("Billing");
  await first.api("PUT", `/api/questions/${QUESTION}/design/high-level`, { body: "A queue per customer" });
  const words = { "Core entities": "Endpoint, Event, Attempt", API: "POST /endpoints", "Data flow": "Event, queue, worker", "Deep dives": "Retry with backoff" };
  await page.getByRole("button", { name: "Add data flow" }).click();
  for (const [label, text] of Object.entries(words)) await page.getByLabel(label, { exact: true }).fill(text);
  await drawQueue(page, page.getByRole("region", { name: "Data flow diagram" }));
  await drawQueue(page, page.getByRole("region", { name: "Architecture diagram" }));

  const everything = async (app: App) => {
    const { design, drawings } = await saved(app);
    return {
      design, drawings,
      flow: await app.api("GET", `/api/questions/${QUESTION}/flow-diagram`),
      architecture: await app.api("GET", `/api/questions/${QUESTION}/diagram`),
    };
  };
  await expect.poll(async () => Object.values((await saved(first)).design).filter(Boolean).length).toBe(8);
  await expect(page.getByText("Saving…")).toHaveCount(0);
  await expect.poll(async () => (await saved(first)).drawings).toEqual({ architecture: true, flow: true });
  // Leaving the page sends whatever a drawing's delay still holds.
  await page.getByRole("link", { name: "Workspace" }).click();
  const entered = await everything(first);
  const backup = Buffer.from(await (await first.raw("GET", "/api/backup")).arrayBuffer());
  await first.stop();

  const restarted = await startApp(t, { home });
  expect(await everything(restarted)).toEqual(entered);
  const empty = await startApp(t);
  expect((await empty.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status).toBe(200);
  expect(await everything(empty)).toEqual(entered);

  await page.goto(bank(empty));
  await expect(page.getByRole("checkbox", { name: "Answered: Register a URL" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Answered: Deliver within 5 seconds" })).not.toBeChecked();
  await expect.poll(() => texts(group(page, "Out of scope"))).toEqual(["Billing"]);
  for (const [label, text] of Object.entries(words)) await expect(page.getByLabel(label, { exact: true })).toHaveValue(text);
  await page.getByText("Earlier design notes").click();
  await expect(page.getByText("A queue per customer")).toBeVisible();
  for (const name of ["Data flow diagram", "Architecture diagram"]) await expect(page.getByRole("region", { name }).locator("canvas").last()).toBeVisible();
});

test("issue 42: the saved architecture remains editable at wide and narrow widths without extra copy", async ({ page, t }) => {
  const app = await startApp(t);
  await app.api("PUT", `/api/questions/${QUESTION}/design/api`, { body: "POST /events" });
  await app.api("PUT", `/api/questions/${QUESTION}/design/high-level`, { body: "Keep retries in a durable queue.\nRetain failures." });
  await app.api("PUT", `/api/questions/${QUESTION}/flow-diagram`, SCENE);
  const drawing = page.getByRole("region", { name: "Architecture diagram" });
  await page.goto(bank(app));
  const marker = page.getByRole("navigation", { name: "Design steps" }).getByRole("button", { name: /High-level design/ });
  await expect(marker).not.toHaveClass(/step-filled/);
  await app.api("PUT", `/api/questions/${QUESTION}/diagram`, SCENE);
  await page.reload();
  await expect(marker).toHaveClass(/step-filled/);
  const step = page.getByRole("region", { name: "5. High-level design" });
  await expect(step.getByRole("heading", { name: "5. High-level design" })).toBeVisible();
  await expect(step.getByRole("heading", { name: "Architecture diagram" })).toHaveCount(0);
  await expect(step.getByText("10–15 min")).toHaveCount(0);
  await expect(step.getByLabel("Design notes")).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Draw the path for each call" })).toHaveCount(0);
  await page.getByText("Earlier design notes").click();
  const legacy = page.getByText("Keep retries in a durable queue.");
  await expect(legacy).toBeVisible();
  const disclosure = page.locator("details").filter({ hasText: "Earlier design notes" });
  expect((await legacy.boundingBox())!.x - (await disclosure.boundingBox())!.x).toBeGreaterThanOrEqual(12);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(drawing.locator("canvas").last()).toBeVisible();
    const diagramBox = (await drawing.boundingBox())!;
    const fullSizeBox = (await drawing.getByRole("button", { name: "Full size" }).boundingBox())!;
    expect(diagramBox.x + diagramBox.width - (fullSizeBox.x + fullSizeBox.width)).toBeLessThan(20);
    await drawing.locator("canvas").last().scrollIntoViewIfNeeded();
    const canvas = drawing.locator("canvas").last();
    const box = (await canvas.boundingBox())!;
    await canvas.click({ position: { x: box.width - 40, y: box.height - 80 } });
    await page.keyboard.press("r");
    // The rectangle tool opens a properties panel over part of the canvas.
    const point = await canvas.evaluate((element) => {
      const box = element.getBoundingClientRect();
      for (let y = 120; y < box.height - 80; y += 20) {
        for (let x = 20; x < box.width - 80; x += 20) {
          if ([[0, 0], [60, 0], [0, 50], [60, 50]].every(([dx, dy]) => document.elementFromPoint(box.x + x + dx!, box.y + y + dy!) === element)) return { x: box.x + x, y: box.y + y };
        }
      }
      throw new Error("No unobstructed canvas area for drawing");
    });
    const savedDrawing = page.waitForResponse((response) => response.url().endsWith(`/api/questions/${QUESTION}/diagram`) && response.request().method() === "PUT" && response.ok());
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 60, point.y + 50, { steps: 4 });
    await page.mouse.up();
    await savedDrawing;
    await expect(drawing.getByText("Saved on this computer")).toBeVisible();
    const savedDiagramBox = (await drawing.boundingBox())!;
    const savedFullSizeBox = (await drawing.getByRole("button", { name: "Full size" }).boundingBox())!;
    expect(savedDiagramBox.x + savedDiagramBox.width - (savedFullSizeBox.x + savedFullSizeBox.width)).toBeLessThan(20);
    const count = width === 1440 ? 2 : 3;
    await expect.poll(async () => (await app.api<{ elements: unknown[] }>("GET", `/api/questions/${QUESTION}/diagram`)).elements.length).toBe(count);
    await page.reload();
    await expect(drawing.locator("canvas").last()).toBeVisible();
    expect((await app.api<{ elements: unknown[] }>("GET", `/api/questions/${QUESTION}/diagram`)).elements).toHaveLength(count);
  }
  expect((await app.api<{ elements: unknown[] }>("GET", `/api/questions/${QUESTION}/diagram`)).elements).toHaveLength(3);
  expect(await app.api("GET", `/api/questions/${QUESTION}/flow-diagram`)).toMatchObject({ elements: SCENE.elements });
  await expect(page.getByLabel("API", { exact: true })).toHaveValue("POST /events");
  expect((await saved(app)).design["high-level"]).toBe("Keep retries in a durable queue.\nRetain failures.");
});

test("changing a question's type changes its editors without changing its stage", async ({ page, t }) => {
  const app = await startApp(t);
  const own = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "A limiter question", stages: ["behavioral"] });
  await page.goto(`${app.base}/#/questions/${encodeURIComponent(own.id)}`);
  await expect(page.getByLabel("Your answer")).toBeVisible();
  const change = async (type: string) => {
    await page.getByRole("button", { name: "Edit type" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Question type", { exact: true }).selectOption(type);
    await dialog.getByRole("button", { name: "Save type" }).click();
    expect((await app.api<QuestionDetail>("GET", `/api/questions/${encodeURIComponent(own.id)}`)).stages).toEqual(["behavioral"]);
  };
  const steps = page.getByRole("navigation", { name: "Design steps" });
  await change("system-design");
  await expect(steps).toBeVisible();
  await expect(page.getByLabel("Your answer")).toHaveCount(0);
  await page.getByLabel("API", { exact: true }).fill("POST /limits");
  await page.getByRole("button", { name: "Add data flow" }).click();
  const flow = page.getByRole("region", { name: "Data flow diagram" });
  await drawQueue(page, flow);
  await expect(flow.getByText("Saved on this computer")).toBeVisible();

  await change("behavioral");
  await expect(page.getByLabel("Your answer")).toBeVisible();
  await expect(steps).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Architecture diagram" })).toHaveCount(0);
  await expect(page.getByLabel("API", { exact: true })).toHaveCount(0);
  await page.getByText("Saved design steps").click();
  await expect(page.getByText("POST /limits")).toBeVisible();
  await expect(flow.locator("canvas").last()).toBeVisible();

  await change("system-design");
  await expect(page.getByLabel("API", { exact: true })).toHaveValue("POST /limits");
  await expect(flow.locator("canvas").last()).toBeVisible();
});
