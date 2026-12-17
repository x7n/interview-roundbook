import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const quote = (value: string) => `"${value.replaceAll('"', '""')}"`;
export const columns = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${quote(table)})`).all() as { name: string }[]).map((row) => row.name);
export const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((row) => row.name);

export function rowDigest(db: DatabaseSync, table: string, fields: string[], where = ""): string {
  const list = fields.map(quote).join(", ");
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
