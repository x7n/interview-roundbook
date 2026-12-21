// Intent: uploaded résumés follow the approved section order while keeping every imported section's text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { markdownToResume } from "../shared/resume.ts";
import { orderImportedSections } from "../shared/resumeImportOrder.ts";

const sample = markdownToResume(
  readFileSync(new URL("./fixtures/resume.md", import.meta.url), "utf8"),
).text;

test("the imported sample moves education ahead of skills without dropping either section", () => {
  const result = orderImportedSections(sample);
  assert.deepEqual(result.moved, ["Education"]);
  assert.ok(
    result.text.indexOf("## Experience") < result.text.indexOf("## Education"),
  );
  assert.ok(
    result.text.indexOf("## Education") < result.text.indexOf("## Skills"),
  );
  assert.ok(
    result.text.includes(
      "**BSc Computer Science**, Oregon State University\n2014–2018",
    ),
  );
  assert.ok(
    result.text.includes(
      "- Languages: TypeScript, Go, SQL\n- Data: PostgreSQL, Kafka, dbt",
    ),
  );
});

test("an already ordered upload, including Projects, remains exactly as received", () => {
  const body =
    "# Maya Okafor\n\n## Summary\nBackend engineer.\n\n## Education\nBSc Computer Science\n\n## Skills\nGo, SQL\n\n## Projects\n- Retry queue";
  assert.deepEqual(orderImportedSections(body), { text: body, moved: [] });
});

import {
  fromAgentResume,
  template,
  resumeDocument,
} from "../shared/resumeSchema.ts";
import { formatLines, parseLines } from "../shared/lines.ts";
import { presentedResume, resumeBlocks } from "../shared/resumePresentation.ts";
import { reviewText } from "../shared/resumeReview.ts";

test("formatter boundary accepts only a valid v1 draft and preserves unmatched rows", () => {
  const role = {
    role: "Engineer",
    team: "A",
    location: "Seattle",
    start: "2022",
    end: "Present",
    achievements: ["Owned billing."],
  };
  const data = {
    version: 1,
    basic: {
      name: "Sam",
      headline: "Engineer",
      email: "",
      phone: "",
      location: "",
      links: "",
    },
    summary: ["Builds systems."],
    employers: [
      {
        company: "Oak",
        roles: [role, { ...role, team: "B", achievements: ["Owned catalog."] }],
      },
    ],
    education: [{ school: "Oak College", degree: "BS" }],
    skills: ["Go, SQL"],
    additional: [{ title: "Awards", items: ["Medal"] }],
    unmatched: ["Unknown row"],
  };
  const body = formatLines(template(fromAgentResume(data)));
  assert.match(body, /Unknown row/);
  assert.match(
    body,
    /Team: A[^\n]+\n- Owned billing.\n### Engineer, Oak \| Team: B[^\n]+\n- Owned catalog./,
  );
  for (const invalid of [
    null,
    {},
    { ...data, version: 2 },
    { ...data, raw: "discard" },
    { ...data, skills: ["Go\n## Experience"] },
    { ...data, additional: [{ title: "Skills", items: ["x"] }] },
    { ...data, employers: [{ company: "A", roles: [{ ...role, team: 1 }] }] },
  ])
    assert.throws(() => fromAgentResume(invalid));
});
test("shuffled versions, aliases, detached team assignments and review share one layout", () => {
  const body =
    "# Sam\n## Awards\n- Medal\n## Skills\nGo\n## Education\n### BS, Oak College\n## Work Experience\n### Engineer, A\n- A1\n### Engineer, B\n- B1\n### Engineer, A\n- A2\n## Profile\nBuilds systems.";
  const ordered =
    "# Sam\n## Summary\nBuilds systems.\n## Experience\n### Engineer, A\n- A1\n### Engineer, A\n- A2\n### Engineer, B\n- B1\n## Education\n### BS, Oak College\n## Technical Skills\n- Go\n## Awards\n- Medal";
  assert.equal(presentedResume(body), ordered);
  assert.equal(
    reviewText(body, false),
    ordered.slice(6).replace(", Oak College", ""),
  );
  assert.equal(
    resumeBlocks(body).filter((b) => b.kind === "assignment" && b.first).length,
    1,
  );
  assert.equal(
    formatLines(template(resumeDocument(parseLines(body)).doc)),
    orderImportedSections(body).text,
  );
  assert.equal(
    presentedResume(
      "## Profile\nBuilds systems.\n## Basic Information\nName: Sam\nsam@example.com",
    ),
    "# Sam\nsam@example.com\n## Summary\nBuilds systems.",
  );
});

test("plain legacy versions and explicit text copies share their section order", () => {
  const old =
    "Sam Lee\nSkills\n• Go, SQL\nExperience\nEngineer, Oak | 2021–Present\n• Built tools.\nSummary\nBuilds systems.";
  assert.equal(
    presentedResume(old),
    "# Sam Lee\n## Summary\nBuilds systems.\n## Experience\n### Engineer, Oak | 2021–Present\n- Built tools.\n## Technical Skills\n- Go, SQL",
  );
});

import { parseFindings } from "../shared/resumeFindings.ts";
test("review match scoring requires a supplied posting, exact evidence and a unique requirement", () => {
  const base = {
    id: "E1.B1",
    quote: "SQL",
    priority: "must",
    posting: "Use SQL",
    status: "demonstrated",
    reason: "Exact evidence",
  };
  const json = JSON.stringify({
    report: "Verify",
    findings: [],
    matches: [
      base,
      base,
      {
        ...base,
        priority: "preferred",
        posting: "Own services",
        status: "partial",
      },
      { ...base, posting: "Fake" },
      { ...base, posting: "Ship software", quote: "Missing" },
      { ...base, posting: "Build systems", priority: "unclear" },
    ],
  });
  const rows = [{ id: "E1.B1", text: "Used SQL on services." }];
  assert.deepEqual(parseFindings(json, "", rows).matches, []);
  assert.deepEqual(
    parseFindings(
      json,
      "Use SQL. Own services. Ship software. Build systems.",
      rows,
    ).matches.map((m) => m.points),
    [4, 1, 0, null],
  );
  assert.throws(() => parseFindings("{bad", "", rows));
});
