import type { DatabaseSync } from "node:sqlite";
import { version6Dates } from "../server/db.ts";
import { columns, rowDigest, tables } from "./rows.ts";
import { verifyWorkspace } from "./snapshot.ts";

/** Version 7 writes down the step dates a goal only suggested: each must be the saved date, or else the one version 6 showed. */
function assertGoalDates(before: DatabaseSync, after: DatabaseSync): void {
  const read = (db: DatabaseSync, extra = "") => db.prepare(`SELECT set_on, offer_by, research_by, apply_by, practice_by, interview_by${extra} FROM goal`).get() as Record<string, string | null> | undefined;
  const old = read(before);
  if (!old) return;
  const now = read(after, ", timing")!;
  if (now.timing !== "start") throw new Error("Saved rows changed during migration: goal.");
  for (const [column, suggested] of Object.entries(version6Dates(old.set_on!, old.offer_by!))) {
    if (now[column] !== (old[column] ?? suggested)) throw new Error("Saved rows changed during migration: goal.");
  }
}

/** The version 1 process role moved into a separate table, and version 7 fills empty goal step dates; other saved columns must remain unchanged. */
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
    const filled = table === "goal" && version < 7;
    const common = source.filter((column) => target.has(column) && !(filled && ["research_by", "apply_by", "practice_by", "interview_by"].includes(column)));
    const where = table === "questions" ? " WHERE origin = 'private'" : table === "meta" ? " WHERE key != 'catalog_version'" : "";
    if (!common.length || rowDigest(before, table, common, where) !== rowDigest(after, table, common, where)) {
      throw new Error(`Saved rows changed during migration: ${table}.`);
    }
    if (filled) assertGoalDates(before, after);
  }
  if (version === 1) {
    const oldRoles = before.prepare("SELECT company_id, role, id FROM processes ORDER BY company_id, role, id").all();
    const newRoles = after.prepare("SELECT company_id, name AS role, process_id AS id FROM company_roles ORDER BY company_id, name, process_id").all();
    if (JSON.stringify(oldRoles) !== JSON.stringify(newRoles)) throw new Error("Saved process roles changed during migration.");
  }
}
