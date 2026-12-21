import {
  parseLines,
  formatLine,
  formatLines,
  groupEnd,
  type Line,
} from "./lines.ts";
import { editorRows } from "./resumePresentation.ts";
import { reviewText } from "./resumeReview.ts";
import { storedSource } from "./resumeSchema.ts";

export interface Finding {
  id: string;
  quote: string;
  rule: string;
  title: string;
  reason: string;
  question: string;
  suggestion: string;
}
export interface Match {
  posting: string;
  priority: "must" | "preferred" | "unclear";
  id: string;
  quote: string;
  status: "demonstrated" | "partial" | "not evidenced";
  reason: string;
  points: number | null;
}
export interface Feedback {
  result: string;
  provider: string;
  runbook: string;
  findings: Finding[];
  matches: Match[];
  posting: boolean;
}
type Passage = {
  id: string;
  text: string;
  heading: string;
  line: number;
  prefix: string;
};
export type ReviewSession = Feedback & {
  body: string;
  text: string;
  entry?: number | undefined;
  target: string;
  version: string;
  scope: string;
};

// IDs are relative to what was authorized. In single-entry mode the selected
// assignment is always E1, even when another team has the same title.
function passages(lines: Line[], one: boolean) {
  let work = one,
    section = "",
    entry = 0,
    n = 0,
    extra = 0,
    heading = "";
  const result: Passage[] = [];
  for (const row of lines) {
    if (row.kind === "section") {
      work = row.text === "Experience";
      section =
        work || row.text === "Education"
          ? ""
          : row.text === "Summary"
            ? "Summary"
            : row.text === "Technical Skills"
              ? "Skills"
              : "S" + ++extra;
      heading = row.text;
      n = 0;
      continue;
    }
    if (row.kind === "entry") {
      if (work) {
        section = "E" + ++entry;
        n = 0;
      }
      heading = [row.text, row.aside].filter(Boolean).join(" · ");
      continue;
    }
    if (!section || !["bullet", "text"].includes(row.kind) || !row.text.trim())
      continue;
    const raw = formatLine(row),
      prefix =
        row.kind === "bullet"
          ? (raw.match(/^\s*[-*•] /)?.[0] ?? "")
          : (raw.match(/^\s*/)?.[0] ?? "");
    result.push({
      id: section + ".B" + ++n,
      text: raw.slice(prefix.length),
      heading,
      line: (row as Line & { sourceIndex?: number }).sourceIndex ?? -1,
      prefix,
    });
  }
  return result;
}
export function evidenceIndex(text: string, one: boolean) {
  return passages(parseLines(text), one).map(({ id, text }) => ({ id, text }));
}
export function contextFor(session: ReviewSession) {
  const source = storedSource(session.body);
  const lines = editorRows(
    parseLines(source).map((row, sourceIndex) => ({ ...row, sourceIndex })),
  );
  const one = session.entry !== undefined;
  let slice = lines;
  if (one) {
    let work = false;
    const ids = lines.flatMap((row, i) => {
      if (row.kind === "section") work = row.text === "Experience";
      return work && row.kind === "entry" ? [i] : [];
    });
    const at = ids[session.entry!];
    if (at === undefined) return [];
    slice = lines.slice(at, groupEnd(lines, at) + 1);
    if (formatLines(slice).trim() !== session.text.trim()) return [];
  }
  const permitted = new Map(
    evidenceIndex(reviewText(session.text, one), one).map((r) => [
      r.id,
      r.text,
    ]),
  );
  return passages(slice, one).map((row) => ({
    ...row,
    line:
      permitted.get(row.id) === row.text && source === session.body
        ? row.line
        : -1,
  }));
}
export function locate(
  rows: Passage[],
  finding: Pick<Finding, "quote" | "id">,
) {
  const row = rows.find((r) => r.id === finding.id);
  const q = finding.quote;
  if (
    !row ||
    row.line < 0 ||
    !q.trim() ||
    /^no passage$/i.test(q) ||
    row.text.indexOf(q) < 0 ||
    row.text.indexOf(q) !== row.text.lastIndexOf(q)
  )
    return;
  return row;
}
export function suggestion(before: string, value: string) {
  const metrics = (s: string) =>
    s.match(/[$€£]?\d+(?:[,.]\d+)*(?:%|x|[kmb])?/gi) ?? [];
  const known = new Set(metrics(before));
  if (
    /[\r\n]|^(?:#|[-*•] )/.test(value) ||
    metrics(value).some((s) => !known.has(s))
  )
    return before;
  return value.trim() || before;
}
export type Decision = { index: number; after?: string };
export function reviewedDraft(
  session: ReviewSession,
  rows: Passage[],
  history: Decision[],
) {
  const source = session.body.split("\n"),
    used = new Set<number>();
  for (const { index, after } of history) {
    if (after === undefined) continue;
    const row = locate(rows, session.findings[index]!);
    if (
      !row ||
      used.has(row.line) ||
      source[row.line] !== row.prefix + row.text ||
      !after.trim() ||
      /[\r\n\u0000\u200b]|^(?:#|[-*•] )/.test(after.trim())
    )
      return;
    source[row.line] = row.prefix + after.trim();
    used.add(row.line);
  }
  return source.join("\n");
}

// No HTML or actions from a model. Scores come from verified, unique posting
// passages only. Missing evidence never earns points.
export function parseFindings(
  raw: string,
  posting: string,
  index: { id: string; text: string }[],
) {
  const json = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  if (!json.startsWith("{") && !json.startsWith("["))
    return { result: raw, findings: [], matches: [] };
  const data = JSON.parse(json);
  function field(value: unknown, required = false) {
    if (
      typeof value !== "string" ||
      value.length > 4000 ||
      (required && !value.trim())
    )
      throw Error("Invalid review field");
    return value.trim();
  }
  if (
    !data ||
    typeof data.report !== "string" ||
    !data.report.trim() ||
    !Array.isArray(data.findings) ||
    data.findings.length > 150
  )
    throw Error("Invalid review");
  const findings: Finding[] = data.findings.map((item: Finding) => ({
    id: field(item.id, true),
    quote: field(item.quote),
    rule: field(item.rule, true),
    title: field(item.title, true),
    reason: field(item.reason, true),
    question: field(item.question),
    suggestion: field(item.suggestion),
  }));
  const matches: Match[] = [],
    used = new Set<string>();
  if (posting.trim() && Array.isArray(data.matches)) {
    for (const match of data.matches.slice(0, 150)) {
      const quote = field(match.quote),
        id = field(match.id),
        requirement = field(match.posting, true);
      if (!posting.includes(requirement) || used.has(requirement.toLowerCase()))
        continue;
      used.add(requirement.toLowerCase());
      const supported =
        quote &&
        quote !== "no passage" &&
        index.some((r) => r.id === id && r.text.includes(quote));
      const status =
        supported && ["demonstrated", "partial"].includes(match.status)
          ? match.status
          : "not evidenced";
      const priority = ["must", "preferred"].includes(match.priority)
        ? match.priority
        : "unclear";
      const points =
        priority === "unclear"
          ? null
          : (priority === "must" ? 2 : 1) *
            (status === "demonstrated" ? 2 : status === "partial" ? 1 : 0);
      matches.push({
        id,
        quote: supported ? quote : "no passage",
        status,
        priority,
        points,
        posting: requirement,
        reason: field(match.reason, true),
      });
    }
  }
  return { result: data.report, findings, matches };
}
