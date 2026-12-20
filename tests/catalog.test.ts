// Intent: the public release carries allowlisted question fields only, and a
// catalog update never disturbs private work.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { nextRelease, readSources } from "../scripts/build-catalog.ts";
import { privateReason } from "../scripts/check-public.ts";
import { PUBLIC_CATALOG_URL } from "../server/app.ts";
import { BUNDLED_CATALOG, parseCatalog, readBundledCatalog } from "../server/catalog.ts";
import type { Catalog, CatalogQuestion } from "../shared/types.ts";
import { position, recordedWeb, SCENE, startApp, tempHome } from "./support.ts";

const released = readBundledCatalog();

test("the shipped release has no field beyond the public list", () => {
  const fields = new Set<string>();
  const walk = (value: unknown, path: string) => {
    if (Array.isArray(value)) value.forEach((item) => walk(item, `${path}[]`));
    else if (typeof value === "object" && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        fields.add(`${path}${key}`);
        walk(inner, `${path}${key}.`);
      }
    }
  };
  // The file people download, not what the reader makes of it.
  walk(JSON.parse(readFileSync(BUNDLED_CATALOG, "utf8")), "");
  const allowed = [
    "format", "version", "questions",
    ...["id", "prompt", "roles", "topics", "stages", "type", "source", "license", "companies"].map((key) => `questions.[]${key}`),
    ...["kind", "name", "url"].map((key) => `questions.[]source.${key}`),
    ...["name", "stage", "sourceUrl"].map((key) => `questions.[]companies.[]${key}`),
  ];
  assert.deepEqual([...fields].filter((field) => !allowed.includes(field)), []);
  assert.ok(released.questions.length >= 50);
});

const withQuestion = (change: object): unknown => ({ ...released, questions: [{ ...released.questions[0], ...change }] });

test("a private field is rejected at every depth of a release", () => {
  for (const field of ["answer", "diagram", "note", "resume", "score", "practicedAt"]) {
    assert.throws(() => parseCatalog(withQuestion({ [field]: "x" })), new RegExp(`"${field}" is not a public field`));
  }
  assert.throws(() => parseCatalog({ ...released, profile: "maya" }), /"profile" is not a public field/);
  assert.throws(() => parseCatalog(withQuestion({ source: { kind: "original", name: "x", email: "a@b.c" } })), /"email" is not a public field/);
  const company = { name: "Alder Labs", stage: "screen", sourceUrl: "https://example.com/process" };
  assert.throws(() => parseCatalog(withQuestion({ companies: [{ ...company, appliedOn: "2026-12-01" }] })), /"appliedOn" is not a public field/);
  assert.equal(parseCatalog(withQuestion({ companies: [company] })).questions[0]!.companies[0]!.name, "Alder Labs");
  assert.equal(parseCatalog(withQuestion({ type: "coding" })).questions[0]!.type, "coding");
});

test("licensed text and company stages need a public source address", () => {
  assert.throws(() => parseCatalog(withQuestion({ source: { kind: "licensed", name: "A book" } })), /source url/);
  assert.throws(() => parseCatalog(withQuestion({ companies: [{ name: "Alder Labs", stage: "screen" }] })), /"sourceUrl" is missing/);
  assert.throws(() => parseCatalog(withQuestion({ companies: [{ name: "Alder Labs", stage: "screen", sourceUrl: "my own notes" }] })), /https address/);
});

test("a private field in a source file stops the build", (t) => {
  const dir = join(tempHome(t), "source");
  mkdirSync(dir);
  const { source, license, companies: _, ...question } = released.questions[0]!;
  const write = (file: object) => writeFileSync(join(dir, "screen.json"), JSON.stringify(file));
  write({ source, license, questions: [question] });
  assert.equal(readSources(dir)[0]!.id, question.id);
  write({ source, license, questions: [{ ...question, answer: "mine" }] });
  assert.throws(() => readSources(dir), /"answer" is not a public field/);
  write({ source, license, owner: "maya", questions: [question] });
  assert.throws(() => readSources(dir), /"owner" is not a public field/);
});

