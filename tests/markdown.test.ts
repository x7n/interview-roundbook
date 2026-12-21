// Intent: a Markdown résumé becomes the app's own résumé text, so it can be checked, saved and exported
// like one written or imported as a PDF (the Markdown import spec of the approved plan).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MarkdownRefused, markdownToResume, parseResume } from "../shared/resume.ts";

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

test("a rule at the top is a rule, not front matter, and no text is lost", () => {
  const { text } = markdownToResume("---\n# Sam Lee\n\n## Skills\nGo\n\n---\nTail words");
  assert.equal(text, "# Sam Lee\n\n## Skills\nGo\nTail words");
});

test("front matter without a name keeps its title and contact lines under the name from the body", () => {
  const { text } = markdownToResume("---\ntitle: Staff Engineer\nemail: sam@example.com\n---\n\n# Sam Lee\n\n## Skills\nGo");
  assert.equal(text, "# Sam Lee\nStaff Engineer\nsam@example.com\n\n## Skills\nGo");
  assert.equal(markdownToResume("---\nemail: sam@example.com\n---\n## Skills\nGo").text, "sam@example.com\n\n## Skills\nGo");
});

test("a table ends before the job heading that follows it", () => {
  const { text } = markdownToResume("# A\n\n## Skills\n| Area | Tools |\n| --- | --- |\n| Data | SQL |\n### Lead, Acme | 2020–2024\n- Ran it");
  assert.equal(text, "# A\n\n## Skills\n- Data: SQL\n### Lead, Acme | 2020–2024\n- Ran it");
});

test("comment marks, reference definitions and line breaks inside code are kept as written", () => {
  const { text } = markdownToResume("# A\n\n## Notes\nUse `<!-- x -->` and `a<br>b` here.\n\n```\n<!-- kept -->\n[ref]: https://example.com\n```\n");
  assert.equal(text, "# A\n\n## Notes\nUse <!-- x --> and a<br>b here.\n<!-- kept -->\n[ref]: https://example.com");
});

test("a comment spanning lines is removed, and text around it stays", () => {
  assert.equal(markdownToResume("# A\n\n## S\nBefore <!-- a\nb --> after").text, "# A\n\n## S\nBefore after");
});

test("links with parentheses in the address and images without an address keep their words", () => {
  const { text, notes } = markdownToResume("# A\n\n## S\nSee [Ada](https://example.com/a_(b)/c) and [Top](#sec_(1)) and ![Badge] here.");
  assert.equal(text, "# A\n\n## S\nSee Ada (https://example.com/a_(b)/c) and Top and Badge here.");
  assert.deepEqual(notes, ["An image was replaced by its alt text. No image was fetched."]);
});

test("long lines keep their words, an unbroken run and a link that crosses the old cut", () => {
  const run = "x".repeat(5_000);
  const lead = "word ".repeat(78);
  const { text } = markdownToResume(`# A\n\n## S\n${run}\n\n${lead}[Docs page](https://example.com/guide) end ${"é".repeat(600)}`);
  const [, , , unbroken, linked] = text.split("\n");
  assert.equal(unbroken, run);
  assert.equal(linked, `${lead}Docs page (https://example.com/guide) end ${"é".repeat(600)}`);
});

test("pathological lines still convert", () => {
  for (const line of ["**a ".repeat(300_000), "[".repeat(2_000_000), ">".repeat(25_000_000), "<a ".repeat(300_000), "`a".repeat(300_000), "# " + " ".repeat(2_000_000) + "x"]) {
    assert.equal(markdownToResume(`# A\n\n## S\n${line}`).text.startsWith("# A"), true);
  }
});

test("a résumé framed by rules that holds only headings and bullets keeps everything", () => {
  const { text } = markdownToResume("---\n# Sam Lee\n- Go developer\n---\n## Skills\n- Go\n- SQL\n---\n");
  assert.equal(text, "# Sam Lee\n- Go developer\n\n## Skills\n- Go\n- SQL");
});

test("a list item that contains a pipe ends the table above it", () => {
  const { text } = markdownToResume("# A\n\n## Skills\n| Area | Tools |\n| --- | --- |\n| Data | SQL |\n- Led data | analytics work");
  assert.equal(text, "# A\n\n## Skills\n- Data: SQL\n- Led data | analytics work");
});

test("a comment never reaches a table row", () => {
  const { text } = markdownToResume("# A\n\n## Skills\n| Area | Tools |\n| --- | --- |\n| Data | SQL <!-- private --> |");
  assert.equal(text, "# A\n\n## Skills\n- Data: SQL");
});

test("a link definition inside a comment is never used", () => {
  const { text } = markdownToResume("# A\n\n## S\nSee [Docs][d].\n\n<!--\n[d]: https://secret.example.com\n-->\n");
  assert.equal(text, "# A\n\n## S\nSee Docs.");
});

