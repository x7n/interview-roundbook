// Intent: keep the general résumé, tailor copies of it, and keep the exact PDF
// that was sent no matter what is edited later.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { PositionDetail, Resume } from "../shared/types.ts";
import { renderResume } from "../server/pdf.ts";
import { recordSubmission } from "../server/resumes.ts";
import { generalResume, position, RESUME, startApp, type App } from "./support.ts";

const MAYA_MD = readFileSync(new URL("./fixtures/resume.md", import.meta.url));
const importFile = (app: App, name: string, body: Uint8Array | string) =>
  app.raw("POST", "/api/resumes/import", { body: typeof body === "string" ? body : new Uint8Array(body), headers: { "x-file-name": encodeURIComponent(name) } });

const pdf = async (app: App, path: string) => Buffer.from(await (await app.raw("GET", path)).arrayBuffer());

test("tailoring saves a new version and leaves the general résumé as it was", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const tailored = RESUME.replace("Maintained checkout; built", "Built");
  const { versionId } = await app.api("POST", `/api/positions/${job.id}/tailored`, { parentId: general, body: tailored, note: "Lead with delivery" });
  assert.equal((await app.api("GET", `/api/versions/${general}`)).body, RESUME.trimEnd());
  assert.equal((await app.api("GET", `/api/versions/${versionId}`)).body, tailored.trimEnd());
  const resumes = await app.api<Resume[]>("GET", "/api/resumes");
  assert.deepEqual(resumes.map((r) => [r.kind, r.name, r.versions.length]), [["general", "General", 1], ["tailored", "Alder Labs · Backend Engineer", 1]]);
  assert.equal(resumes[1]!.versions[0]!.parent, "General v1");
  assert.throws(() => app.workspace.db.exec("UPDATE resume_versions SET body = 'changed'"), /cannot be changed/);
});

test("the submitted PDF is the exported one, byte for byte, and later versions do not touch it", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const exported = await pdf(app, `/api/versions/${general}/pdf`);
  const sent = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: general, submittedOn: "2026-12-10", note: "Applied on their site" });
  const [record] = sent.submissions;
  assert.deepEqual([record!.version, record!.document, record!.submittedOn], ["General v1", "General-v1.pdf", "2026-12-10"]);
  const frozen = await pdf(app, `/api/files/${record!.fileId}`);
  assert.ok(frozen.equals(exported));
  assert.equal(record!.sha256, createHash("sha256").update(frozen).digest("hex"));

  const resumeId = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.id;
  await app.api("POST", `/api/resumes/${resumeId}/versions`, { body: "# Someone else entirely", parentId: general, note: "" });
  await app.api("PATCH", `/api/resumes/${resumeId}`, { name: "Renamed" });
  assert.ok((await pdf(app, `/api/files/${record!.fileId}`)).equals(frozen));
  assert.throws(() => app.workspace.db.exec("UPDATE files SET bytes = x'00'"), /cannot be changed/);
  assert.throws(() => app.workspace.db.exec("UPDATE submissions SET submitted_on = '2020-01-01'"), /cannot be changed/);
});

test("a PDF finished elsewhere can be the recorded one", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const outside = Buffer.concat([await pdf(app, `/api/versions/${general}/pdf`), Buffer.from("\n% edited elsewhere\n")]);
  const { fileId } = await (await app.raw("POST", "/api/files", { body: outside, headers: { "x-file-name": encodeURIComponent("Maya résumé.pdf") } })).json();
  const { submissions } = await app.api<PositionDetail>("POST", `/api/positions/${job.id}/submissions`, { fileId, resumeVersionId: general, submittedOn: "2026-12-11", note: "" });
  assert.deepEqual([submissions[0]!.document, submissions[0]!.version], ["Maya résumé.pdf", "General v1"]);
  assert.ok((await pdf(app, `/api/files/${fileId}`)).equals(outside));
  const notPdf = await app.raw("POST", "/api/files", { body: "hello" });
  assert.equal(notPdf.status, 415);
});

