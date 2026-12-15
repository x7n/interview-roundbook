import type { DatabaseSync } from "node:sqlite";
import type { Criterion, CriterionResult, SuggestedEdit } from "../shared/types.ts";
import { newId, now, run, tx } from "./db.ts";
import { AppError } from "./errors.ts";
import { positionRow, readCriteria, touch } from "./positions.ts";
import { versionRow } from "./resumes.ts";

const REQUIREMENTS = /\b(requirements?|qualifications?|what (we|you).{0,30}(look|need|bring|have)|you (have|bring|will bring|might|should have)|who you are|about you|skills|must have|experience you)\b/i;
const CONCRETE = /\b(experience|knowledge|proficien|familiar|understanding|ability|skill|degree|years|track record|expertise|fluen|comfortable|background|history of|proven)\b/i;

/** Proposes criteria from the posting's own requirement list; the person edits them before scoring. */
export function draftCriteria(description: string): { name: string; detail: string; weight: number }[] {
  const items: { text: string; listed: boolean }[] = [];
  let wanted = false;
  for (const raw of description.split("\n")) {
    const line = raw.trim();
    const item = /^[-•*]\s+(.+)$/.exec(line)?.[1];
    if (item) {
      if (item.length >= 12 && (wanted || CONCRETE.test(item))) items.push({ text: item, listed: wanted });
    } else if (line !== "") {
      wanted = line.length <= 80 && REQUIREMENTS.test(line);
    }
  }
  const listed = items.filter((item) => item.listed);
  return (listed.length >= 3 ? listed : items).slice(0, 6).map(({ text }, index) => {
    const name = shortName(text);
    return { name, detail: name === text ? "" : text, weight: index < 2 ? 4 : 2 };
  });
}

function shortName(text: string): string {
  const clause = text.split(/[.;:(]|, (?:and|including|such as|with)\b| – | — /)[0]!.trim();
  const words = clause.split(/\s+/);
  return words.length <= 9 ? clause : `${words.slice(0, 9).join(" ").replace(/[,\s]+(a|an|the|and|or|of|in|with|to|for)?$/, "")}…`;
}

export function saveCriteria(db: DatabaseSync, positionId: string, criteria: { name: string; detail: string; weight: number }[]): void {
  tx(db, () => {
    positionRow(db, positionId);
    run(db, "DELETE FROM criteria WHERE position_id = ?", positionId);
    criteria.forEach((criterion, ord) => {
      if (!criterion.name.trim()) throw new AppError(400, "Name every criterion.");
      if (!Number.isInteger(criterion.weight) || criterion.weight < 1 || criterion.weight > 10) {
        throw new AppError(400, "Give every criterion between 1 and 10 points.");
      }
      run(
        db, "INSERT INTO criteria (id, position_id, ord, name, detail, weight) VALUES (?, ?, ?, ?, ?, ?)",
        newId(), positionId, ord, criterion.name.trim(), criterion.detail.trim(), criterion.weight,
      );
    });
    touch(db, positionId);
  });
}

const comparable = (text: string): string =>
  text.normalize("NFKC").toLowerCase().replace(/[“”„]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/\*\*|^#+ |^- /gm, "").replace(/\s+/g, " ").trim();

/** A quote counts only when the résumé contains it, ignoring case, spacing and typographic marks. */
export function quoteAppears(quote: string, resume: string): boolean {
  const wanted = comparable(quote).replace(/^["'.…\s]+|["'.…\s]+$/g, "");
  return wanted.length >= 3 && comparable(resume).includes(wanted);
}

export interface Assessment {
  criterionId: string;
  points: number;
  evidence: string[];
  gap: string;
}

/**
 * Turns proposed points into a result the résumé supports. Whoever proposed
 * them, points stay within the criterion's weight, and without one verifiable
 * quote a criterion earns nothing.
 */
export function settle(criteria: Criterion[], assessments: Assessment[], resume: string): { results: CriterionResult[]; points: number; outOf: number } {
  const results = criteria.map((criterion): CriterionResult => {
    const found = assessments.find((a) => a.criterionId === criterion.id);
    const quotes = (found?.evidence ?? []).map((quote) => quote.trim()).filter(Boolean);
    const evidence = quotes.filter((quote) => quoteAppears(quote, resume));
    const proposed = Number.isFinite(found?.points) ? Math.round(found!.points) : 0;
    return {
      criterionId: criterion.id,
      name: criterion.name,
      weight: criterion.weight,
      points: evidence.length > 0 ? Math.min(Math.max(proposed, 0), criterion.weight) : 0,
      evidence,
      rejected: quotes.filter((quote) => !evidence.includes(quote)),
      gap: found?.gap.trim() ?? "",
    };
  });
  return {
    results,
    points: results.reduce((sum, r) => sum + r.points, 0),
    outOf: results.reduce((sum, r) => sum + r.weight, 0),
  };
}

export function saveReview(
  db: DatabaseSync, positionId: string,
  input: { resumeVersionId: string; assessments: Assessment[]; method: "manual" | "local-ai"; model: string | null; prompt: string | null },
): string {
  const position = positionRow(db, positionId);
  const criteria = readCriteria(db, positionId);
  if (criteria.length === 0) throw new AppError(400, "Add at least one criterion before scoring.");
  const { body } = versionRow(db, input.resumeVersionId);
  const { results, points, outOf } = settle(criteria, input.assessments, body);
  if (input.method === "local-ai") {
    // Small models name something missing even where they gave full points.
    for (const result of results) if (result.points === result.weight) result.gap = "";
  }
  const id = newId();
  run(
    db,
    `INSERT INTO match_reviews (id, position_id, resume_version_id, method, model, prompt, description, results, points, out_of, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, positionId, input.resumeVersionId, input.method, input.model, input.prompt, position.description, JSON.stringify(results), points, outOf, now(),
  );
  touch(db, positionId);
  return id;
}

/**
 * Figures, names and tools in a rewrite that the résumé never mentions. These
 * are what an invented achievement looks like, so each one is shown before the
 * person can accept the edit.
 */
export function unsupportedTerms(replacement: string, resume: string): string[] {
  const known = new Set(comparable(resume).split(/[^\p{L}\p{N}+#.%$]+/u).map((word) => word.replace(/^\.+|\.+$/g, "")));
  const found = new Set<string>();
  for (const sentence of replacement.split(/(?<=[.!?])\s+|\n/)) {
    const words = sentence.replace(/^[-#*\s]+/, "").split(/[^\p{L}\p{N}+#.%$]+/u).filter(Boolean);
    words.forEach((raw, index) => {
      const word = raw.replace(/^\.+|\.+$/g, "");
      const specific = /\d/.test(word) || /[+#]/.test(word) || /\p{Ll}\p{Lu}|\p{Lu}{2,}/u.test(word) || (index > 0 && /^\p{Lu}/u.test(word));
      if (specific && !known.has(word.toLowerCase())) found.add(word);
    });
  }
  return [...found];
}

/** Keeps only edits that point at one exact passage of the résumé. */
export function checkEdits(edits: { find: string; replace: string; reason: string }[], resume: string): SuggestedEdit[] {
  return edits
    .map((edit) => ({ find: edit.find.trim(), replace: edit.replace.trim(), reason: edit.reason.trim() }))
    .filter((edit) => edit.find !== "" && edit.find !== edit.replace && resume.split(edit.find).length === 2)
    .map((edit) => ({ ...edit, unsupported: unsupportedTerms(edit.replace, resume) }));
}
