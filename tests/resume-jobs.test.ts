// Intent: the approved one-page résumé editor preserves saved job text while editing structured fields and one achievements box.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseLines, textOf } from "../shared/lines.ts";
import { markdownToResume, parseResume } from "../shared/resume.ts";
import { readJob, writeJob } from "../shared/resumeJobs.ts";

const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;
const jobIndex = (lines: ReturnType<typeof parseLines>, title: string) => lines.findIndex((line) => line.kind === "entry" && line.text.startsWith(title));

test("saved jobs round-trip through separate fields and one achievements box", () => {
  const lines = parseLines(sample);
  for (const title of ["Senior Engineer", "Engineer, Alder"]) {
    const at = jobIndex(lines, title);
    assert.ok(at >= 0);
    assert.equal(textOf(writeJob(lines, at, readJob(lines, at))), sample);
  }
  const at = jobIndex(lines, "Senior Engineer");
  const fields = readJob(lines, at);
  assert.equal(fields.role, "Senior Engineer");
  assert.equal(fields.company, "Northwind Checkout");
  assert.equal(textOf(writeJob(lines, at, { ...fields, achievements: fields.achievements.replace("Mentored three", "Mentored four") })), sample.replace("Mentored three", "Mentored four"));
});

test("pasted bullet marks and plain lines retain their meaning without creating headings", () => {
  const lines = parseLines(sample);
  const at = jobIndex(lines, "Engineer, Alder");
  const text = textOf(writeJob(lines, at, { ...readJob(lines, at), achievements: "- One\n* Two\n• Three\nOwned the service\n## Not a section" }));
  assert.ok(text.includes("- One\n- Two\n- Three\nOwned the service\n\u200b## Not a section"));
  assert.equal(parseResume(text).filter((block) => block.kind === "section").length, parseResume(sample).filter((block) => block.kind === "section").length);
});

test("company suffixes and commas survive editing and rereading", () => {
  const body = "# Maya\n\n## Experience\n### Engineer, Acme, Inc. | Portland | Mar 2022–Present\n*  Built the service.\n\n## Projects\n- Kept project";
  const lines = parseLines(body);
  const at = jobIndex(lines, "Engineer");
  const fields = readJob(lines, at);
  assert.deepEqual([fields.role, fields.company, fields.location, fields.start, fields.end], ["Engineer", "Acme, Inc.", "Portland", "Mar 2022", "Present"]);
  assert.equal(textOf(writeJob(lines, at, fields)), body);
  const edited = textOf(writeJob(lines, at, { ...fields, company: "Smith, Jones & Partners" }));
  assert.equal(readJob(parseLines(edited), at).company, "Smith, Jones & Partners");
  assert.ok(edited.endsWith("## Projects\n- Kept project"));
});
