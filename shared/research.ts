import type { Stage } from "./types.ts";

export type ResearchKind = "value" | "reference" | "question";
export type EvidenceKind = "official-value" | "candidate-report" | "lead" | "practice" | "original";

export interface ResearchSource {
  name: string;
  url: string;
  checkedOn: string;
  interviewDate: string;
  postDate: string;
  employer: string;
  role: string;
  level: string;
  stage: string;
  theme: string;
}

export interface ResearchItem {
  selected: boolean;
  kind: ResearchKind;
  evidence: EvidenceKind;
  label: string;
  note: string;
  permission: "link-only" | "original" | "licensed";
  source: ResearchSource;
  stage: Stage | "";
  questionId: string;
}

export interface SavedResearch extends Omit<ResearchItem, "selected"> {
  id: string;
  questionId: string;
}

export function canonicalResearchUrl(value: string): string {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Invalid source URL");
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
  return url.toString();
}

const identity = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();

function cutoff(today: string, months: number): string {
  const [year, month, day] = today.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, last));
  return first.toISOString().slice(0, 10);
}

function dateBounds(value: string): [string, string] | null {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]), day = match[3] ? Number(match[3]) : 0;
  if (month < 1 || month > 12) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last || (match[3] && day < 1)) return null;
  return [`${match[1]}-${match[2]}-${String(day || 1).padStart(2, "0")}`, `${match[1]}-${match[2]}-${String(day || last).padStart(2, "0")}`];
}

export function researchCategory(item: ResearchItem | SavedResearch, company: string, role: string, months: number, today: string): string {
  if (item.evidence === "official-value") return "Official value";
  if (item.evidence === "practice" || item.evidence === "original") return "General practice";
  if (item.evidence !== "candidate-report") return "Unverified lead";
  if (identity(item.source.employer) !== identity(company) || !item.source.theme.trim()) return "Unverified lead";
  if (role.trim() && ![item.source.role, item.source.level].some((value) => identity(value) === identity(role))) return item.source.role.trim() || item.source.level.trim() ? "Other role or level" : "Role or level unknown";
  const pieces = item.source.interviewDate.split("..");
  const first = dateBounds(pieces[0] ?? "");
  const last = pieces.length === 2 ? dateBounds(pieces[1] ?? "") : first;
  if (pieces.length > 2 || !first || !last || first[0] > last[1] || last[1] > today) return "Interview date unknown";
  const threshold = cutoff(today, months);
  if (first[0] >= threshold) return "Recent candidate-reported";
  return last[1] < threshold ? "Older candidate-reported" : "Interview date crosses cutoff";
}
