import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { verifyWorkspace } from "./snapshot.ts";

const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((row) => row.name);
const columns = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string }[]).map((row) => row.name);

function digest(db: DatabaseSync, table: string, fields: string[]): string {
  const list = fields.map(quote).join(", ");
  const where = table === "questions" ? " WHERE origin = 'private'" : table === "meta" ? " WHERE key != 'catalog_version'" : "";
  const statement = db.prepare(`SELECT ${list} FROM ${quote(table)}${where} ORDER BY ${list}`);
  statement.setReadBigInts(true);
  const hash = createHash("sha256");
  for (const row of statement.iterate()) {
    for (const field of fields) {
      const value = row[field];
      const type = value === null ? "null" : value instanceof Uint8Array ? "blob" : typeof value;
      const bytes = value instanceof Uint8Array ? Buffer.from(value) : Buffer.from(String(value));
      hash.update(`${type}:${bytes.length}:`).update(bytes);
    }
    hash.update("\n");
  }
  return hash.digest("hex");
}

/** The version 1 process role moved into a separate table; other saved columns must remain unchanged. */
export function assertPreserved(before: DatabaseSync, after: DatabaseSync): void {
  const version = verifyWorkspace(before);
  verifyWorkspace(after);
  const remaining = new Set(tables(after));
  for (const table of tables(before)) {
    if (!remaining.has(table)) throw new Error(`A saved table is missing after migration: ${table}.`);
    const target = new Set(columns(after, table));
    const source = columns(before, table);
    const allowedRemoved = version === 1 && table === "processes" ? new Set(["role"]) : new Set<string>();
    const removed = source.filter((column) => !target.has(column) && !allowedRemoved.has(column));
    if (removed.length) throw new Error(`Saved columns are missing after migration: ${table}.`);
    const common = source.filter((column) => target.has(column));
    if (!common.length || digest(before, table, common) !== digest(after, table, common)) {
      throw new Error(`Saved rows changed during migration: ${table}.`);
    }
  }
  if (version === 1) {
    const oldRoles = before.prepare("SELECT company_id, role, id FROM processes ORDER BY company_id, role, id").all();
    const newRoles = after.prepare("SELECT company_id, name AS role, process_id AS id FROM company_roles ORDER BY company_id, name, process_id").all();
    if (JSON.stringify(oldRoles) !== JSON.stringify(newRoles)) throw new Error("Saved process roles changed during migration.");
  }
}
