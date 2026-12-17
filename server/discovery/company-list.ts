import type { DatabaseSync } from "node:sqlite";
import { getMeta, newId, setMeta } from "../db.ts";
import { AppError } from "../errors.ts";
import { listSources } from "./search.ts";

export interface SearchCompany {
  id: string;
  name: string;
  sourceId: string | null;
  careersUrl: string;
}

const KEY = "search_company_list";

export function companyList(db: DatabaseSync): SearchCompany[] {
  const saved = getMeta(db, KEY);
  if (saved !== undefined) return JSON.parse(saved) as SearchCompany[];
  const seeded = listSources(db).filter((source) => source.enabled && source.kind !== "index").map((source) => ({
    id: newId(), name: source.name, sourceId: source.id, careersUrl: source.home,
  }));
  setMeta(db, KEY, JSON.stringify(seeded));
  return seeded;
}

export function saveCompanyList(db: DatabaseSync, input: unknown): SearchCompany[] {
  if (!Array.isArray(input) || input.length > 1000) throw new AppError(400, "Enter a valid company list.");
  const ids = new Set<string>();
  const list = input.map((item: unknown): SearchCompany => {
    if (!item || typeof item !== "object") throw new AppError(400, "Enter a valid company.");
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || ids.has(row.id) || typeof row.name !== "string" || !row.name.trim() || row.name.length > 200 || typeof row.careersUrl !== "string" || row.careersUrl.length > 2000 || !(row.sourceId === null || typeof row.sourceId === "string")) {
      throw new AppError(400, "Enter a name and a unique ID for each company.");
    }
    if (row.sourceId && row.sourceId.length > 500) throw new AppError(400, "Enter a valid board ID.");
    if (row.careersUrl) {
      if (!URL.canParse(row.careersUrl)) throw new AppError(400, "Enter an HTTPS careers address.");
      const url = new URL(row.careersUrl);
      if (url.protocol !== "https:" || url.username || url.password) throw new AppError(400, "Enter an HTTPS careers address without credentials.");
    }
    ids.add(row.id);
    return { id: row.id, name: row.name.trim(), sourceId: row.sourceId, careersUrl: row.careersUrl };
  });
  setMeta(db, KEY, JSON.stringify(list));
  return list;
}
