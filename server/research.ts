import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { STAGES, type Stage } from "../shared/types.ts";
import { canonicalResearchUrl, type ResearchItem, type ResearchSource, type SavedResearch } from "../shared/research.ts";
import { companyRow, holdCompanyQuestion } from "./companies.ts";
import { all, get, newId, run, tx } from "./db.ts";
import { AppError } from "./errors.ts";
import { addQuestion } from "./questions.ts";

const bad = (): never => { throw new AppError(400, "The research item could not be read."); };
const object = (value: unknown): Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return bad();
  return value as Record<string, unknown>;
};
const text = (value: unknown, max = 2000): string => {
  if (typeof value !== "string" || value.length > max) return bad();
  return value.trim();
};
const normalized = (value: string) => value.toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();
const identityText = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();

function parseItem(raw: Record<string, unknown>): ResearchItem {
  const kind = text(raw.kind);
  const evidence = text(raw.evidence);
  const permission = text(raw.permission);
  if (!(kind === "value" || kind === "reference" || kind === "question")) return bad();
  if (!(evidence === "official-value" || evidence === "candidate-report" || evidence === "lead" || evidence === "practice" || evidence === "original")) return bad();
  if (!(permission === "link-only" || permission === "original" || permission === "licensed")) return bad();
  const input = object(raw.source);
  const source: ResearchSource = {
    name: text(input.name), url: text(input.url), checkedOn: text(input.checkedOn), interviewDate: text(input.interviewDate),
    postDate: text(input.postDate), employer: text(input.employer), role: text(input.role), level: text(input.level), stage: text(input.stage), theme: text(input.theme),
  };
  if (source.url) {
    try { source.url = canonicalResearchUrl(source.url); } catch { return bad(); }
  }
  const label = text(raw.label, 4000);
  const note = text(raw.note, 4000);
  const stage = text(raw.stage);
  const questionId = text(raw.questionId);
  if (stage && !Object.hasOwn(STAGES, stage)) return bad();
  if ((kind === "value" || kind === "reference") && !/^\d{4}-\d{2}-\d{2}$/.test(source.checkedOn)) return bad();
  if (kind === "value" && (evidence !== "official-value" || !source.url || !source.name || !label || permission === "link-only")) return bad();
  if (kind === "reference" && (!source.url || !source.name || permission !== "link-only" || !["lead", "candidate-report", "practice"].includes(evidence) || label || note || questionId)) return bad();
  if (kind === "question" && (permission === "link-only" || !["original", "practice"].includes(evidence) || (!questionId && (!label || !stage)))) return bad();
  return { selected: true, kind, evidence, label, note, permission, source, stage: stage as Stage | "", questionId };
}

export function readResearch(db: DatabaseSync, companyId: string): SavedResearch[] {
  companyRow(db, companyId);
  return all<{ id: string; data: string; question_id: string | null }>(db, "SELECT id, data, question_id FROM company_research WHERE company_id = ? ORDER BY rowid", companyId)
    .map(({ id, data, question_id }) => ({ ...JSON.parse(data), id, questionId: question_id ?? "" }));
}

export function importResearch(db: DatabaseSync, companyId: string, input: unknown): SavedResearch[] {
  if (!Array.isArray(input) || input.length > 500) return bad();
  const items = input.map(object).filter((item) => item.selected === true).map(parseItem);
  return tx(db, () => {
    companyRow(db, companyId);
    for (const item of items) {
      const identity = createHash("sha256").update(JSON.stringify([item.kind, normalized(item.label), item.stage, item.questionId, item.source.url, item.evidence, item.source.interviewDate, item.source.postDate, identityText(item.source.employer), identityText(item.source.role), identityText(item.source.level), identityText(item.source.stage), normalized(item.source.theme)])).digest("hex");
      const existing = get<{ id: string; question_id: string | null }>(db, "SELECT id, question_id FROM company_research WHERE company_id = ? AND identity = ?", companyId, identity);
      if (existing) {
        if (item.kind === "question") {
          const match = readResearch(db, companyId).find((saved) => saved.kind === "question" && saved.questionId && saved.stage === item.stage && normalized(saved.label) === normalized(item.label));
          const questionId = existing.question_id || item.questionId || match?.questionId || addQuestion(db, { prompt: item.label, roles: [], topics: [], stages: [item.stage] });
          const held = holdCompanyQuestion(db, companyId, questionId);
          if (held || !existing.question_id) run(db, "UPDATE company_research SET question_id = ?, manual_hold = CASE WHEN ? = 1 THEN 1 ELSE manual_hold END WHERE id = ?", questionId, held ? 1 : 0, existing.id);
        }
        continue;
      }
      let questionId = item.questionId;
      let manualHold = false;
      if (item.kind === "question") {
        if (!questionId) {
          const match = readResearch(db, companyId).find((saved) => saved.kind === "question" && saved.questionId && saved.stage === item.stage && normalized(saved.label) === normalized(item.label));
          questionId = match?.questionId || addQuestion(db, { prompt: item.label, roles: [], topics: [], stages: [item.stage] });
        }
        manualHold = holdCompanyQuestion(db, companyId, questionId);
      } else questionId = "";
      const { selected: _, ...data } = item;
      run(db, "INSERT INTO company_research (id, company_id, identity, kind, data, question_id, manual_hold) VALUES (?, ?, ?, ?, ?, ?, ?)", newId(), companyId, identity, item.kind, JSON.stringify(data), questionId || null, manualHold ? 1 : 0);
    }
    return readResearch(db, companyId);
  });
}
