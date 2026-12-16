// Intent: a design question's steps and both drawings belong to the question, so
// every company and job sees them, its lists show that work exists, and the
// work is neither lost with a retired catalog question nor left after a delete.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PUBLIC_CATALOG_URL } from "../server/app.ts";
import { readBundledCatalog } from "../server/catalog.ts";
import type { CompanyDetail, PositionDetail, QuestionDetail } from "../shared/types.ts";
import { position, recordedWeb, SCENE, startApp, type App } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const save = (app: App, part: string, body: string, id = QUESTION) => app.api("PUT", `/api/questions/${encodeURIComponent(id)}/design/${part}`, { body });
const detail = (app: App, id = QUESTION) => app.api<QuestionDetail>("GET", `/api/questions/${encodeURIComponent(id)}`);
const line = (text: string) => JSON.stringify([{ id: "a", text, done: false }]);

/** How the job and the company each list the question. */
async function listed(app: App, job: PositionDetail) {
  await app.api("PUT", `/api/companies/${job.companyId}/questions/${QUESTION}`);
  const inJob = (await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).rounds.flatMap((r) => r.questions).find((q) => q.id === QUESTION)!;
  const inCompany = (await app.api<CompanyDetail>("GET", `/api/companies/${job.companyId}`)).questions.find((q) => q.id === QUESTION)!;
  return [inJob, inCompany].map(({ hasAnswer, hasDiagram }) => ({ hasAnswer, hasDiagram }));
}

test("a question with only step work, or only a data flow drawing, is listed as holding it in a job, a company and the bank", async (t) => {
  const app = await startApp(t);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await save(app, "non-functional", line("Never lose an accepted event"));
  assert.deepEqual(await listed(app, job), [{ hasAnswer: true, hasDiagram: false }, { hasAnswer: true, hasDiagram: false }]);
  await save(app, "non-functional", "");
  await app.api("PUT", `/api/questions/${QUESTION}/flow-diagram`, SCENE);
  assert.deepEqual(await listed(app, job), [{ hasAnswer: false, hasDiagram: true }, { hasAnswer: false, hasDiagram: true }]);
  const inBank = await detail(app);
  assert.deepEqual([inBank.hasDiagram, inBank.drawings], [true, { architecture: false, flow: true }]);
  // The data flow drawing is its own, and emptying it leaves no trace.
  assert.equal(await app.api("GET", `/api/questions/${QUESTION}/diagram`), null);
  await app.api("PUT", `/api/questions/${QUESTION}/flow-diagram`, { ...SCENE, elements: [] });
  assert.equal((await detail(app)).hasDiagram, false);
});

test("blank requirements or text are not kept, and a part the page could not read back is refused", async (t) => {
  const app = await startApp(t);
  await save(app, "functional", line("   "));
  await save(app, "entities", " \n ");
  const blank = await detail(app);
  assert.deepEqual([blank.hasAnswer, blank.design.entities], [false, ""]);
  await save(app, "functional", line("Resend a failed delivery"));
  await assert.rejects(save(app, "functional", "Resend a failed delivery"), { status: 400 });
  await assert.rejects(save(app, "functional", JSON.stringify([{ text: "no id" }])), { status: 400 });
  await assert.rejects(save(app, "capacity", "10,000 events a second"), { status: 404 });
  assert.equal((await detail(app)).design.functional, line("Resend a failed delivery"));
});

test("a retired catalog question keeps its step work, and deleting an own question deletes it", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await save(app, "api", "POST /events");
  const released = readBundledCatalog();
  web.set(PUBLIC_CATALOG_URL, web.json({ ...released, version: released.version + 1, questions: released.questions.filter((q) => q.id !== QUESTION) }));
  await app.api("POST", "/api/catalog/refresh");
  assert.equal((await detail(app)).design.api, "POST /events");

  const own = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Design a rate limiter.", stages: ["system-design"] });
  await save(app, "entities", "Client, Bucket", own.id);
  await app.api("DELETE", `/api/questions/${encodeURIComponent(own.id)}`);
  assert.equal(app.workspace.db.prepare("SELECT count(*) AS n FROM design_parts WHERE question_id = ?").get(own.id)!.n, 0);
});
