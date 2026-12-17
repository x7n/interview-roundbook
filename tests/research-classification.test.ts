// Intent: the approved research plan requires a specific employer, theme and interview date before a report can be called recent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { researchCategory, type ResearchItem } from "../shared/research.ts";

const report: ResearchItem = {
  selected: false, kind: "reference", evidence: "candidate-report", label: "", note: "", permission: "link-only", stage: "system-design", questionId: "",
  source: { name: "Hello Interview", url: "https://www.hellointerview.com/guides/airbnb/g9", checkedOn: "2026-12-16", interviewDate: "2026-10-01", postDate: "2026-12-01", employer: "Airbnb", role: "Backend Engineer", level: "Senior", stage: "System design", theme: "Designing a booking service" },
};
const classify = (item: ResearchItem, months = 6) => researchCategory(item, "Airbnb", "Backend Engineer", months, "2026-12-16");
const change = (source: Partial<ResearchItem["source"]>) => ({ ...report, source: { ...report.source, ...source } });

test("candidate reports use the interview date and exact employer, topic and role", () => {
  assert.equal(classify(report), "Recent candidate-reported");
  assert.equal(classify(change({ interviewDate: "2026-05-20", postDate: "2026-12-01" })), "Older candidate-reported");
  assert.equal(classify(change({ interviewDate: "" })), "Interview date unknown");
  assert.equal(classify(change({ interviewDate: "2026-06" })), "Interview date crosses cutoff");
  assert.equal(classify(change({ interviewDate: "2026-12" })), "Recent candidate-reported");
  assert.equal(classify(change({ interviewDate: "2026-10..2026-12" })), "Recent candidate-reported");
  assert.equal(classify(change({ interviewDate: "2026-06..2026-12" })), "Interview date crosses cutoff");
  assert.equal(classify(change({ interviewDate: "2027-01" })), "Interview date unknown");
  assert.equal(classify(change({ interviewDate: "2026-06-10..2026-06-20" })), "Interview date crosses cutoff");
  assert.equal(classify(change({ interviewDate: "2026-10-01" }), 3), "Recent candidate-reported");
  assert.equal(classify(change({ interviewDate: "2026-08-01" }), 3), "Older candidate-reported");
  assert.equal(classify(change({ interviewDate: "2026-02-30" })), "Interview date unknown");
  assert.equal(classify(change({ role: "Engineering Manager" })), "Other role or level");
  assert.equal(classify(change({ role: "", level: "" })), "Role or level unknown");
  assert.equal(classify(change({ employer: "Airbnb subsidiary" })), "Unverified lead");
  assert.equal(classify(change({ theme: "" })), "Unverified lead");
  assert.equal(classify({ ...report, evidence: "practice" }), "General practice");
});
