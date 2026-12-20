// Intent: the approved research plan saves only selected items without changing existing preparation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { CompanyDetail, QuestionDetail } from "../shared/types.ts";
import type { ResearchItem, SavedResearch } from "../shared/research.ts";
import { startApp, tempHome } from "./support.ts";

const source = { name: "Microsoft", url: "https://www.microsoft.com/en-us/about/values", checkedOn: "2026-12-16", interviewDate: "", postDate: "", employer: "Microsoft", role: "", level: "", stage: "", theme: "" };
const value: ResearchItem = { selected: true, kind: "value", evidence: "official-value", label: "Respect", note: "Listen to other perspectives.", permission: "original", source, stage: "", questionId: "" };
const own: ResearchItem = { selected: true, kind: "question", evidence: "original", label: "How would you design a notification service?", note: "", permission: "original", source: { ...source, name: "", url: "" }, stage: "system-design", questionId: "" };

test("selected research saves atomically and waits outside rounds without changing existing work", async (t) => {
  const app = await startApp(t);
  const c = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft", culture: "My own culture notes." });
  await app.api("POST", `/api/companies/${c.id}/roles`, { name: "Backend Engineer" });
  const existing = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "Tell me about a difficult tradeoff.", roles: [], topics: [], stages: ["behavioral"] });
  await app.api("PUT", `/api/companies/${c.id}/questions/${existing.id}`);
  await app.api("PUT", `/api/questions/${existing.id}/answer`, { body: "I explained the tradeoff to the team." });
  const before = await app.api<CompanyDetail>("GET", `/api/companies/${c.id}`);
  const saved = await app.api<SavedResearch[]>("POST", `/api/companies/${c.id}/research`, { items: [value, own, { ...own, selected: false, label: "Unchecked prompt" }] });
  assert.equal(saved.length, 2);
  const after = await app.api<CompanyDetail>("GET", `/api/companies/${c.id}`);
  assert.equal(after.culture, before.culture);
  assert.deepEqual(after.processes, before.processes);
  assert.deepEqual(after.notInRound.map((q) => q.prompt), [own.label]);
  assert.equal((await app.api<QuestionDetail>("GET", `/api/questions/${existing.id}`)).answer, "I explained the tradeoff to the team.");
  assert.equal((await app.api<SavedResearch[]>("POST", `/api/companies/${c.id}/research`, { items: [value, own] })).length, 2);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${c.id}`)).questions.length, 2);
  const nextRole = await app.api<CompanyDetail>("POST", `/api/companies/${c.id}/roles`, { name: "Platform Engineer" });
  const importedId = saved.find((item) => item.kind === "question")!.questionId;
  assert.ok(nextRole.notInRound.some((question) => question.id === importedId));
  const process = nextRole.processes.find((p) => p.roleIds.includes(nextRole.roles.find((r) => r.name === "Platform Engineer")!.id))!;
  const withRound = await app.api<CompanyDetail>("POST", `/api/processes/${process.id}/rounds`, { name: "Design exercise", stage: "system-design" });
  assert.ok(withRound.notInRound.some((question) => question.id === importedId));
  const round = withRound.processes.find((p) => p.id === process.id)!.rounds.find((r) => r.name === "Design exercise")!;
  const placed = await app.api<CompanyDetail>("PUT", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(importedId)}`);
  assert.ok(placed.processes.find((p) => p.id === process.id)!.rounds.find((r) => r.id === round.id)!.questions.some((question) => question.id === importedId));

  await assert.rejects(app.api("POST", `/api/companies/${c.id}/research`, { items: [{ ...value, label: "Integrity" }, { ...own, questionId: "missing-question" }] }), { status: 404 });
  assert.deepEqual(await app.api("GET", `/api/companies/${c.id}/research`), saved);
  assert.deepEqual(await app.api("POST", `/api/companies/${c.id}/research`, { items: [] }), saved);
});

