// Intent: PDF-extracted contact text keeps a joined headline and email separate after editing and rereading.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseLines, textOf } from "../shared/lines.ts";
import { markdownToResume } from "../shared/resume.ts";
import { readBasic, writeBasic } from "../shared/resumeBasic.ts";

test("an email edit preserves a PDF-joined headline through a reread", () => {
  const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;
  const pdfHeader = sample.replace("Senior Backend Engineer\nmaya@example.com", "Senior Backend Engineer maya@example.com");
  const lines = parseLines(pdfHeader);
  const fields = readBasic(lines);
  assert.equal(fields.headline, "Senior Backend Engineer");
  assert.equal(fields.email, "maya@example.com");
  assert.equal(textOf(writeBasic(lines, fields)), pdfHeader);
  const result = textOf(writeBasic(lines, { ...fields, email: "maya@alder.example" }));
  assert.equal(readBasic(parseLines(result)).headline, "Senior Backend Engineer");
  assert.equal(readBasic(parseLines(result)).email, "maya@alder.example");
});
