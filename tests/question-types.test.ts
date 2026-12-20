// Intent: INR-119 keeps type separate from stage and preserves question IDs and work through upgrades and catalog refreshes.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openDatabase } from "../server/db.ts";
import { parseCatalog, readBundledCatalog, syncCatalog } from "../server/catalog.ts";
import { addQuestion, listQuestions, questionDetail, reclassifyQuestion, saveAnswer } from "../server/questions.ts";
import { SCENE, startApp } from "./support.ts";

test("legacy upgrades and catalog refresh preserve question identity and work while keeping ambiguous stages unclassified", () => {
  const db = new DatabaseSync(":memory:");
  try {
    openDatabase(db);
    db.exec("ALTER TABLE questions DROP COLUMN type; PRAGMA user_version = 7;");
    const insert = db.prepare("INSERT INTO questions (id, origin, prompt, roles, topics, stages, created_at) VALUES (?, 'private', ?, '[\"Any role\"]', '[]', ?, '2026-01-01')");
    insert.run("own:design", "Design a delivery service", '["system-design"]');
    insert.run("own:broad", "Discuss an engineering tradeoff", '["screen"]');
    insert.run("own:ambiguous", "Discuss a difficult tradeoff", '["screen","behavioral"]');
    db.prepare("INSERT INTO answers VALUES (?, ?, ?)").run("own:ambiguous", "Earlier answer", "2026-01-01");
    db.prepare("INSERT INTO diagrams VALUES (?, ?, ?)").run("own:ambiguous", '{"type":"excalidraw","elements":[]}', "2026-01-01");
    db.prepare("INSERT INTO design_parts VALUES (?, ?, ?, ?)").run("own:ambiguous", "flow-diagram", '{"type":"excalidraw","elements":[]}', "2026-01-01");
    db.prepare("INSERT INTO design_parts VALUES (?, ?, ?, ?)").run("own:ambiguous", "api", "POST /events", "2026-01-01");
    db.prepare("INSERT INTO companies (id, name, created_at) VALUES (?, ?, ?)").run("company:alder", "Alder Labs", "2026-01-01");
    db.prepare("INSERT INTO company_questions (company_id, question_id, ord, practiced_at, note) VALUES (?, ?, ?, ?, ?)").run("company:alder", "own:ambiguous", 0, "2026-01-01", "Discuss recovery");
    db.prepare("INSERT INTO practice_log (question_id, company, round, at) VALUES (?, ?, ?, ?)").run("own:ambiguous", "Alder Labs", "Screen", "2026-01-01");
    openDatabase(db);
    assert.deepEqual(listQuestions(db).map(({ id, type }) => [id, type]), [["own:design", "system-design"], ["own:broad", "unclassified"], ["own:ambiguous", "unclassified"]]);
    reclassifyQuestion(db, "own:ambiguous", "ai-coding");
    assert.equal(questionDetail(db, "own:ambiguous").answer, "Earlier answer");
    assert.deepEqual(questionDetail(db, "own:ambiguous").stages, ["screen", "behavioral"]);
    assert.equal(questionDetail(db, "own:ambiguous").design.api, "POST /events");
    assert.deepEqual(questionDetail(db, "own:ambiguous").drawings, { architecture: true, flow: true });
    assert.equal(questionDetail(db, "own:ambiguous").heldBy[0]!.note, "Discuss recovery");
    assert.equal(questionDetail(db, "own:ambiguous").heldBy[0]!.practicedAt, "2026-01-01");
    assert.equal(questionDetail(db, "own:ambiguous").practiced[0]!.company, "Alder Labs");
    const catalog = readBundledCatalog();
    const explicit = { ...catalog.questions[0]!, type: "coding" as const };
    const ambiguous = { ...catalog.questions[1]!, stages: ["screen" as const, "behavioral" as const] };
    syncCatalog(db, parseCatalog({ ...catalog, questions: [explicit, ambiguous] }));
    assert.equal(questionDetail(db, explicit.id).type, "coding");
    assert.equal(questionDetail(db, ambiguous.id).type, "unclassified");
    saveAnswer(db, ambiguous.id, "Retired answer");
    saveAnswer(db, explicit.id, "Catalog answer");
    const own = addQuestion(db, { prompt: "Review generated tests", roles: [], topics: [], stages: ["take-home"], type: "ai-coding" });
    syncCatalog(db, parseCatalog({ ...catalog, version: catalog.version + 1, questions: [explicit] }));
    assert.equal(questionDetail(db, explicit.id).type, "coding");
    assert.equal(questionDetail(db, explicit.id).answer, "Catalog answer");
    assert.equal(questionDetail(db, ambiguous.id).retired, true);
    assert.equal(questionDetail(db, ambiguous.id).answer, "Retired answer");
    assert.equal(questionDetail(db, own).type, "ai-coding");
    assert.equal(questionDetail(db, "own:ambiguous").type, "ai-coding");
    assert.throws(() => reclassifyQuestion(db, explicit.id, "behavioral"), /read-only/);
  } finally { db.close(); }
});

test("a backup restores a reclassified question with both drawings and its earlier work", async (t) => {
  const source = await startApp(t);
  const made = await source.api("POST", "/api/questions", { prompt: "Design a reliable event delivery service", stages: ["system-design"], type: "system-design" });
  const base = `/api/questions/${encodeURIComponent(made.id)}`;
  await source.api("PUT", `${base}/answer`, { body: "Write events before sending them." });
  await source.api("PUT", `${base}/design/api`, { body: "POST /events" });
  const flow = { ...SCENE, elements: [{ ...SCENE.elements[0]!, id: "flow" }] };
  await source.api("PUT", `${base}/diagram`, SCENE);
  await source.api("PUT", `${base}/flow-diagram`, flow);
  await source.api("PUT", `${base}/type`, { type: "coding" });
  const bytes = await (await source.raw("GET", "/api/backup")).arrayBuffer();
  const target = await startApp(t);
  const response = await target.raw("POST", "/api/restore", { body: new Uint8Array(bytes) });
  assert.equal(response.status, 200);
  const restored = await target.api("GET", base);
  assert.equal(restored.id, made.id);
  assert.equal(restored.type, "coding");
  assert.deepEqual(restored.stages, ["system-design"]);
  assert.equal(restored.answer, "Write events before sending them.");
  assert.equal(restored.design.api, "POST /events");
  assert.deepEqual(await target.api("GET", `${base}/diagram`), SCENE);
  assert.deepEqual(await target.api("GET", `${base}/flow-diagram`), flow);
});
