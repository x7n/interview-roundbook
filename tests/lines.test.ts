// Intent: the résumé page edits one line where it stands and writes the text back, so a version nobody changed
// reads as it was, and what a person adds and leaves empty is never saved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ambiguous, blankLine, cleaned, UNTITLED, formatLines, groupEnd, insertAfter, parseLines, removeLines, replaceLine, textOf, unnamed } from "../shared/lines.ts";
import { parseResume } from "../shared/resume.ts";
import { RESUME } from "./support.ts";

const kinds = (body: string) => parseLines(body).filter((line) => line.kind !== "blank").map((line) => line.kind);

test("a résumé reads back exactly as written, and its lines match what the PDF draws", () => {
  assert.equal(formatLines(parseLines(RESUME)), RESUME);
  assert.deepEqual(kinds(RESUME), ["name", "contact", "section", "entry", "bullet", "bullet", "section", "text"]);
  assert.equal(parseResume(RESUME).length, kinds(RESUME).length);
});

test("editing one bullet changes that line alone", () => {
  const lines = parseLines(RESUME);
  const at = lines.findIndex((line) => line.text.startsWith("Added validation"));
  const edited = formatLines(replaceLine(lines, at, { text: "Added validation checks to every nightly load." }));
  assert.equal(edited, RESUME.replace("Added validation checks to nightly data loads.", "Added validation checks to every nightly load."));
});

