import type { DatabaseSync } from "node:sqlite";
import { ANY_ROLE, STAGES, type RoundOrigin, type Stage } from "../shared/types.ts";
import { all } from "./db.ts";
import { AppError } from "./errors.ts";

export interface NewRound {
  name: string;
  stage: Stage;
  origin: RoundOrigin;
  questions: string[];
}

export function checkStage(value: string): Stage {
  if (!Object.hasOwn(STAGES, value)) throw new AppError(400, "Choose one of the listed interview stages.");
  return value as Stage;
}

/**
 * Questions for a new round: ones this person has already prepared come first,
 * then ones written for the role, then ones that suit any role.
 */
export function suggestQuestions(db: DatabaseSync, stage: Stage, role: string, taken: Set<string>): string[] {
  const rows = all<{ id: string; roles: string; prepared: number }>(
    db,
    `SELECT q.id, q.roles, EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id AND a.body != '')
         OR EXISTS (SELECT 1 FROM diagrams d WHERE d.question_id = q.id)
         OR EXISTS (SELECT 1 FROM round_questions r WHERE r.question_id = q.id) AS prepared
     FROM questions q, json_each(q.stages) s WHERE s.value = ? AND q.retired = 0 ORDER BY q.rowid`,
    stage,
  );
  const ranked = rows
    .map(({ id, roles, prepared }) => {
      const fits = (JSON.parse(roles) as string[]).includes(role) ? 2 : (JSON.parse(roles) as string[]).includes(ANY_ROLE) ? 1 : 0;
      return { id, fits, rank: prepared * 4 + fits };
    })
    .filter((q) => q.fits > 0 && !taken.has(q.id))
    .sort((a, b) => b.rank - a.rank);
  const chosen = ranked.slice(0, 3).map((q) => q.id);
  for (const id of chosen) taken.add(id);
  return chosen;
}

/** Two lists are the same process when each position holds a round of the same name and stage. */
export function sameRounds(a: Pick<NewRound, "name" | "stage">[], b: Pick<NewRound, "name" | "stage">[]): boolean {
  const key = (round: Pick<NewRound, "name" | "stage">) => `${round.stage}:${round.name.trim().toLowerCase()}`;
  return a.length === b.length && a.every((round, index) => key(round) === key(b[index]!));
}

/** The same outline is not the same prep: rounds must also hold the same questions in the same order and share their origin. */
export function sameContent(a: NewRound[], b: NewRound[]): boolean {
  return sameRounds(a, b) && a.every((round, index) => round.origin === b[index]!.origin
    && round.questions.length === b[index]!.questions.length && round.questions.every((id, i) => id === b[index]!.questions[i]));
}
