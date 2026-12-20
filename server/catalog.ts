import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { ANY_ROLE, QUESTION_TYPES, STAGES, legacyQuestionType, type Catalog, type CatalogQuestion, type QuestionType } from "../shared/types.ts";
import { ROLE_FAMILIES } from "../shared/roles.ts";
import { all, getMeta, now, run, setMeta, tx } from "./db.ts";

export const BUNDLED_CATALOG = new URL("../catalog/catalog.json", import.meta.url);

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function fail(where: string, problem: string): never {
  throw new Error(`Catalog ${where}: ${problem}`);
}

function record(value: unknown, where: string, allowed: string[], optional: string[] = []): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) fail(where, "expected an object");
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(where, `"${key}" is not a public field`);
  }
  for (const key of allowed) {
    if (!(key in value) && !optional.includes(key)) fail(where, `"${key}" is missing`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, where: string, max = 400): string {
  if (typeof value !== "string" || value.trim() === "" || value.length > max) fail(where, `expected text of 1 to ${max} characters`);
  return value;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) fail(where, "expected a list");
  return value;
}

function httpsUrl(value: unknown, where: string): string {
  const url = text(value, where, 500);
  if (!URL.canParse(url) || new URL(url).protocol !== "https:") fail(where, "expected an https address");
  return url;
}

function stage(value: unknown, where: string): CatalogQuestion["stages"][number] {
  if (typeof value !== "string" || !Object.hasOwn(STAGES, value)) fail(where, `"${String(value)}" is not a stage`);
  return value as CatalogQuestion["stages"][number];
}

function question(value: unknown, where: string): CatalogQuestion {
  const q = record(value, where, ["id", "prompt", "roles", "topics", "stages", "source", "license", "companies", "type"], ["type"]);
  const id = text(q.id, `${where} id`, 80);
  if (!ID.test(id)) fail(`${where} id`, "use lowercase words joined by hyphens");
  const at = `question ${id}`;
  const source = record(q.source, `${at} source`, ["kind", "name", "url"], ["url"]);
  if (source.kind !== "original" && source.kind !== "licensed") fail(`${at} source`, 'kind must be "original" or "licensed"');
  // Anything not written for this catalog has to say where its permission can be read.
  const url = source.kind === "licensed" || source.url !== undefined ? httpsUrl(source.url, `${at} source url`) : undefined;
  const roles = list(q.roles, `${at} roles`).map((role) => text(role, `${at} role`, 60));
  for (const role of roles) {
    if (role !== ANY_ROLE && !ROLE_FAMILIES.includes(role)) fail(`${at} roles`, `"${role}" is not a known role`);
  }
  const stages = list(q.stages, `${at} stages`).map((s) => stage(s, `${at} stages`));
  if (roles.length === 0 || stages.length === 0) fail(at, "needs at least one role and one stage");
  if (q.type !== undefined && (typeof q.type !== "string" || !Object.hasOwn(QUESTION_TYPES, q.type))) fail(at, "unknown question type");
  return {
    ...(q.type === undefined ? {} : { type: q.type as QuestionType }),
    id,
    prompt: text(q.prompt, `${at} prompt`),
    roles,
    topics: list(q.topics, `${at} topics`).map((topic) => text(topic, `${at} topic`, 40)),
    stages,
    source: { kind: source.kind, name: text(source.name, `${at} source name`, 120), ...(url ? { url } : {}) },
    license: text(q.license, `${at} license`, 60),
    companies: list(q.companies, `${at} companies`).map((entry) => {
      const company = record(entry, `${at} company`, ["name", "stage", "sourceUrl"]);
      return {
        name: text(company.name, `${at} company name`, 80),
        stage: stage(company.stage, `${at} company stage`),
        sourceUrl: httpsUrl(company.sourceUrl, `${at} company sourceUrl`),
      };
    }),
  };
}

/** Accepts a catalog only when every field in it, at every depth, is on the public allowlist. */
export function parseCatalog(value: unknown): Catalog {
  const catalog = record(value, "file", ["format", "version", "questions"]);
  if (catalog.format !== 1) fail("file", "unknown format; update Roundbook to read it");
  if (!Number.isInteger(catalog.version) || (catalog.version as number) < 1) fail("file", "version must be a positive whole number");
  const questions = list(catalog.questions, "questions").map((q, index) => question(q, `entry ${index + 1}`));
  const seen = new Set<string>();
  for (const q of questions) {
    if (seen.has(q.id)) fail(`question ${q.id}`, "the ID is used twice");
    seen.add(q.id);
  }
  return { format: 1, version: catalog.version as number, questions };
}

export function readBundledCatalog(): Catalog {
  return parseCatalog(JSON.parse(readFileSync(BUNDLED_CATALOG, "utf8")));
}

export function catalogVersion(db: DatabaseSync): number {
  return Number(getMeta(db, "catalog_version") ?? 0);
}

/**
 * Brings the public prompts up to date. Private rows point at question IDs, so
 * a question that left the catalog stays, marked retired, for as long as any
 * answer, diagram, note, round or practice record still needs its prompt.
 */
export function syncCatalog(db: DatabaseSync, catalog: Catalog): { updated: boolean; added: number; retired: number } {
  if (catalog.version <= catalogVersion(db)) return { updated: false, added: 0, retired: 0 };
  return tx(db, () => {
    const before = new Set(all<{ id: string }>(db, "SELECT id FROM questions WHERE origin = 'catalog'").map((row) => row.id));
    for (const q of catalog.questions) {
      run(
        db,
        `INSERT INTO questions (id, origin, type, prompt, roles, topics, stages, companies, source, license, retired, created_at)
         VALUES (?, 'catalog', ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT (id) DO UPDATE SET prompt = excluded.prompt, roles = excluded.roles, topics = excluded.topics,
           stages = excluded.stages, type = excluded.type, companies = excluded.companies, source = excluded.source,
           license = excluded.license, retired = 0`,
        q.id, q.type ?? legacyQuestionType(q.stages), q.prompt, JSON.stringify(q.roles), JSON.stringify(q.topics), JSON.stringify(q.stages),
        JSON.stringify(q.companies), JSON.stringify(q.source), q.license, now(),
      );
    }
    const current = new Set(catalog.questions.map((q) => q.id));
    const gone = [...before].filter((id) => !current.has(id));
    for (const id of gone) {
      run(db, "UPDATE questions SET retired = 1 WHERE id = ?", id);
      run(
        db,
        `DELETE FROM questions WHERE id = ?
           AND NOT EXISTS (SELECT 1 FROM answers WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM diagrams WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM design_parts WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM position_notes WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM round_questions WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM process_round_questions WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM company_questions WHERE question_id = questions.id)
           AND NOT EXISTS (SELECT 1 FROM practice_log WHERE question_id = questions.id)`,
        id,
      );
    }
    setMeta(db, "catalog_version", String(catalog.version));
    return { updated: true, added: catalog.questions.filter((q) => !before.has(q.id)).length, retired: gone.length };
  });
}
