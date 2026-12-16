// Intent: the résumé page edits one line where it stands and writes the text back, so a version nobody changed
// reads as it was, and what a person adds and leaves empty is never saved.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blankLine, cleaned, formatLines, groupEnd, insertAfter, parseLines, removeLines, replaceLine } from "../shared/lines.ts";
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

test("lines added and never filled in are left out when a draft is saved", () => {
  const draft = "# Sam Lee\n\n## Experience\n###\n- \n### Side project | 2025\n-\n- Built a tool.\n## \n";
  assert.equal(cleaned(draft), "# Sam Lee\n\n## Experience\n### Side project | 2025\n- Built a tool.");
  assert.equal(cleaned(RESUME), RESUME.trimEnd());
});

test("an older text with trailing spaces compares equal once saved text is cleaned", () => {
  assert.equal(cleaned("# Sam  \n## Skills \nGo "), "# Sam\n## Skills\nGo");
});