test("an exported résumé imports back with its sections, entries and bullets", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const bytes = await pdf(app, `/api/versions/${general}/pdf`);
  const imported = await (await app.raw("POST", "/api/resumes/import", { body: bytes, headers: { "x-file-name": "maya.pdf" } })).json();
  assert.equal(imported.text, RESUME.trim().replace("## Skills\nTypeScript", "## Technical Skills\n- TypeScript"));
  const { versionId } = await app.api("POST", "/api/resumes", { name: "Imported", body: imported.text, fileId: imported.fileId, note: "" });
  assert.ok(versionId);
  assert.ok((await pdf(app, `/api/files/${imported.fileId}`)).equals(bytes));
});

test("a character the PDF font cannot draw is reported instead of dropped", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app, "# 张伟\n\nEngineer in Łódź");
  const response = await app.raw("GET", `/api/versions/${version}/pdf`);
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /no drawing for 张 伟/);
});

test("a Markdown résumé imports, keeps its original, exports to PDF and survives a restore", async (t) => {
  const app = await startApp(t);
  const imported = await (await importFile(app, "maya.md", MAYA_MD)).json();
  assert.deepEqual([imported.kind, imported.name, imported.missing], ["markdown", "maya.md", []]);
  assert.match(imported.text, /^# Maya Okafor\nSenior Backend Engineer\n/);
  const { versionId } = await app.api("POST", "/api/resumes", { name: "General", body: imported.text, fileId: imported.fileId, note: "Imported from maya.md" });

  const original = await app.raw("GET", `/api/files/${imported.fileId}`);
  assert.match(original.headers.get("content-type")!, /^text\/markdown/);
  assert.ok(Buffer.from(await original.arrayBuffer()).equals(MAYA_MD));
  const exported = await pdf(app, `/api/versions/${versionId}/pdf`);
  assert.equal(exported.subarray(0, 5).toString(), "%PDF-");

  const saved = Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
  const target = await startApp(t);
  assert.equal((await target.raw("POST", "/api/restore", { body: new Uint8Array(saved) })).status, 200);
  const [resume] = await target.api<Resume[]>("GET", "/api/resumes");
  assert.equal(resume!.versions[0]!.fileId, imported.fileId);
  assert.equal((await target.api("GET", `/api/versions/${versionId}`)).body, imported.text);
  assert.ok(Buffer.from(await (await target.raw("GET", `/api/files/${imported.fileId}`)).arrayBuffer()).equals(MAYA_MD));
  assert.ok((await pdf(target, `/api/versions/${versionId}/pdf`)).equals(exported));
});

test("a Markdown file is chosen by its extension, whatever type the browser reports", async (t) => {
  const app = await startApp(t);
  for (const name of ["resume.MD", "resume.markdown", "My résumé.Markdown"]) {
    const response = await app.raw("POST", "/api/resumes/import", { body: "# Sam Lee\n\n## Skills\nGo", headers: { "x-file-name": encodeURIComponent(name), "content-type": "application/octet-stream" } });
    assert.equal(response.status, 200, name);
    assert.equal((await response.json()).text, "# Sam Lee\n\n## Skills\nGo");
  }
});

test("characters the PDF font lacks are named when a Markdown file is imported", async (t) => {
  const app = await startApp(t);
  const imported = await (await importFile(app, "sam.md", "# Sam Lee\n\n## Skills\nShipped it 🚀 and 张")).json();
  assert.deepEqual(imported.missing, ["🚀", "张"]);
});

test("files that cannot be a résumé are refused plainly and nothing is stored", async (t) => {
  const app = await startApp(t);
  const pdfBytes = await pdf(app, `/api/versions/${await generalResume(app)}/pdf`);
  const stored = () => (app.workspace.db.prepare("SELECT count(*) AS n FROM files").get() as { n: number }).n;
  const cases: [string, Uint8Array | string, number, RegExp][] = [
    ["empty.md", "", 422, /That file is empty/],
    ["blank.md", " \n\t\n", 422, /only blank space/],
    ["notes.md", "<!-- nothing yet -->\n---\n", 422, /no résumé text/],
    ["binary.md", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0xfe, 0x00]), 415, /not text/],
    ["controls.md", "# Sam Lee\u0001\u001b[0m\nGo", 415, /not text/],
    ["latin1.md", "# Sam Lee\u0085\nGo", 415, /not text/],
    ["scan.pdf", "not really a pdf", 415, /^That file is not a PDF\.$/],
    ["pdf-in-disguise.md", pdfBytes, 415, /not text/],
    ["resume.txt", "# Sam Lee", 415, /not a PDF or a Markdown file/],
    ["resume.docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 415, /not a PDF or a Markdown file/],
  ];
  for (const [name, body, status, message] of cases) {
    const response = await importFile(app, name, body);
    assert.equal(response.status, status, name);
    assert.match((await response.json()).error, message, name);
  }
  assert.equal(stored(), 0);
});

