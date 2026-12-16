import { STAGES, type ApplicationJob, type PositionDetail, type Stage, type Status } from "./types.ts";

type PlaceRound = { id: string; stage: Stage; result: "passed" | "ended" | null };

/**
 * Where a job is on its path. A round with no result counts as passed when a
 * later round has one, the same rule the server uses to read rounds, so a list
 * built from raw results and one built from read rounds place a job alike.
 */
export interface Place {
  /** offer and ended are finished; going is still in the process. */
  state: "going" | "offer" | "ended";
  /** Rounds passed from the first one, in order. */
  passed: number;
  /** Index of the round the job is at now, or null. */
  at: number | null;
  /** Index of the round where the process ended, or null. */
  endedAt: number | null;
  /** Interviewing with no round chosen and no result: the person has not said which round. */
  stageNotSet: boolean;
  /** Applied and not yet heard back. */
  waiting: boolean;
  /** Passed its first round, or holds an offer. */
  pastFirst: boolean;
}

export function place(status: Status, rounds: PlaceRound[], atRound: string | null): Place {
  const last = rounds.findLastIndex((round) => round.result !== null);
  const own = (index: number) => rounds[index]!.result;
  let passed = 0;
  while (passed < rounds.length && (own(passed) === "passed" || (own(passed) === null && passed < last))) passed++;
  const ended = rounds.findIndex((round) => round.result === "ended");
  const closed = status === "Rejected" || status === "Withdrawn";
  const state: Place["state"] = status === "Offer" ? "offer" : closed || ended >= 0 ? "ended" : "going";
  const picked = rounds.findIndex((round) => round.id === atRound);
  const next = passed < rounds.length ? passed : null;
  // A result decides where the job is; a picked round only matters while there are none.
  const current = last >= 0 ? next : picked >= 0 ? picked : null;
  const live = state === "going";
  const endedAt = ended >= 0 ? ended : closed ? current : null;
  return {
    state,
    passed,
    at: live ? current : null,
    endedAt,
    stageNotSet: live && status === "Interviewing" && current === null && !(last >= 0 && next === null),
    waiting: live && status === "Applied" && current === null,
    pastFirst: status === "Offer" || (rounds.length > 0 && passed > 0),
  };
}

export const isApplied = (job: Pick<ApplicationJob, "status" | "appliedOn">): boolean => job.status !== "Interested" || job.appliedOn !== null;

export interface Counts {
  applied: ApplicationJob[];
  pastFirst: ApplicationJob[];
  going: ApplicationJob[];
  offers: ApplicationJob[];
  stages: { stage: Stage; name: string; reached: ApplicationJob[]; movedOn: ApplicationJob[]; there: ApplicationJob[]; ended: ApplicationJob[] }[];
}

/** Every count is a list of jobs, so a number can never differ from the rows it opens. */
export function tally(jobs: ApplicationJob[]): Counts {
  const applied = jobs.filter(isApplied);
  const placed = applied.map((job) => ({ job, at: place(job.status, job.rounds, job.atRound) }));
  const stages = (Object.keys(STAGES) as Stage[]).map((stage) => {
    const movedOn: ApplicationJob[] = [];
    const there: ApplicationJob[] = [];
    const ended: ApplicationJob[] = [];
    for (const { job, at } of placed) {
      // Each job counts once per kind, by the last round of that kind it reached.
      let last: "movedOn" | "there" | "ended" | null = null;
      job.rounds.forEach((round, index) => {
        if (round.stage !== stage) return;
        if (index < at.passed) last = "movedOn";
        else if (index === at.endedAt) last = "ended";
        else if (index === at.at) last = "there";
      });
      if (last === "movedOn") movedOn.push(job);
      else if (last === "there") there.push(job);
      else if (last === "ended") ended.push(job);
    }
    return { stage, name: STAGES[stage], reached: [...movedOn, ...there, ...ended], movedOn, there, ended };
  });
  return {
    applied,
    pastFirst: placed.filter(({ at }) => at.pastFirst).map(({ job }) => job),
    going: placed.filter(({ at }) => at.state === "going").map(({ job }) => job),
    offers: placed.filter(({ at }) => at.state === "offer").map(({ job }) => job),
    stages: stages.filter((row) => row.reached.length > 0),
  };
}

export type PathStep = { name: string; state: "done" | "now" | "todo" | "ended" };

/** The whole path of one job in order, from Match to Offer, for a one-line summary. */
export function path(position: Pick<PositionDetail, "steps" | "status" | "rounds" | "atRound">): PathStep[] {
  const at = place(position.status, position.rounds, position.atRound);
  const steps: PathStep[] = (["Match", "Tailor", "Submit"] as const).map((name, index): PathStep => {
    const state = position.steps[(index + 4) as 4 | 5 | 6];
    return { name, state: state === "done" ? "done" : state === "now" ? "now" : "todo" };
  });
  const sent = position.status !== "Interested";
  steps.push({ name: "Applied", state: sent ? "done" : "todo" });
  position.rounds.forEach((round, index) => {
    const state: PathStep["state"] = index < at.passed ? "done" : index === at.endedAt ? "ended" : index === at.at ? "now" : "todo";
    steps.push({ name: round.name, state });
  });
  steps.push({ name: "Offer", state: at.state === "offer" ? "done" : at.state === "going" && at.at === null && at.passed > 0 && at.passed === position.rounds.length ? "now" : "todo" });
  return steps;
}
