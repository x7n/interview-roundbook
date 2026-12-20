// Intent: pasted achievements keep unmarked lines plain and normalize dash, star and dot bullets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { normalizePastedAchievements } from "../shared/resumeJobs.ts";

test("pasted résumé lines retain plain text and normalize existing bullet marks", () => {
  const markdown = readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8");
  const excerpt = markdown.slice(markdown.indexOf("#### Payments platform"), markdown.indexOf("1. Led the move"));
  assert.equal(normalizePastedAchievements(excerpt), "#### Payments platform\n\n+ Maintained checkout; built webhook retries\n  and failure logs that cut support tickets by **31%**.\n• Added validation checks to nightly data loads. See [the write-up](https://maya.example.com/loads) and\n  [Postgres notes][pg].\n• Nested detail about the loads stays a bullet of its own.\n\n");
});