test("an imported Markdown original can never be recorded as the PDF that was sent", async (t) => {
  const app = await startApp(t);
  const imported = await (await importFile(app, "maya.md", MAYA_MD)).json();
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const attempt = await app.raw("POST", `/api/positions/${job.id}/submissions`, { body: JSON.stringify({ fileId: imported.fileId, resumeVersionId: general, submittedOn: "2026-12-11", note: "" }) });
  assert.equal(attempt.status, 415);
  assert.match((await attempt.json()).error, /Only a PDF can be recorded/);
  assert.deepEqual((await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).submissions, []);
  assert.equal((await app.raw("POST", "/api/files", { body: MAYA_MD, headers: { "x-file-name": "maya.md" } })).status, 415);
});

test("a file that only carries a PDF signature cannot be attached as the sent document", async (t) => {
  const app = await startApp(t);
  const fake = await app.raw("POST", "/api/files", { body: "%PDF-1.7 my notes, not a document\n# Sam Lee", headers: { "x-file-name": "notes.md" } });
  assert.equal(fake.status, 415);
  assert.equal((app.workspace.db.prepare("SELECT count(*) AS n FROM files").get() as { n: number }).n, 0);
});

test("the draft is checked for characters the PDF font lacks as it is edited", async (t) => {
  const app = await startApp(t);
  assert.deepEqual((await app.api("POST", "/api/resumes/glyphs", { text: "Łódź, 🚀 and ✨" })).missing, ["🚀", "✨"]);
  assert.deepEqual((await app.api("POST", "/api/resumes/glyphs", { text: "Plain text" })).missing, []);
});

test("a stored file with a PDF label but other bytes cannot be recorded as the sent document", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const bytes = Buffer.from("%PDF-1.7 my notes, not a document");
  app.workspace.db.prepare("INSERT INTO files (id, name, mime, sha256, bytes, created_at) VALUES ('old', 'notes.pdf', 'application/pdf', ?, ?, ?)")
    .run(createHash("sha256").update(bytes).digest("hex"), bytes, "2026-01-01T00:00:00.000Z");
  const attempt = await app.raw("POST", `/api/positions/${job.id}/submissions`, { body: JSON.stringify({ fileId: "old", resumeVersionId: general, submittedOn: "2026-12-11", note: "" }) });
  assert.equal(attempt.status, 415);
  assert.deepEqual((await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).submissions, []);
});

test("a submission checked against one workspace is not recorded into the workspace that replaced it", async (t) => {
  const app = await startApp(t);
  const general = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const restored = new DatabaseSync(":memory:");
  t.after(() => restored.close());
  let reads = 0;
  const database = () => (++reads === 1 ? app.workspace.db : restored);
  await assert.rejects(
    recordSubmission(database, job.id, { resumeVersionId: general, fileId: null, submittedOn: "2026-12-11", note: "" }),
    /restored while this was being recorded/,
  );
  assert.deepEqual((await app.api<PositionDetail>("GET", `/api/positions/${job.id}`)).submissions, []);
});