test("a job line keeps its dates, and a space typed at the end of a box survives a redraw", () => {
  const lines = parseLines(RESUME);
  const at = lines.findIndex((line) => line.kind === "entry");
  assert.deepEqual([lines[at]!.text, lines[at]!.aside], ["Senior Engineer, Northwind Checkout", "2022–2026"]);
  const typed = formatLines(replaceLine(lines, at, { text: "Staff Engineer, Northwind " }));
  assert.match(typed, /^### Staff Engineer, Northwind {2}\| 2022–2026$/m);
  assert.equal(parseLines(typed)[at]!.text, "Staff Engineer, Northwind ");
});

test("a new job goes at the end of its section, with a bullet, and a new bullet at the end of its job", () => {
  let lines = parseLines(RESUME);
  const section = lines.findIndex((line) => line.text === "Experience");
  lines = insertAfter(lines, groupEnd(lines, section), [{ ...blankLine("entry"), text: "Lead, Alder Labs", aside: "2026–" }, { ...blankLine("bullet"), text: "Ran the migration." }]);
  const job = lines.findIndex((line) => line.text === "Senior Engineer, Northwind Checkout");
  lines = insertAfter(lines, groupEnd(lines, job), [{ ...blankLine("bullet"), text: "Mentored two engineers." }]);
  assert.equal(
    formatLines(lines),
    RESUME.replace("\n\n## Skills", "\n### Lead, Alder Labs | 2026–\n- Ran the migration.\n\n## Skills").replace("data loads.\n", "data loads.\n- Mentored two engineers.\n"),
  );
});

test("a job ends where the next job or section begins, not at a blank line", () => {
  const body = "# A\n\n## Experience\n### One | 2020\n- a\n\n### Two | 2021\n- b\n\n## Skills\nGo";
  const lines = parseLines(body);
  assert.equal(lines[groupEnd(lines, 3)]!.text, "a");
  assert.equal(lines[groupEnd(lines, 2)]!.text, "b");
  assert.deepEqual(removeLines(lines, 3, groupEnd(lines, 3) - 3 + 1).map((line) => line.text).filter(Boolean), ["A", "Experience", "Two", "b", "Skills", "Go"]);
});

test("lines added and never filled in stay out of the text until they hold something", () => {
  const body = "# Sam Lee\n\n## Experience\n### Side project | 2025\n- Built a tool.";
  let lines = parseLines(body);
  lines = insertAfter(lines, groupEnd(lines, 2), [blankLine("entry"), blankLine("bullet")]);
  lines = insertAfter(lines, 4, [blankLine("bullet")]);
  lines = insertAfter(lines, lines.length - 1, [blankLine("section")]);
  assert.equal(textOf(lines), body);
  assert.deepEqual(unnamed(lines), []);
});

test("an untitled job holding text is written with an invisible title, so it stays a job and is still reported after a reread", () => {
  let lines = parseLines("# Sam Lee\n\n## Experience\n### One | 2020\n- a");
  lines = insertAfter(lines, groupEnd(lines, 2), [blankLine("entry"), { ...blankLine("bullet"), text: "Orphan text." }]);
  assert.deepEqual(unnamed(lines), [5]);
  const text = textOf(lines);
  assert.equal(text, `# Sam Lee\n\n## Experience\n### One | 2020\n- a\n### ${UNTITLED}\n- Orphan text.`);
  assert.deepEqual(parseResume(text).map((block) => block.kind), ["name", "section", "entry", "bullet", "entry", "bullet"]);
  const reread = parseLines(text);
  assert.deepEqual(unnamed(reread), [5]);
  assert.equal(reread[5]!.text, "");
  assert.equal(textOf(reread), text);
  assert.equal(textOf(removeLines(reread, 6)), "# Sam Lee\n\n## Experience\n### One | 2020\n- a");
});

test("a plain-text line that starts with a heading, name or bullet mark stays plain text and reported through a reread", () => {
  const lines = replaceLine(parseLines("# Sam Lee\n\n## Notes\nGo"), 3, { text: "# Not a name" });
  assert.deepEqual(ambiguous(lines), [3]);
  const text = textOf(lines);
  assert.equal(text, `# Sam Lee\n\n## Notes\n${UNTITLED}# Not a name`);
  assert.deepEqual(parseResume(text).map((block) => block.kind), ["name", "section", "text"]);
  const reread = parseLines(text);
  assert.deepEqual(ambiguous(reread), [3]);
  assert.equal(reread[3]!.text, "# Not a name");
  assert.deepEqual(ambiguous(replaceLine(reread, 3, { text: "Not a #name" })), []);
});

test("a draft marker never reaches a saved version: an untitled job with nothing under it is dropped", () => {
  assert.equal(cleaned(`# Sam Lee\n\n## Experience\n### ${UNTITLED}`), "# Sam Lee\n\n## Experience");
  assert.equal(cleaned(`# Sam Lee\n\n## Experience\n### ${UNTITLED}\n- `), "# Sam Lee\n\n## Experience\n-");
});

test("lines are read the way the PDF reads them: a bare mark is text, and existing text is never dropped", () => {
  const body = "# Sam Lee\n\n## Notes\n###\n#\n- \nGo";
  assert.deepEqual(parseLines(body).map((line) => line.kind), ["name", "blank", "section", "text", "text", "bullet", "text"]);
  assert.deepEqual(parseResume(body).map((block) => block.kind), ["name", "section", "text", "text", "text"]);
  assert.equal(textOf(parseLines(body)), body);
  assert.equal(textOf(replaceLine(parseLines(body), 6, { text: "Go, Rust" })), body.replace("Go", "Go, Rust"));
});

test("an older text with trailing spaces compares equal once saved text is cleaned", () => {
  assert.equal(cleaned("# Sam  \n## Skills \nGo "), "# Sam\n## Skills\nGo");
  assert.equal(cleaned(RESUME), RESUME.trimEnd());
});

test("a title typed after the untitled marker, or a reworded flagged line, is saved without the marker", () => {
  assert.equal(cleaned("# Sam\n\n## Experience\n### \u200bAcme | 2020\n- Built it"), "# Sam\n\n## Experience\n### Acme | 2020\n- Built it");
  assert.equal(cleaned("# Sam\n\n## Experience\n### \u200b\n- Built it").includes("\u200b"), true);
  assert.equal(cleaned("# Sam\n\n## Skills\n\u200bGo and Rust"), "# Sam\n\n## Skills\nGo and Rust");
  assert.equal(cleaned("# Sam\n\n## Skills\n\u200b# Not a name"), "# Sam\n\n## Skills\n\u200b# Not a name");
});

test("a zero-width space the person wrote inside a line survives saving, and only the editor's marker is dropped", () => {
  const body = "# Sam\n\n## Experience\n### Acme\u200bCorp | 20\u200b20\n- Built\u200bit\n### \u200bTitled\n\n## Skills\nGo\u200band Rust";
  assert.equal(cleaned(body), body.replace("\u200bTitled", "Titled"));
});
