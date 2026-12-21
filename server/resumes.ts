import { createHash } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import type { Resume, ResumeVersionSummary, SentTo } from "../shared/types.ts";
import { all, get, getMeta, setMeta, newId, now, run, touchPosition, tx } from "./db.ts";
import { AppError, notFound } from "./errors.ts";
import { assertPdf, renderResume } from "./pdf.ts";

export interface VersionRow {
  id: string;
  resume_id: string;
  number: number;
  body: string;
  parent_id: string | null;
  file_id: string | null;
  note: string;
  created_at: string;
  name: string;
}

const VERSIONS = "SELECT v.*, r.name FROM resume_versions v JOIN resumes r ON r.id = v.resume_id";

function storedVersion(db: DatabaseSync, id: string): VersionRow {
  const row = get<VersionRow>(db, `${VERSIONS} WHERE v.id = ?`, id);
  if (!row) throw notFound("This résumé version");
  return row;
}

// Frozen submissions, reviews and descendants must retain their historical source.
const active = "NOT EXISTS (SELECT 1 FROM meta WHERE key = 'removed-version:' || v.id)";
export function versionRow(db: DatabaseSync, id: string): VersionRow {
  if (getMeta(db, "removed-version:" + id)) throw notFound("This résumé version");
  return storedVersion(db, id);
}

export function removeVersion(db: DatabaseSync, id: string) {
  return tx(db, () => {
    const row = versionRow(db, id);
    const key = "resume-last-number:" + row.resume_id;
    setMeta(db, key, String(Math.max(row.number, Number(getMeta(db, key) ?? 0))));
    const retained = !!get(db, `SELECT 1 FROM submissions WHERE resume_version_id = ?
      UNION ALL SELECT 1 FROM match_reviews WHERE resume_version_id = ?
      UNION ALL SELECT 1 FROM resume_versions WHERE parent_id = ? LIMIT 1`, id, id, id);
    if (retained) {
      setMeta(db, "removed-version:" + id, "1");
    } else {
      run(db, "DELETE FROM resume_versions WHERE id = ?", id);
      if (row.file_id) run(db, `DELETE FROM files WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM resume_versions WHERE file_id = files.id)
        AND NOT EXISTS (SELECT 1 FROM submissions WHERE file_id = files.id)`, row.file_id);
    }
    // An empty library entry must not retain a deleted name or target role.
    if (!get(db, "SELECT 1 FROM resume_versions WHERE resume_id = ?", row.resume_id)) {
      run(db, "DELETE FROM resumes WHERE id = ?", row.resume_id);
      run(db, "DELETE FROM meta WHERE key IN (?, ?)", key, "resume-role:" + row.resume_id);
    }
    return { retained };
  });
}

export const versionLabel = (db: DatabaseSync, id: string): string => {
  const row = storedVersion(db, id);
  return `${row.name} v${row.number}`;
};

export function versionSummaries(db: DatabaseSync, where: string, ...params: SQLInputValue[]): ResumeVersionSummary[] {
  return all<VersionRow & { parent_label: string | null; submissions: number }>(
    db,
    `SELECT v.*, r.name,
       (SELECT pr.name || ' v' || pv.number FROM resume_versions pv JOIN resumes pr ON pr.id = pv.resume_id WHERE pv.id = v.parent_id AND NOT EXISTS (SELECT 1 FROM meta WHERE key = 'removed-version:' || pv.id)) AS parent_label,
       (SELECT count(*) FROM submissions s WHERE s.resume_version_id = v.id) AS submissions
     FROM resume_versions v JOIN resumes r ON r.id = v.resume_id WHERE (${where}) AND ${active} ORDER BY v.number`,
    ...params,
  ).map((row) => ({
    id: row.id, resumeId: row.resume_id, number: row.number, label: `${row.name} v${row.number}`, note: row.note,
    parent: row.parent_label, fileId: row.file_id, createdAt: row.created_at, submissions: row.submissions,
  }));
}