test("a definition outside any comment is used", () => {
  assert.equal(markdownToResume("# A\n\n## S\nSee [Docs][d].\n\n[d]: https://example.com/docs").text, "# A\n\n## S\nSee Docs (https://example.com/docs).");
});

test("a longer fence is closed only by a fence at least as long, so comments after it are still removed", () => {
  const { text } = markdownToResume("# A\n\n## S\n````\n```\n<!-- kept inside -->\n```` trailing\n<!-- still inside -->\n````\nAfter <!-- gone --> text");
  assert.equal(text, "# A\n\n## S\n```\n<!-- kept inside -->\n```` trailing\n<!-- still inside -->\nAfter text");
});

test("a labeled contact line in a rule-framed body does not turn the body into metadata", () => {
  const { text } = markdownToResume("---\n# Sam Lee\nEmail: sam@example.com\n- Go developer\n---\n## Skills\n- Go\n");
  assert.equal(text, "# Sam Lee\nEmail: sam@example.com\n- Go developer\n\n## Skills\n- Go");
});

test("an image with a very long address leaves only its alt text", () => {
  const address = "data:image/png;base64," + "A".repeat(5_000);
  const { text, notes } = markdownToResume(`# A\n\n## S\nBadge ![Pager badge](${address}) done`);
  assert.equal(text, "# A\n\n## S\nBadge Pager badge done");
  assert.deepEqual(notes, ["An image was replaced by its alt text. No image was fetched."]);
});

test("runs of backticks and of spaces after an address stay cheap and keep their text", () => {
  const convert = (line: string) => markdownToResume(`# A\n\n## S\n${line}`).text.split("\n").at(-1) ?? "";
  assert.equal(convert("a" + "`".repeat(400_000)), "a" + "`".repeat(400_000));
  assert.equal(convert("a[a](" + " ".repeat(2_000_000)), "a[a](");
  assert.equal(convert("`a ``b ```c ````d ".repeat(60_000)).includes("d"), true);
  assert.equal(convert("[a](x".repeat(300_000)).startsWith("[a](x[a](x"), true);
});

test("an escaped backtick opens no code span, so a comment next to it is still removed", () => {
  assert.equal(markdownToResume("# A\n\n## S\nUse \\`<!-- private -->\\` here").text, "# A\n\n## S\nUse `` here");
});

test("backslashes inside a code span are literal", () => {
  assert.equal(markdownToResume("# A\n\n## S\nRun `a\\*b` now and `x<br>y` too").text, "# A\n\n## S\nRun a\\*b now and x<br>y too");
});

test("an indented fence-like line is text, so a comment after it is still removed", () => {
  assert.equal(markdownToResume("# A\n\n## S\n    ```\n<!-- private -->\nText").text, "# A\n\n## S\n```\nText");
});

test("a fence indented up to three spaces still shields what it holds", () => {
  const { text } = markdownToResume("# A\n\n## S\n   ```\n<!-- kept -->\n   ```\nAfter <!-- gone -->");
  assert.match(text, /<!-- kept -->/);
  assert.doesNotMatch(text, /gone/);
});

test("front matter may hold YAML comments", () => {
  const { text } = markdownToResume("---\n# Contact details\nname: Sam Lee\nemail: sam@example.com\n---\n## Skills\nGo");
  assert.equal(text, "# Sam Lee\nsam@example.com\n\n## Skills\nGo");
});

test("a link address of any length is kept whole without a pattern that grows with it", () => {
  const address = "https://example.com/" + "a".repeat(300_000);
  const { text } = markdownToResume(`# A\n\n## S\nSee [Docs](${address}) now`);
  assert.equal(text, `# A\n\n## S\nSee Docs (${address}) now`);
});

test("an image or link with a title and an address in angle brackets converts to its words", () => {
  const { text } = markdownToResume('# A\n\n## S\n[Docs](<https://example.com/a b> "Guide") and ![Logo](pic.png "Title text") end');
  assert.equal(text, "# A\n\n## S\nDocs (https://example.com/a b) and Logo end");
});

test("a linked image becomes its alt text followed by the link address", () => {
  const { text, notes } = markdownToResume("# A\n\n## S\n[![Build badge](https://img.example/b.svg)](https://example.com/ci) done");
  assert.equal(text, "# A\n\n## S\nBuild badge (https://example.com/ci) done");
  assert.deepEqual(notes, ["An image was replaced by its alt text. No image was fetched."]);
});

test("a backtick inside a comment does not pair with one after it", () => {
  assert.equal(markdownToResume("# A\n\n## S\nKept <!-- note ` --> text with `code` here").text, "# A\n\n## S\nKept text with code here");
  assert.equal(markdownToResume("# A\n\n## S\nBefore <!-- a `\nmore --> After `x`").text, "# A\n\n## S\nBefore After x");
});

