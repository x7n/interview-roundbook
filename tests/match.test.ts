// Intent: a match score is points backed by résumé text, with gaps shown, and
// a suggested edit never slips an invented fact past the person.
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToText } from "../server/discovery/text.ts";
import { checkEdits, draftCriteria, quoteAppears, settle, unsupportedTerms } from "../server/match.ts";
import type { PositionDetail } from "../shared/types.ts";
import { greenhouseDetail } from "./fixtures/postings.ts";
import { generalResume, position, RESUME, startApp } from "./support.ts";

const criteria = [
  { id: "delivery", name: "Reliable delivery", detail: "", weight: 4 },
  { id: "monitoring", name: "Monitoring", detail: "", weight: 4 },
  { id: "mentoring", name: "Mentoring", detail: "", weight: 2 },
];

test("points need a quote that is in the résumé and stay within the criterion's weight", () => {
  const review = settle(
    criteria,
    [
      { criterionId: "delivery", points: 9, evidence: ["Built  webhook retries"], gap: "" },
      { criterionId: "monitoring", points: 2, evidence: ["failure logs", "ran the on-call rotation"], gap: "No alerts or dashboards" },
      { criterionId: "mentoring", points: 2, evidence: ["Mentored four engineers"], gap: "" },
      { criterionId: "invented", points: 10, evidence: ["checkout"], gap: "" },
    ],
    RESUME,
  );
  assert.deepEqual(review.results.map((r) => [r.points, r.evidence, r.rejected]), [
    [4, ["Built  webhook retries"], []],
    [2, ["failure logs"], ["ran the on-call rotation"]],
    [0, [], ["Mentored four engineers"]],
  ]);
  assert.deepEqual([review.points, review.outOf], [6, 10]);
});

test("quotes match through typography but not through paraphrase", () => {
  assert.ok(quoteAppears("“Senior Engineer, Northwind Checkout | 2022-2026”", RESUME));
  assert.ok(!quoteAppears("created webhook retry logic", RESUME));
  assert.ok(!quoteAppears("", RESUME));
});

test("criteria are drafted from the posting's requirements, not its duties", () => {
  const drafted = draftCriteria(htmlToText(greenhouseDetail.content));
  assert.deepEqual(drafted.map((c) => [c.name, c.weight]), [
    ["Experience building reliable delivery between services", 4],
    ["Experience with monitoring and alerts", 4],
    ["A record of mentoring other engineers", 2],
  ]);
  assert.deepEqual(draftCriteria("We are a friendly team."), []);
});

test("a review keeps the résumé version and criteria it was made with", async (t) => {
  const app = await startApp(t);
  const version = await generalResume(app);
  const job = await position(app, { company: "Alder Labs", title: "Backend Engineer" });
  const review = async (weight: number) => {
    const { criteria: saved } = await app.api<PositionDetail>("PUT", `/api/positions/${job.id}/criteria`, { criteria: [{ name: "Delivery", detail: "", weight }] });
    return app.api<PositionDetail>("POST", `/api/positions/${job.id}/reviews`, {
      resumeVersionId: version, assessments: [{ criterionId: saved[0]!.id, points: 4, evidence: ["webhook retries"], gap: "" }],
    });
  };
  await review(4);
  const { reviews } = await review(8);
  assert.deepEqual(reviews.map((r) => [r.points, r.outOf, r.version, r.method]), [[4, 8, "General v1", "manual"], [4, 4, "General v1", "manual"]]);
});

test("names and figures an edit adds are pointed out", () => {
  assert.deepEqual(unsupportedTerms("Built webhook retries on Kubernetes, cutting losses by 40%", RESUME), ["Kubernetes", "40%"]);
  assert.deepEqual(unsupportedTerms("Built webhook retries and failure logs for Northwind Checkout in TypeScript.", RESUME), []);
});

test("an edit applies only to one exact passage", () => {
  const kept = checkEdits(
    [
      { find: "Maintained checkout; built webhook retries", replace: "Built webhook retries", reason: "Lead with delivery" },
      { find: "Led the payments team", replace: "Led payments", reason: "Not in the résumé" },
      { find: "Checkout", replace: "Checkout", reason: "No change" },
      { find: "\n- ", replace: "", reason: "Empty once trimmed" },
    ],
    RESUME,
  );
  assert.deepEqual(kept.map((edit) => edit.replace), ["Built webhook retries"]);
});
