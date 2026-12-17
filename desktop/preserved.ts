import type { DatabaseSync } from "node:sqlite";
import { columns, rowDigest, tables } from "./rows.ts";
import { verifyWorkspace } from "./snapshot.ts";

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
    const where = table === "questions" ? " WHERE origin = 'private'" : table === "meta" ? " WHERE key != 'catalog_version'" : "";
    if (!common.length || rowDigest(before, table, common, where) !== rowDigest(after, table, common, where)) {
      throw new Error(`Saved rows changed during migration: ${table}.`);
    }
  }
  if (version === 1) {
    const oldRoles = before.prepare("SELECT company_id, role, id FROM processes ORDER BY company_id, role, id").all();
    const newRoles = after.prepare("SELECT company_id, name AS role, process_id AS id FROM company_roles ORDER BY company_id, name, process_id").all();
    if (JSON.stringify(oldRoles) !== JSON.stringify(newRoles)) throw new Error("Saved process roles changed during migration.");
  }
}