export function versionSentTo(db: DatabaseSync, versionId: string): SentTo[] {
  return all<{ position_id: string; company: string; title: string; submitted_on: string }>(
    db,
    `SELECT s.position_id, c.name AS company, p.title, s.submitted_on FROM submissions s
     JOIN positions p ON p.id = s.position_id JOIN companies c ON c.id = p.company_id
     WHERE s.resume_version_id = ? ORDER BY s.submitted_on, s.created_at`,
    versionId,
  ).map((sent) => ({ positionId: sent.position_id, company: sent.company, title: sent.title, submittedOn: sent.submitted_on }));
}

export function listResumes(db: DatabaseSync): Resume[] {
  return all<{ last: number; id: string; name: string; kind: "general" | "tailored"; position_id: string | null }>(
    db, "SELECT r.*, (SELECT max(number) FROM resume_versions WHERE resume_id = r.id) AS last FROM resumes r ORDER BY kind, created_at",
  ).map((row) => ({ nextNumber: Math.max(row.last, Number(getMeta(db, "resume-last-number:" + row.id) ?? 0)) + 1, id: row.id, name: row.name, role:getMeta(db,"resume-role:"+row.id), kind: row.kind, positionId: row.position_id, versions: versionSummaries(db, "r.id = ?", row.id) })).filter(resume => resume.versions.length > 0);
}

export function createResume(db: DatabaseSync, input: { name: string; role?:string; body: string; fileId: string | null; note: string }): string {
  if (!input.name) throw new AppError(400, "Name the résumé.");
  return tx(db, () => {
    const id = newId();
    run(db, "INSERT INTO resumes (id, name, kind, position_id, created_at) VALUES (?, ?, 'general', NULL, ?)", id, input.name, now());
    if(input.role)setMeta(db,"resume-role:"+id,input.role);
    return addVersion(db, id, { body: input.body, parentId: null, fileId: input.fileId, note: input.note });
  });
}

/** Every save is a new version; earlier ones stay exactly as they were scored or sent. */
export function addVersion(
  db: DatabaseSync, resumeId: string, input: { body: string; parentId: string | null; fileId?: string | null; note: string },
): string {
  const body = input.body.replace(/\r\n?/g, "\n").trimEnd();
  if (!body) throw new AppError(400, "The résumé is empty.");
  return tx(db, () => {
    if (!get(db, "SELECT 1 FROM resumes WHERE id = ?", resumeId)) throw notFound("This résumé");
    if (input.parentId) versionRow(db, input.parentId);
    const { last } = get<{ last: number }>(db, "SELECT coalesce(max(number), 0) AS last FROM resume_versions WHERE resume_id = ?", resumeId)!;
    const id = newId();
    run(
      db,
      "INSERT INTO resume_versions (id, resume_id, number, body, parent_id, file_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id, resumeId, Math.max(last, Number(getMeta(db, "resume-last-number:" + resumeId) ?? 0)) + 1, body, input.parentId, input.fileId ?? null, input.note, now(),
    );
    return id;
  });
}

export function saveTailored(
  db: DatabaseSync, position: { id: string; company: string; role: string }, input: { body: string; parentId: string; note: string },
): string {
  return tx(db, () => {
    versionRow(db, input.parentId);
    let resume = get<{ id: string }>(db, "SELECT id FROM resumes WHERE position_id = ?", position.id);
    if (!resume) {
      resume = { id: newId() };
      run(
        db, "INSERT INTO resumes (id, name, kind, position_id, created_at) VALUES (?, ?, 'tailored', ?, ?)",
        resume.id, `${position.company} · ${position.role}`, position.id, now(),
      );
    }
    return addVersion(db, resume.id, input);
  });
}

export function renameResume(db: DatabaseSync, id: string, name: string): void {
  if (!name) throw new AppError(400, "Name the résumé.");
  if (run(db, "UPDATE resumes SET name = ? WHERE id = ?", name, id) === 0) throw notFound("This résumé");
}

// Stored documents

export interface FileRow {
  id: string;
  name: string;
  mime: string;
  sha256: string;
  bytes: Uint8Array;
}

