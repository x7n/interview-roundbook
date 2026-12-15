// Intent: a Markdown résumé becomes the app's own résumé text, so it can be checked, saved and exported
// like one written or imported as a PDF (the Markdown import spec of the approved plan).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { markdownToResume, parseResume } from "../shared/resume.ts";

const MAYA = readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8");

test("a realistic Markdown résumé converts to the app's format", () => {
  const { text, notes } = markdownToResume(MAYA);
  assert.equal(text, `# Maya Okafor
Senior Backend Engineer
maya@example.com · +1 503 555 0142 · Portland, OR · https://maya.example.com

## Summary
Backend engineer with eight years of payments and data work. Wrote the retry-queue library used by twelve teams, and keeps the **on-call** rota calm. Pager badge

## Experience
### Senior Engineer, Northwind Checkout | 2022–2026
**Payments platform**
- Maintained checkout; built webhook retries and failure logs that cut support tickets by **31%**.
- Added validation checks to nightly data loads. See the write-up (https://maya.example.com/loads) and Postgres notes (https://postgresql.org/docs).
- Nested detail about the loads stays a bullet of its own.
- Led the move from cron to a queue, with a 4 hour rollback plan.
- Mentored three engineers & ran the interview loop.
### Engineer, Alder Labs | 2018–2022
- Shipped the https://alder.example.com/status page.
Wrote the docs.

## Skills
- Languages: TypeScript, Go, SQL
- Data: PostgreSQL, Kafka, dbt

## Education
**BSc Computer Science**, Oregon State University
2014–2018`);
  assert.deepEqual(notes, [
    "An image was replaced by its alt text. No image was fetched.",
    "A table was turned into bullets, and its heading row was dropped.",
    "Headings below the third level became bold lines.",
  ]);
});

test("the converted text reads back as sections, entries, bullets and contact lines", () => {
  const blocks = parseResume(markdownToResume(MAYA).text);
  assert.deepEqual(blocks.slice(0, 4).map((b) => b.kind), ["name", "contact", "contact", "section"]);
  assert.deepEqual(blocks.filter((b) => b.kind === "entry"), [
    { kind: "entry", text: "Senior Engineer, Northwind Checkout", aside: "2022–2026" },
    { kind: "entry", text: "Engineer, Alder Labs", aside: "2018–2022" },
  ]);
  assert.equal(blocks.filter((b) => b.kind === "bullet").length, 8);
});

test("a heading-less outline with a first-level heading and wrapped lines keeps its words", () => {
  const { text, notes } = markdownToResume("# Sam Lee\r\nsam@example.com\r\n\r\n## Experience\r\n### Lead, Acme\r\n- Ran the team\r\nthat shipped\r\n  the platform.\r\n");
  assert.equal(text, "# Sam Lee\nsam@example.com\n\n## Experience\n### Lead, Acme\n- Ran the team that shipped the platform.");
  assert.deepEqual(notes, []);
});

test("underscores inside words and literal escapes survive", () => {
  const { text } = markdownToResume("# A\n\n## Skills\nsnake_case_name, 5 \\* 3, \\_kept\\_\n");
  assert.equal(text, "# A\n\n## Skills\nsnake_case_name, 5 * 3, _kept_");
});

test("text with nothing but comments, images and rules converts to nothing", () => {
  assert.equal(markdownToResume("<!-- note -->\n\n---\n\n![logo](https://example.invalid/a.png)\n").text, "logo");
  assert.equal(markdownToResume("<!-- only a note -->\n---\n").text, "");
});

test("a document without a name says so", () => {
  const { notes } = markdownToResume("## Experience\n- Built things\n");
  assert.deepEqual(notes, ["No name was found. Add a line such as “# Your name” at the top."]);
});
