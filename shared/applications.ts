import { STAGES, type ApplicationJob, type PositionDetail, type Stage, type Status } from "./types.ts";

type PlaceRound = { id: string; stage: Stage; result: "passed" | "ended" | null };

/**
 * Where a job is on its path. Rounds come as the server reads them, where a
 * round without a result of its own already counts as passed when a later round
 * has one, so a passed round is simply one whose result is passed.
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
  /** Every round has passed and the job is still going, so the person is asked for the outcome. */
  allPassed: boolean;
  /** Passed its first round. An Offer set by hand with no recorded pass does not count. */
  pastFirst: boolean;
}

export function place(status: Status, rounds: PlaceRound[], atRound: string | null): Place {
  const last = rounds.findLastIndex((round) => round.result !== null);
  let passed = 0;
  while (passed < rounds.length && rounds[passed]!.result === "passed") passed++;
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
    allPassed: live && rounds.length > 0 && passed === rounds.length,
    pastFirst: rounds.length > 0 && passed > 0,
  };
}

/**
 * Whether a job was applied for. Applied, Interviewing and Offer say so. Rejected
 * and Withdrawn only count with evidence that it went further than Interested:
 * a submission, a round result, or an earlier Applied, Interviewing or Offer.
 */
export function wasApplied(job: { status: Status; history: readonly Status[]; sent: boolean; results: number }): boolean {
  if (job.status === "Applied" || job.status === "Interviewing" || job.status === "Offer") return true;
  if (job.sent) return true;
  if (job.status === "Interested") return false;
  return job.results > 0 || job.history.some((status) => status === "Applied" || status === "Interviewing" || status === "Offer");
}

export interface Counts {
  applied: ApplicationJob[];
  pastFirst: ApplicationJob[];
  going: ApplicationJob[];
  offers: ApplicationJob[];
  stages: { stage: Stage; name: string; reached: ApplicationJob[]; movedOn: ApplicationJob[]; there: ApplicationJob[]; ended: ApplicationJob[] }[];
}

/** Takes the jobs already applied for. Every count is a list of jobs, so a number can never differ from the rows it opens. */
export function tally(jobs: ApplicationJob[]): Counts {
  const applied = jobs;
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

export type PathStep = { name: string; state: "done" | "now" | "todo" | "ended" | "skipped" };

/**
 * The whole path of one job in order, from Match to Offer, for a one-line summary.
 * Only one step is current. Before the job is applied for that is the next
 * preparation step; after, it is the round the job is at, the wait for an answer, or the offer.
 */
export function path(
  position: Pick<PositionDetail, "steps" | "status" | "atRound"> & { rounds: (PlaceRound & { name: string })[] },
  sent: boolean,
): PathStep[] {
  const at = place(position.status, position.rounds, position.atRound);
  const steps: PathStep[] = (["Match", "Tailor", "Submit"] as const).map((name, index): PathStep => {
    const state = position.steps[(index + 4) as 4 | 5 | 6];
    if (state === "done") return { name, state: "done" };
    if (sent) return { name, state: "skipped" };
    return { name, state: state === "now" ? "now" : state === "skipped" ? "skipped" : "todo" };
  });
  steps.push({ name: "Applied", state: !sent ? "todo" : at.waiting ? "now" : "done" });
  position.rounds.forEach((round, index) => {
    // A job that has not been applied for keeps any saved round, but none of them is where it is.
    const state: PathStep["state"] = !sent ? "todo" : index < at.passed ? "done" : index === at.endedAt ? "ended" : index === at.at ? "now" : "todo";
    steps.push({ name: round.name, state });
  });
  steps.push({ name: "Offer", state: sent && at.state === "offer" ? "done" : sent && at.allPassed ? "now" : "todo" });
  return steps;
}
