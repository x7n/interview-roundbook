// Intent: the approved résumé editor round-trips basic information and changes only the selected field.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseLines, textOf } from "../shared/lines.ts";
import { markdownToResume } from "../shared/resume.ts";
import { readBasic, writeBasic } from "../shared/resumeBasic.ts";

const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;

test("the imported sample fills basic fields and round-trips unchanged", () => {
  const lines = parseLines(sample);
  const basic = readBasic(lines);
  assert.deepEqual(basic, { name: "Maya Okafor", headline: "Senior Backend Engineer", email: "maya@example.com", phone: "+1 503 555 0142", location: "Portland, OR", links: "https://maya.example.com" });
  assert.equal(textOf(writeBasic(lines, basic)), sample);
});

test("editing an email preserves other header and résumé text", () => {
  const lines = parseLines(sample);
  const basic = readBasic(lines);
  assert.equal(textOf(writeBasic(lines, { ...basic, email: "maya@alder.example" })), sample.replace("maya@example.com", "maya@alder.example"));
});