test("the release version rises only when the questions change", () => {
  assert.equal(nextRelease(released.questions, released).version, released.version);
  assert.equal(nextRelease(released.questions.slice(1), released).version, released.version + 1);
});

const updated = (change: (questions: CatalogQuestion[]) => CatalogQuestion[]): Catalog => ({
  ...released, version: released.version + 1, questions: change(structuredClone(released.questions)),
});

test("a catalog update keeps answers, drawings and links, and keeps the prompt of a retired question", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  const kept = "behavioral-disagreement";
  const retired = "design-webhook-delivery";
  const unused = "final-questions-for-us";
  for (const id of [kept, retired]) await app.api("PUT", `/api/questions/${id}/answer`, { body: `answer for ${id}` });
  await app.api("PUT", `/api/questions/${retired}/diagram`, SCENE);
  const own = await app.api("POST", "/api/questions", { prompt: "My own question", stages: ["screen"] });
  const before = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  assert.ok(before.rounds.some((round) => round.questions.some((q) => q.id === retired)));

  const next = updated((questions) =>
    questions
      .filter((q) => q.id !== retired && q.id !== unused)
      .map((q) => (q.id === kept ? { ...q, prompt: "Describe a disagreement at work." } : q)),
  );
  web.set(PUBLIC_CATALOG_URL, web.json(next));
  const result = await app.api("POST", "/api/catalog/refresh");
  assert.deepEqual({ updated: result.updated, version: result.version, retired: result.retired }, { updated: true, version: next.version, retired: 2 });

  const reworded = await app.api("GET", `/api/questions/${kept}`);
  assert.equal(reworded.prompt, "Describe a disagreement at work.");
  assert.equal(reworded.answer, `answer for ${kept}`);
  const old = await app.api("GET", `/api/questions/${retired}`);
  assert.equal(old.retired, true);
  assert.equal(old.prompt, "Design a webhook delivery service.");
  assert.equal(old.answer, `answer for ${retired}`);
  assert.deepEqual(await app.api("GET", `/api/questions/${retired}/diagram`), SCENE);
  assert.equal((await app.api("GET", `/api/questions/${own.id}`)).prompt, "My own question");
  await assert.rejects(app.api("GET", `/api/questions/${unused}`), { status: 404 });
  const after = await app.api("GET", `/api/positions/${before.id}`);
  assert.deepEqual(after.rounds.map((r: any) => r.questions.map((q: any) => q.id)), before.rounds.map((r) => r.questions.map((q) => q.id)));

  const sent = web.requests.filter((request) => request.url.includes("raw.githubusercontent.com"));
  assert.deepEqual(sent.map((request) => request.url), ["https://raw.githubusercontent.com/robots.txt", PUBLIC_CATALOG_URL]);
});

test("a published file that breaks the public field rule is refused whole", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  const bad = { ...released, version: released.version + 1, questions: [{ ...released.questions[0], answer: "leaked" }] };
  web.set(PUBLIC_CATALOG_URL, web.json(bad));
  await assert.rejects(app.api("POST", "/api/catalog/refresh"), /could not be read/);
  assert.equal((await app.api("GET", "/api/workspace")).catalogVersion, released.version);
});

test("private files are recognized by content as well as by name", () => {
  assert.equal(privateReason("server/db.ts", Buffer.from("export {}")), null);
  assert.match(privateReason("notes/old.bin", Buffer.from("SQLite format 3\0rest"))!, /database/);
  assert.match(privateReason("docs/example.txt", Buffer.from("%PDF-1.7"))!, /PDF/);
  assert.match(privateReason("drawing.json", Buffer.from('{\n  "type": "excalidraw"'))!, /drawing/);
  assert.match(privateReason("me.roundbook-backup", Buffer.from(""))!, /private work/);
});