export function storePdf(db: DatabaseSync, name: string, bytes: Uint8Array): string {
  if (Buffer.from(bytes.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new AppError(415, "That file is not a PDF.");
  const id = newId();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  run(db, "INSERT INTO files (id, name, mime, sha256, bytes, created_at) VALUES (?, ?, 'application/pdf', ?, ?, ?)", id, name, sha256, bytes, now());
  return id;
}

const MARKDOWN_MIME = "text/markdown; charset=utf-8";
export const isMarkdownName = (name: string): boolean => /\.(md|markdown)$/i.test(name);

/** Decodes a Markdown file. Refuses empty files and anything that is not UTF-8 text. */
export function readMarkdown(bytes: Uint8Array): string {
  if (bytes.length === 0) throw new AppError(422, "That file is empty. Choose a Markdown file that has your résumé in it.");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AppError(415, "That file is not text. Choose a Markdown file saved as UTF-8, or import a PDF instead.");
  }
  // Tab, line feed, form feed and carriage return are ordinary in text; the other control characters mean a binary file.
  if (/[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]/.test(text)) {
    throw new AppError(415, "That file is not text. Choose a Markdown file saved as UTF-8, or import a PDF instead.");
  }
  if (!text.trim()) throw new AppError(422, "That file has only blank space in it. Choose a Markdown file that has your résumé in it.");
  return text;
}

export function storeMarkdown(db: DatabaseSync, name: string, bytes: Uint8Array): string {
  const id = newId();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  run(db, "INSERT INTO files (id, name, mime, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, name, MARKDOWN_MIME, sha256, bytes, now());
  return id;
}

export function readFile(db: DatabaseSync, id: string): FileRow {
  const row = get<FileRow>(db, "SELECT * FROM files WHERE id = ?", id);
  if (!row) throw notFound("This document");
  return row;
}

/**
 * The document recorded as sent is always a PDF; an imported Markdown original is never one.
 * Files stored by older versions carry a PDF label on the strength of a signature alone, so the bytes are opened too.
 */
async function assertSentPdf(db: DatabaseSync, id: string): Promise<void> {
  const file = readFile(db, id);
  if (file.mime !== "application/pdf") throw new AppError(415, "Only a PDF can be recorded as the résumé you sent. Export this version as a PDF and attach that.");
  await assertPdf(file.bytes);
}

export const pdfName = (label: string): string => `${label.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")}.pdf`;

export async function versionPdf(row: VersionRow): Promise<{ name: string; bytes: Buffer }> {
  const label = `${row.name} v${row.number}`;
  return { name: pdfName(label), bytes: await renderResume(row.body, label, row.created_at) };
}

/**
 * Freezes the exact document that was sent. Either the PDF of a saved version
 * is drawn and stored now, or an already stored outside file is attached.
 */
export async function recordSubmission(
  database: () => DatabaseSync, positionId: string,
  input: { resumeVersionId: string | null; fileId: string | null; submittedOn: string; note: string },
): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.submittedOn) || Number.isNaN(Date.parse(input.submittedOn))) {
    throw new AppError(400, "Enter the date you applied.");
  }
  const checked = database();
  const version = input.resumeVersionId ? versionRow(checked, input.resumeVersionId) : null;
  if (!version && !input.fileId) throw new AppError(400, "Choose the résumé version or the PDF you sent.");
  if (input.fileId) await assertSentPdf(checked, input.fileId);
  const drawn = input.fileId ? null : await versionPdf(version!);
  // A restore swaps the workspace; what was checked or drawn above belongs to the one it replaced.
  const db = database();
  if (db !== checked) throw new AppError(409, "The workspace was restored while this was being recorded. Record the submission again.");
  return tx(db, () => {
    const position = get<{ status: string }>(db, "SELECT status FROM positions WHERE id = ?", positionId);
    if (!position) throw notFound("This position");
    const fileId = drawn ? storePdf(db, drawn.name, drawn.bytes) : readFile(db, input.fileId!).id;
    const id = newId();
    run(
      db,
      "INSERT INTO submissions (id, position_id, resume_version_id, file_id, submitted_on, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      id, positionId, input.resumeVersionId, fileId, input.submittedOn, input.note, now(),
    );
    if (position.status === "Interested") {
      run(db, "UPDATE positions SET status = 'Applied' WHERE id = ?", positionId);
      run(db, "INSERT INTO status_events (position_id, status, at) VALUES (?, 'Applied', ?)", positionId, now());
    }
    touchPosition(db, positionId);
    return id;
  });
}
