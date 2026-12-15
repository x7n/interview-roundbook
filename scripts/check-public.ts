// Refuses tracked files that hold private work: workspace databases, backups,
// résumé PDFs and drawings. Content is checked as well as the name, so a
// renamed backup is still caught.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const NAMES = /\.(db|db-\w+|sqlite3?|roundbook-backup|pdf|excalidraw)$|(^|\/)profiles\//i;

export function privateReason(path: string, content: Buffer): string | null {
  if (NAMES.test(path)) return "is a kind of file that holds private work";
  const start = content.subarray(0, 1024).toString("latin1");
  if (start.startsWith("SQLite format 3\0")) return "is a database";
  if (start.startsWith("%PDF-")) return "is a PDF document";
  if (/^\s*\{\s*"type"\s*:\s*"excalidraw"/.test(start)) return "is a saved drawing";
  return null;
}

export function findPrivateFiles(root: string): string[] {
  const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  return tracked.split("\0").filter(Boolean).flatMap((path) => {
    const reason = privateReason(path, readFileSync(join(root, path)));
    return reason ? [`${path} ${reason}`] : [];
  });
}

if (import.meta.main) {
  const found = findPrivateFiles(process.cwd());
  if (found.length > 0) {
    console.error(`Private work must not be published:\n${found.map((line) => `  ${line}`).join("\n")}`);
    process.exit(1);
  }
  console.log("No private work among the files to publish.");
}