test("a version 5 workspace gains research storage without changing company preparation", async (t) => {
  const home = tempHome(t);
  const first = await startApp(t, { home });
  const company = await first.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft", culture: "My notes remain separate." });
  await first.api("POST", `/api/companies/${company.id}/roles`, { name: "Backend Engineer" });
  const before = await first.api<CompanyDetail>("GET", `/api/companies/${company.id}`);
  const path = first.workspace.path;
  await first.stop();
  const db = new DatabaseSync(path);
  db.exec("DROP TABLE company_research_holds; DROP TABLE company_research; ALTER TABLE questions DROP COLUMN type; PRAGMA user_version = 5");
  db.close();
  const reopened = await startApp(t, { home });
  assert.deepEqual(await reopened.api("GET", `/api/companies/${company.id}`), before);
  assert.deepEqual(await reopened.api("GET", `/api/companies/${company.id}/research`), []);
  const added = await reopened.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Platform Engineer" });
  assert.equal(added.roles.length, 2);
});

test("research provenance and unplaced questions survive workspace backup and restore", async (t) => {
  const first = await startApp(t);
  const company = await first.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft", culture: "My notes remain separate." });
  const saved = await first.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [value, own] });
  const backup = new Uint8Array(await (await first.raw("GET", "/api/backup")).arrayBuffer());
  const restored = await startApp(t);
  assert.equal((await restored.raw("POST", "/api/restore", { body: backup })).status, 200);
  assert.deepEqual(await restored.api("GET", `/api/companies/${company.id}/research`), saved);
  const detail = await restored.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Backend Engineer" });
  assert.equal(detail.culture, "My notes remain separate.");
  assert.deepEqual(detail.notInRound.map((q) => q.prompt), [own.label]);
});

test("restricted material remains a reference and existing bank work is linked without changing it", async (t) => {
  const app = await startApp(t);
  const c = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft" });
  await app.api("POST", `/api/companies/${c.id}/roles`, { name: "Backend Engineer" });
  const q = await app.api<QuestionDetail>("POST", "/api/questions", { prompt: "How do you handle a failed deployment?", roles: [], topics: [], stages: ["system-design"] });
  await app.api("PUT", `/api/questions/${q.id}/answer`, { body: "Roll back safely and investigate." });
  const reference: ResearchItem = { selected: true, kind: "reference", evidence: "lead", label: "", note: "", permission: "link-only", source: { ...source, name: "Hello Interview", url: "https://www.hellointerview.com/guides/airbnb/g9" }, stage: "system-design", questionId: "" };
  const linked: ResearchItem = { ...own, label: q.prompt, questionId: q.id };
  const saved = await app.api<SavedResearch[]>("POST", `/api/companies/${c.id}/research`, { items: [reference, linked] });
  assert.equal(saved.length, 2);
  assert.equal(saved[0]!.label, "");
  assert.equal(saved[0]!.source.url, reference.source.url);
  const after = await app.api<CompanyDetail>("GET", `/api/companies/${c.id}`);
  assert.deepEqual(after.notInRound.map((item) => item.id), [q.id]);
  assert.equal(after.processes.flatMap((p) => p.rounds).flatMap((r) => r.questions).some((item) => item.id === q.id), false);
  assert.equal((await app.api<QuestionDetail>("GET", `/api/questions/${q.id}`)).answer, "Roll back safely and investigate.");
  await assert.rejects(app.api("POST", `/api/companies/${c.id}/research`, { items: [{ ...reference, label: "A copied question" }] }), { status: 400 });
});

