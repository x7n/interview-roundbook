// Intent: keep the general résumé, tailor copies of it, and keep the exact PDF
// that was sent no matter what is edited later.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { PositionDetail, Resume } from "../shared/types.ts";
import { generalResume, position, RESUME, startApp, type App } from "./support.ts";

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
  assert.equal(imported.text, RESUME.trim());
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