test("an inline YAML comment is not part of a front-matter value", () => {
  const { text } = markdownToResume('---\nname: Sam Lee # private note\ntitle: "Backend # Engineer" # also private\nemail: sam@example.com #x\n---\n## Skills\nGo');
  assert.equal(text, "# Sam Lee\nBackend # Engineer\nsam@example.com\n\n## Skills\nGo");
});

test("unclosed delimiters repeated across a long line stay fast and keep their text", () => {
  const started = Date.now();
  const line = (text: string) => markdownToResume(`# A\n\n## S\n${text}`).text.split("\n").at(-1) ?? "";
  assert.equal(line("[".repeat(1_500_000) + "]"), "[".repeat(1_500_000) + "]");
  assert.equal(line("[a](<".repeat(80_000)), "[a](<".repeat(80_000));
  assert.ok(Date.now() - started < 5_000);
});

test("a link label with words before an image keeps the alt text and the outer address", () => {
  const { text } = markdownToResume("# A\n\n## S\n[Build: ![passing](https://img.example/b.svg) status](https://example.com/ci) ok");
  assert.equal(text, "# A\n\n## S\nBuild: passing status (https://example.com/ci) ok");
});

test("a code span closes within one window of its opening run, however many other runs lie between", () => {
  const filler = ("```" + "a".repeat(100)).repeat(5);
  const { text } = markdownToResume(`# A\n\n## S\n\`\` x${filler} y \`\``);
  const last = text.split("\n").at(-1) ?? "";
  assert.equal(last.startsWith("`` x") && last.endsWith(" y ``"), true);
});

test("quoted front-matter values keep their escaped quotes and a hash that follows them", () => {
  const { text } = markdownToResume(`---\nname: "Sam \\"Sammy\\" Lee" # nickname\ntitle: 'O''Brien # Co' # note\nemail: sam@example.com\n---\n## Skills\nGo`);
  assert.equal(text, `# Sam "Sammy" Lee\nO'Brien # Co\nsam@example.com\n\n## Skills\nGo`);
});

test("references reused so often that the draft would dwarf the file are refused plainly", () => {
  const definition = `[r]: https://example.com/${"p".repeat(700)}\n`;
  assert.throws(() => markdownToResume(`# A\n\n## S\n${definition}${"[a][r] ".repeat(5_000)}`), (error: Error) => error instanceof MarkdownRefused && /link references/.test(error.message));
  assert.equal(markdownToResume(`# A\n\n## S\n${definition}[a][r]`).text.includes("p".repeat(700)), true);
});

test("references that add no text to the draft do not count toward the expansion refusal", () => {
  const definition = `[r]: #${"p".repeat(700)}\n`;
  const text = markdownToResume(`# A\n\n## S\n${definition}${"[a][r] ".repeat(5_000)}`).text;
  assert.equal(text.split("\n").at(-1)?.startsWith("a a a"), true);
});

test("a double-quoted front-matter value decodes the escapes YAML defines and keeps the rest as written", () => {
  const { text } = markdownToResume('---\nname: "Zo\\u00eb \\"Z\\" C:\\dir"\nemail: sam@example.com\n---\n## Skills\nGo');
  assert.equal(text.split("\n")[0], '# Zoë "Z" C:\\dir');
});

test("headline-first Markdown imports sections and dated employer roles without dropping unmatched text", () => {
  // Intent: the reported headline-first résumé must load as structured fields at import.
  const source = `# Jordan Reed
## Engineering Lead
> jordan@example.com
> +1 555 0100

### Summary
Builds reliable systems.

### Experience
#### Harbor Labs
**_Platform initiative_**
**_Engineering Lead_**
__2022.1 - Present__
Led delivery.

**_Engineer_**
__2019.1 - 2021.12__
Shipped tools.

### Technical Skills
- Languages: Go, TypeScript

### Community
Organized workshops.`;
  const result = markdownToResume(source).text;
  const blocks = parseResume(result);
  assert.deepEqual(blocks.filter((block) => block.kind === "section").map((block) => block.text), ["Summary", "Experience", "Technical Skills", "Community"]);
  assert.deepEqual(blocks.filter((block) => block.kind === "entry"), [
    { kind: "entry", text: "Engineering Lead, Harbor Labs", aside: "Team: Platform initiative | 2022.1–Present" },
    { kind: "entry", text: "Engineer, Harbor Labs", aside: "2019.1–2021.12" },
  ]);
  assert.match(result, /^# Jordan Reed\nEngineering Lead\njordan@example.com\n\+1 555 0100/m);
  for (const content of ["Platform initiative", "Led delivery.", "Shipped tools.", "Organized workshops."]) assert.ok(result.includes(content));
});