test("matching prompts share one question while independent sources and dates remain separate", async (t) => {
  const app = await startApp(t);
  const company = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft" });
  const first = { ...own, source: { ...source, name: "Microsoft Careers", url: "https://careers.microsoft.com/", interviewDate: "2026-09-01" } };
  const second = { ...own, label: "How would you design a notification service", source: { ...source, name: "Microsoft Research", url: "https://www.microsoft.com/en-us/research/", interviewDate: "2026-10-01" } };
  const saved = await app.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [first, second] });
  assert.equal(saved.length, 2);
  assert.equal(saved[0]!.questionId, saved[1]!.questionId);
  assert.deepEqual(saved.map((item) => item.source.interviewDate), ["2026-09-01", "2026-10-01"]);
  assert.deepEqual(saved.map((item) => item.source.url), ["https://careers.microsoft.com/", "https://www.microsoft.com/en-us/research/"]);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${company.id}`)).questions.length, 1);
  const tracked = { ...first, source: { ...first.source, url: "https://careers.microsoft.com/?utm_source=newsletter#values" } };
  assert.equal((await app.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [tracked, second] })).length, 2);
});

test("research holds end after deliberate placement or removing and re-adding a company question", async (t) => {
  const app = await startApp(t);
  const company = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft" });
  const role = await app.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Backend Engineer" });
  const process = role.processes[0]!;
  const round = process.rounds.find((r) => r.stage === "system-design")!;
  const [saved] = await app.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [own] });
  const id = saved!.questionId;
  await app.api("PUT", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(id)}`);
  const later = await app.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Platform Engineer" });
  const laterProcess = later.processes.find((p) => p.roleIds.includes(later.roles.find((r) => r.name === "Platform Engineer")!.id))!;
  assert.ok(laterProcess.rounds.some((r) => r.questions.some((q) => q.id === id)));
  await app.api("DELETE", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(id)}`);
  const withRound = await app.api<CompanyDetail>("POST", `/api/processes/${process.id}/rounds`, { name: "Architecture discussion", stage: "system-design" });
  assert.ok(withRound.processes.find((p) => p.id === process.id)!.rounds.find((r) => r.name === "Architecture discussion")!.questions.some((q) => q.id === id));

  const second = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Airbnb" });
  const linked = { ...own, label: own.label, questionId: id };
  await app.api("POST", `/api/companies/${second.id}/research`, { items: [linked] });
  await app.api("DELETE", `/api/companies/${second.id}/questions/${encodeURIComponent(id)}`);
  const readded = await app.api<CompanyDetail>("PUT", `/api/companies/${second.id}/questions/${encodeURIComponent(id)}`);
  assert.deepEqual(readded.notInRound.map((q) => q.id), [id]);
  const another = await app.api<CompanyDetail>("POST", `/api/companies/${second.id}/roles`, { name: "Platform Engineer" });
  const newProcess = another.processes.find((p) => p.roleIds.includes(another.roles.find((r) => r.name === "Platform Engineer")!.id))!;
  assert.ok(newProcess.rounds.some((r) => r.questions.some((q) => q.id === id)));
});

test("removing a research record preserves waiting questions, answers and backup state", async (t) => {
  const app = await startApp(t);
  const company = await app.api<CompanyDetail>("POST", "/api/companies", { name: "Microsoft", culture: "My original notes." });
  const saved = await app.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [value, own] });
  const question = saved.find((item) => item.kind === "question")!;
  const official = saved.find((item) => item.kind === "value")!;
  await app.api("PUT", `/api/questions/${encodeURIComponent(question.questionId)}/answer`, { body: "Use a queue and retry failed deliveries." });
  const remaining = await app.api<SavedResearch[]>("DELETE", `/api/companies/${company.id}/research/${question.id}`);
  assert.deepEqual(remaining, [official]);
  const role = await app.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Backend Engineer" });
  assert.deepEqual(role.notInRound.map((q) => q.id), [question.questionId]);
  assert.equal(role.culture, "My original notes.");
  assert.equal((await app.api<QuestionDetail>("GET", `/api/questions/${encodeURIComponent(question.questionId)}`)).answer, "Use a queue and retry failed deliveries.");
  const reimported = await app.api<SavedResearch[]>("POST", `/api/companies/${company.id}/research`, { items: [own] });
  const restoredRecord = reimported.find((item) => item.kind === "question")!;
  assert.equal(restoredRecord.questionId, question.questionId);
  assert.equal((await app.api<CompanyDetail>("GET", `/api/companies/${company.id}`)).questions.length, 1);
  await app.api("DELETE", `/api/companies/${company.id}/research/${restoredRecord.id}`);
  assert.deepEqual(await app.api("DELETE", `/api/companies/${company.id}/research/${official.id}`), []);
  const backup = new Uint8Array(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  const restored = await startApp(t);
  assert.equal((await restored.raw("POST", "/api/restore", { body: backup })).status, 200);
  assert.deepEqual(await restored.api("GET", `/api/companies/${company.id}/research`), []);
  const another = await restored.api<CompanyDetail>("POST", `/api/companies/${company.id}/roles`, { name: "Platform Engineer" });
  assert.deepEqual(another.notInRound.map((q) => q.id), [question.questionId]);
});
