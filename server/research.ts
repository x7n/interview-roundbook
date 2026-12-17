import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { STAGES, type Stage } from "../shared/types.ts";
import { canonicalResearchUrl, type ResearchItem, type ResearchSource, type SavedResearch } from "../shared/research.ts";
import { companyRow, holdCompanyQuestion } from "./companies.ts";
import { all, get, newId, run, tx } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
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

function matchingQuestion(db: DatabaseSync, companyId: string, item: ResearchItem): string | undefined {
  return all<{ id: string; prompt: string; stages: string }>(db,
    "SELECT q.id, q.prompt, q.stages FROM questions q JOIN company_questions c ON c.question_id = q.id WHERE c.company_id = ?", companyId)
    .find((question) => normalized(question.prompt) === normalized(item.label) && (JSON.parse(question.stages) as string[]).includes(item.stage))?.id;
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
          const questionId = existing.question_id || item.questionId || matchingQuestion(db, companyId, item) || addQuestion(db, { prompt: item.label, roles: [], topics: [], stages: [item.stage] });
          const held = holdCompanyQuestion(db, companyId, questionId);
          if (held) run(db, "INSERT OR IGNORE INTO company_research_holds (company_id, question_id) VALUES (?, ?)", companyId, questionId);
          if (!existing.question_id) run(db, "UPDATE company_research SET question_id = ? WHERE id = ?", questionId, existing.id);
        }
        continue;
      }
      let questionId = item.questionId;
      if (item.kind === "question") {
        if (!questionId) {
          questionId = matchingQuestion(db, companyId, item) || addQuestion(db, { prompt: item.label, roles: [], topics: [], stages: [item.stage] });
        }
        if (holdCompanyQuestion(db, companyId, questionId)) run(db, "INSERT OR IGNORE INTO company_research_holds (company_id, question_id) VALUES (?, ?)", companyId, questionId);
      } else questionId = "";
      const { selected: _, ...data } = item;
      run(db, "INSERT INTO company_research (id, company_id, identity, kind, data, question_id) VALUES (?, ?, ?, ?, ?, ?)", newId(), companyId, identity, item.kind, JSON.stringify(data), questionId || null);
    }
    return readResearch(db, companyId);
  });
}

export function removeResearch(db: DatabaseSync, companyId: string, id: string): SavedResearch[] {
  return tx(db, () => {
    companyRow(db, companyId);
    if (!run(db, "DELETE FROM company_research WHERE company_id = ? AND id = ?", companyId, id)) throw notFound("This research item");
    return readResearch(db, companyId);
  });
}
