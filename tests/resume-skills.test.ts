// Intent: the approved résumé editor exposes skill groups without rewriting untouched imported text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseLines, textOf } from "../shared/lines.ts";
import { markdownToResume } from "../shared/resume.ts";
import { readSkill, writeSkill } from "../shared/resumeSkills.ts";

const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;

test("grouped skills read from the imported sample and round-trip", () => {
  const lines = parseLines(sample);
  const at = lines.findIndex((line) => line.text.startsWith("Languages: "));
  assert.ok(at >= 0);
  assert.deepEqual(readSkill(lines[at]!), { group: "Languages", skills: "TypeScript, Go, SQL" });
  lines[at] = writeSkill(lines[at]!, readSkill(lines[at]!));
  assert.equal(textOf(lines), sample);
});

test("editing a group changes only its skill line", () => {
  const lines = parseLines(sample);
  const at = lines.findIndex((line) => line.text.startsWith("Languages: "));
  lines[at] = writeSkill(lines[at]!, { group: "Languages", skills: "TypeScript, Go, Rust" });
  assert.equal(textOf(lines), sample.replace("Languages: TypeScript, Go, SQL", "Languages: TypeScript, Go, Rust"));
});

import { presentedResume } from "../shared/resumePresentation.ts";
test("the public view pairs stacked education and keeps legacy labels as flat bullets",()=>{
 const body="# Sam\n## Education\nCedar University\nBS Computer Science\n2010–2014\n- Hidden note\n### MS, Alder College | 2015–2017\nGPA 4.0\n## Technical Skills\n### Languages\n- Python, Go\nDatabase (MSSQL, MySQL, Aurora, Oracle)\nCloud: AWS, Azure";
 assert.equal(presentedResume(body),"# Sam\n## Education\n### BS Computer Science, Cedar University\n### MS, Alder College\n## Technical Skills\n- Languages\n- Python, Go\n- Database (MSSQL, MySQL, Aurora, Oracle)\n- Cloud: AWS, Azure");
});
