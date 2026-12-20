// Intent: the approved résumé editor presents summary and added-section text without changing untouched saved lines.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseLines, textOf } from "../shared/lines.ts";
import { markdownToResume, parseResume } from "../shared/resume.ts";
import { readSectionText, writeSectionText } from "../shared/resumeSection.ts";

const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;

test("summary text round-trips and a change leaves the other sections alone", () => {
  const lines = parseLines(sample);
  const at = lines.findIndex((line) => line.kind === "section" && line.text === "Summary");
  const summary = readSectionText(lines, at);
  assert.equal(textOf(writeSectionText(lines, at, summary)), sample);
  assert.equal(textOf(writeSectionText(lines, at, summary.replace("eight years", "nine years"))), sample.replace("eight years", "nine years"));
});

test("sections containing entries cannot be flattened into a text box", () => {
  const lines = parseLines(sample);
  const at = lines.findIndex((line) => line.kind === "section" && line.text === "Experience");
  assert.throws(() => writeSectionText(lines, at, "Changed"), /cannot be edited as one text box/);
});

test("a saved Projects section retains its bullets and guards typed headings", () => {
  const body = `${sample.trimEnd()}\n\n## Projects\n*  Retry queue\nA plain line`;
  const lines = parseLines(body);
  const at = lines.findIndex((line) => line.kind === "section" && line.text === "Projects");
  const value = readSectionText(lines, at);
  assert.equal(value, "•  Retry queue\nA plain line");
  assert.equal(textOf(writeSectionText(lines, at, value)), body);
  const changed = textOf(writeSectionText(lines, at, `${value}\n## Not a section`));
  assert.ok(changed.includes("\u200b## Not a section"));
  assert.equal(parseResume(changed).filter((block) => block.kind === "section").length, parseResume(body).filter((block) => block.kind === "section").length);
});