// A restore that lands while an upload is still arriving must not receive that upload.
const LATE_PDF = await renderResume(RESUME, "late", "2026-01-01T00:00:00.000Z");
for (const [route, name, body] of [
  ["/api/resumes/import", "late.md", Buffer.from("# Sam Lee\n\n## Skills\nGo")],
  ["/api/resumes/import", "late.pdf", LATE_PDF],
  ["/api/files", "late.pdf", LATE_PDF],
] as const) {
  test(`${route} refuses a ${name} whose upload straddles a restore and stores nothing`, async (t) => {
    const app = await startApp(t);
    const backup = Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
    const stored = () => (app.workspace.db.prepare("SELECT count(*) AS n FROM files").get() as { n: number }).n;
    const arrived = new Promise<void>((resolve) => app.server.once("request", () => resolve()));
    const half = Math.floor(body.length / 2);
    const upload = request(app.base + route, { method: "POST", headers: { "x-file-name": encodeURIComponent(name), "content-length": body.length } });
    t.after(() => upload.destroy());
    const answered = new Promise<number>((resolve, reject) => {
      upload.on("response", (response) => { response.resume(); resolve(response.statusCode ?? 0); });
      upload.on("error", reject);
    });
    upload.write(body.subarray(0, half));
    // The server's own request event does not depend on the workspace capture under test. A timeout means the upload never arrived: a setup failure.
    await Promise.race([arrived, new Promise((_, reject) => setTimeout(() => reject(new Error("the upload never reached the server")), 10_000))]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal((await app.raw("POST", "/api/restore", { body: new Uint8Array(backup) })).status, 200);
    upload.end(body.subarray(half));
    assert.equal(await answered, 409);
    assert.equal(stored(), 0);
  });
}

test("a Markdown file that reuses its references until the draft would dwarf it is refused with a plain message", async (t) => {
  const app = await startApp(t);
  const file = `# Sam Lee\n\n## Links\n[r]: https://example.com/${"p".repeat(700)}\n${"[a][r] ".repeat(5_000)}`;
  const response = await importFile(app, "reuse.md", file);
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /reuses its link references/);
});

test("a new version keeps the file it was read from, and a version shows where it was sent", async (t) => {
  const app = await startApp(t);
  const first = await generalResume(app);
  const { resumeId } = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.versions[0]!;
  const imported = await (await importFile(app, "maya.md", MAYA_MD)).json();
  const { versionId } = await app.api("POST", `/api/resumes/${resumeId}/versions`, { body: imported.text, parentId: first, fileId: imported.fileId, note: "Imported from maya.md" });
  const versions = (await app.api<Resume[]>("GET", "/api/resumes"))[0]!.versions;
  assert.deepEqual(versions.map((v) => [v.number, v.fileId]), [[1, null], [2, imported.fileId]]);
  assert.equal(Buffer.from(await (await app.raw("GET", `/api/files/${versions[1]!.fileId}`)).arrayBuffer()).equals(MAYA_MD), true);
  await assert.rejects(app.api("POST", `/api/resumes/${resumeId}/versions`, { body: "# Sam", fileId: "nope" }), { status: 404 });
  assert.equal((await app.api<Resume[]>("GET", "/api/resumes"))[0]!.versions.length, 2);

  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  await app.api("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: versionId, submittedOn: "2026-12-10", note: "" });
  assert.deepEqual((await app.api("GET", `/api/versions/${versionId}`)).sentTo, [{ positionId: job.id, company: "Alder Labs", title: "Backend Engineer", submittedOn: "2026-12-10" }]);
  assert.deepEqual((await app.api("GET", `/api/versions/${first}`)).sentTo, []);
});
