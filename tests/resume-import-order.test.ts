// Intent: uploaded résumés follow the approved section order while keeping every imported section's text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { markdownToResume } from "../shared/resume.ts";
import { orderImportedSections } from "../shared/resumeImportOrder.ts";

const sample = markdownToResume(readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8")).text;

test("the imported sample moves education ahead of skills without dropping either section", () => {
  const result = orderImportedSections(sample);
  assert.deepEqual(result.moved, ["Education"]);
  assert.ok(result.text.indexOf("## Experience") < result.text.indexOf("## Education"));
  assert.ok(result.text.indexOf("## Education") < result.text.indexOf("## Skills"));
  assert.ok(result.text.includes("**BSc Computer Science**, Oregon State University\n2014–2018"));
  assert.ok(result.text.includes("- Languages: TypeScript, Go, SQL\n- Data: PostgreSQL, Kafka, dbt"));
});

test("an already ordered upload, including Projects, remains exactly as received", () => {
  const body = "# Maya Okafor\n\n## Summary\nBackend engineer.\n\n## Education\nBSc Computer Science\n\n## Skills\nGo, SQL\n\n## Projects\n- Retry queue";
  assert.deepEqual(orderImportedSections(body), { text: body, moved: [] });
});
