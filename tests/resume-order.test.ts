// Intent: the approved résumé editor can move jobs within work experience and reorder sections without losing text.
import assert from "node:assert/strict";
import { test } from "node:test";
import { moveGroup, parseLines, textOf } from "../shared/lines.ts";

const body = "# Maya Okafor\n\n## Experience\n### Senior Engineer, Northwind | 2022–2026\n- Built retries.\n\n### Engineer, Alder | 2018–2022\n- Shipped imports.\n\n## Education\nBSc Computer Science\n\n## Skills\nTypeScript";

test("jobs move within their section and retain their lines", () => {
  const lines = parseLines(body);
  const first = lines.findIndex((line) => line.text.startsWith("Senior Engineer"));
  assert.equal(textOf(moveGroup(lines, first, 1)), body.replace("### Senior Engineer, Northwind | 2022–2026\n- Built retries.\n\n### Engineer, Alder | 2018–2022\n- Shipped imports.", "### Engineer, Alder | 2018–2022\n- Shipped imports.\n\n### Senior Engineer, Northwind | 2022–2026\n- Built retries."));
  const last = lines.findIndex((line) => line.text.startsWith("Engineer, Alder"));
  assert.equal(textOf(moveGroup(lines, last, 1)), body);
});

test("sections move with their complete contents", () => {
  const lines = parseLines(body);
  const education = lines.findIndex((line) => line.kind === "section" && line.text === "Education");
  assert.equal(textOf(moveGroup(lines, education, 1)), body.replace("## Education\nBSc Computer Science\n\n## Skills\nTypeScript", "## Skills\nTypeScript\n\n## Education\nBSc Computer Science"));
});
