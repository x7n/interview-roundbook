import { useMemo, useState } from "react";
import { place, tally, type Place } from "../../shared/applications.ts";
import { STATUSES, type ApplicationJob, type Applications as Data, type BoardRow, type PositionDetail } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { Button, day, Empty, Failed, Select, useAction } from "./ui.tsx";

const ALL = "";
type Part = "all" | "movedOn" | "there" | "ended";
type Shown = { kind: "count"; key: "applied" | "pastFirst" | "going" | "offers" } | { kind: "stage"; stage: string; part: Part };
const COUNTS = [["applied", "Applied"], ["pastFirst", "Past the first screen"], ["going", "Still going"], ["offers", "Offers"]] as const;
const PART_WORDS: Record<Exclude<Part, "all">, string> = { movedOn: "Moved on", there: "There now", ended: "Ended there" };

/** What the page says a job is doing now, in words. */
export function where(job: ApplicationJob, at: Place): string {
  if (at.state === "offer") return "Offer";
  if (at.endedAt !== null) return `Ended at ${job.rounds[at.endedAt]!.name}`;
  if (at.state === "ended") return "Closed";
  if (at.at !== null) return job.rounds[at.at]!.name;
  if (at.stageNotSet) return "Stage not set";
  if (at.waiting) return "Waiting to hear back";
  return job.rounds.length > 0 && at.passed === job.rounds.length ? "All rounds passed" : "Applied";
}

/** The last move: what to say, the job it moved, and how to take it back. */
interface Move { text: string; jobId: string; undo: () => Promise<unknown> }

export function Applications({ go }: { go: (path: string) => void }) {
  const data = useApi<Data>("/api/applications");
  const { busy, act } = useAction();
  const [company, setCompany] = useState(ALL);
  const [role, setRole] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [shown, setShown] = useState<Shown>({ kind: "count", key: "applied" });
  const [last, setLast] = useState<Move | null>(null);
  const all = data.data;
  const choices = useMemo(() => {
    const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
    const rows = [...(all?.applied ?? []), ...(all?.notApplied ?? [])];
    return { companies: unique(rows.map((row) => row.company)), roles: unique(rows.map((row) => row.role)) };
  }, [all]);
  const keep = (row: { company: string; role: string; status: string }) => (!company || row.company === company) && (!role || row.role === role) && (!status || row.status === status);
  const jobs = useMemo(() => (all?.applied ?? []).filter(keep), [all, company, role, status]);
  const waiting = useMemo(() => (all?.notApplied ?? []).filter(keep), [all, company, role, status]);
  const counts = useMemo(() => tally(jobs), [jobs]);

  if (data.error) return <Failed message={data.error} />;
  if (!all) return null;

  const list: { title: string; jobs: ApplicationJob[]; parts?: Map<string, string> } = (() => {
    if (shown.kind === "count") return { title: COUNTS.find(([key]) => key === shown.key)![1], jobs: counts[shown.key] };
    const row = counts.stages.find((item) => item.stage === shown.stage);
    if (!row) return { title: "Stage", jobs: [] };
    const parts = new Map<string, string>();
    for (const key of ["movedOn", "there", "ended"] as const) for (const job of row[key]) parts.set(job.id, PART_WORDS[key]);
    const from = shown.part === "all" ? row.reached : row[shown.part];
    return { title: shown.part === "all" ? row.name : `${row.name}: ${PART_WORDS[shown.part].toLowerCase()}`, jobs: from, parts };
  })();

  /** Runs one move, then keeps how to take it back: the job's state from before it, tied to the revision the move answered. */
  const move = (job: ApplicationJob, text: string, work: () => Promise<PositionDetail>, roundId: string | null = null) =>
    act(job.id, async () => {
      let moved: PositionDetail;
      try {
        moved = await work();
      } catch (error) {
        // The job moved on elsewhere: show where it is now instead of leaving a stale row.
        await data.reload();
        throw error;
      }
      setLast({
        text, jobId: job.id,
        undo: () => api("POST", `/api/positions/${job.id}/undo`, { status: job.status, atRound: job.atRound, roundId, expected: moved.updatedAt }),
      });
      await data.reload();
    });
  const reverse = () => act("undo", async () => { await last!.undo(); setLast(null); await data.reload(); });
  // Every move names the revision it was made from, so a row that is out of date cannot overwrite a newer edit.
  const setJobStatus = (job: ApplicationJob, to: string) => api<PositionDetail>("PATCH", `/api/positions/${job.id}`, { status: to, expected: job.updatedAt });
  const result = (job: ApplicationJob, roundId: string, body: object) => api<PositionDetail>("PUT", `/api/rounds/${roundId}/result`, { ...body, expected: job.updatedAt });

  const outcome = (job: ApplicationJob, to: "Offer" | "Rejected" | "Withdrawn", label = to) => (
    <Button key={to} small disabled={!!busy} onClick={() => move(job, `${job.company} is now ${to}.`, () => setJobStatus(job, to))}>{label}</Button>
  );
  /** The choices that close a job, offered wherever the job is shown after a move. */
  const outcomes = (job: ApplicationJob) => {
    const at = place(job.status, job.rounds, job.atRound);
    if (at.allPassed) return <span className="row">{outcome(job, "Offer")}{outcome(job, "Rejected")}{outcome(job, "Withdrawn")}</span>;
    if (at.state === "ended" && at.endedAt !== null && job.status !== "Rejected" && job.status !== "Withdrawn" && job.status !== "Offer") {
      return <span className="row">{outcome(job, "Rejected")}{outcome(job, "Withdrawn")}</span>;
    }
    return null;
  };

  const actions = (job: ApplicationJob) => {
    const at = place(job.status, job.rounds, job.atRound);
    const unsure = !!busy;
    const closing = outcomes(job);
    if (closing) return closing;
    if (at.state !== "going") return null;
    if (at.waiting) {
      return (
        <span className="row">
          <Button small disabled={unsure} onClick={() => move(job, `${job.company} heard back. It is now Interviewing.`, () => api<PositionDetail>("POST", `/api/positions/${job.id}/heard-back`, { expected: job.updatedAt }))}>Heard back</Button>
          {outcome(job, "Rejected")}{outcome(job, "Withdrawn")}
        </span>
      );
    }
    if (at.stageNotSet) {
      if (job.rounds.length === 0) return <a className="btn btn-small" href={`#/position/${job.id}/practice`}>Add its rounds</a>;
      return (
        <Select
          label={`Pick the round for ${job.company}`} hideLabel value="" disabled={unsure}
          options={[["", "Pick the round"], ...job.rounds.map((round): [string, string] => [round.id, round.name])]}
          onChange={(roundId) => {
            if (!roundId) return;
            const name = job.rounds.find((round) => round.id === roundId)!.name;
            void move(job, `${job.company} is at ${name}.`, () => api<PositionDetail>("PUT", `/api/positions/${job.id}/stage`, { roundId, expected: job.updatedAt }));
          }}
        />
      );
    }
    if (at.at === null) return null;
    const round = job.rounds[at.at]!;
    return (
      <span className="row">
        <Button small disabled={unsure} onClick={() => move(job, `${job.company} passed ${round.name}.`, () => result(job, round.id, { result: "passed" }), round.id)}>Passed</Button>
        <Button small disabled={unsure} onClick={() => move(job, `${job.company} ended at ${round.name}.`, () => result(job, round.id, { result: "ended" }), round.id)}>Ended</Button>
      </span>
    );
  };
  const pending = last && all.applied.find((job) => job.id === last.jobId);

  const filtering = !!(company || role || status);
  const nothing = all.applied.length === 0 && all.notApplied.length === 0;
  const clear = () => { setCompany(ALL); setRole(ALL); setStatus(ALL); };
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Applications</h1>
          <p>Every job from the first match to the offer, and how the search is going.</p>
        </div>
        <div className="filters">
          <a className="btn btn-primary" href="#/openings">Find openings</a>
          {!nothing && (
            <>
              <Select label="Company" value={company} onChange={setCompany} options={[[ALL, "All companies"], ...choices.companies]} />
              <Select label="Role" value={role} onChange={setRole} options={[[ALL, "All roles"], ...choices.roles]} />
              <Select label="Status" value={status} onChange={setStatus} options={[[ALL, "Any status"], "Discovered", ...STATUSES]} />
            </>
          )}
        </div>
      </header>
      {(
        <>
          <div className="counts" role="group" aria-label="How the job hunt is going">
            {COUNTS.map(([key, name]) => (
              <button key={key} type="button" className="count" aria-pressed={shown.kind === "count" && shown.key === key} onClick={() => setShown({ kind: "count", key })}>
                <b>{counts[key].length}</b><span>{name}</span>
              </button>
            ))}
          </div>
          {last && (
            <p className="move" role="status">
              <span>{last.text}</span> <Button small disabled={!!busy} onClick={reverse}>Undo</Button>
              {pending && outcomes(pending)}
              <Button small tone="quiet" aria-label="Dismiss" onClick={() => setLast(null)}>×</Button>
            </p>
          )}
          {nothing && (
        <Empty title="No jobs yet">
            <p>Search public job pages and mark the roles that interest you. Each one appears here and moves through its rounds as you record them. To prepare for a company before there is a job, use Companies.</p>
            <div className="row">
              <Button tone="primary" onClick={() => go("/openings")}>Find openings</Button>
              <Button onClick={() => go("/companies")}>Open Companies</Button>
            </div>
          </Empty>
          )}
          {!nothing && filtering && counts.applied.length === 0 && waiting.length === 0 && (
            <Empty title="No jobs match these filters">
              <Button onClick={clear}>Clear filters</Button>
            </Empty>
          )}
          {!nothing && counts.stages.length > 0 && (
            <div className="stages" role="group" aria-label="Stages">
              <div className="stage-head" aria-hidden="true"><span>Stage</span><span>Moved on</span><span>There now</span><span>Ended there</span><span /></div>
              {counts.stages.map((row) => {
                const total = row.reached.length;
                const pressed = (part: Part) => shown.kind === "stage" && shown.stage === row.stage && shown.part === part;
                return (
                  <div className="stage-row" key={row.stage}>
                    <button type="button" className="stage-name" aria-pressed={pressed("all")} onClick={() => setShown({ kind: "stage", stage: row.stage, part: "all" })}>{row.name}</button>
                    {(["movedOn", "there", "ended"] as const).map((part) => (
                      <button key={part} type="button" className="stage-n" aria-label={`${row.name}: ${row[part].length} ${PART_WORDS[part].toLowerCase()}`} aria-pressed={pressed(part)} onClick={() => setShown({ kind: "stage", stage: row.stage, part })}>
                        <span className="lab">{PART_WORDS[part]}</span><b>{row[part].length}</b>
                      </button>
                    ))}
                    <span className="bar" aria-hidden="true">
                      {(["movedOn", "there", "ended"] as const).filter((part) => row[part].length > 0).map((part) => <i key={part} className={`bar-${part}`} style={{ width: `${(row[part].length / total) * 100}%` }} />)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {!nothing && (<>
          <section className="stack" aria-labelledby="list-title" aria-live="polite">
            <h2 id="list-title">{list.title} <small className="muted">{list.jobs.length}</small></h2>
            {list.jobs.length === 0 ? <p className="muted">No jobs here.</p> : (
              <ul className="jobs">
                {list.jobs.map((job) => {
                  const at = place(job.status, job.rounds, job.atRound);
                  return (
                    <li key={job.id} className="job">
                      <div className="job-main">
                        <a href={`#/position/${job.id}`}><b>{job.company}</b> {job.title}</a>
                        <small className="muted">{[job.appliedOn && `Applied ${day(job.appliedOn)}`, job.sent && `Sent ${job.sent}`, job.status].filter(Boolean).join(" · ")}</small>
                      </div>
                      <span className="tag">{list.parts?.get(job.id) ? `${list.parts.get(job.id)}: ` : ""}{where(job, at)}</span>
                      {actions(job)}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <section className="stack" aria-labelledby="waiting-title">
            <h2 id="waiting-title">Not applied for yet <small className="muted">{waiting.length}</small></h2>
            {waiting.length === 0 ? <p className="muted">{filtering ? "No job waiting matches these filters." : "Every job you saved has been applied for."}</p> : (
              <ul className="jobs">
                {waiting.map((row) => (
                  <li key={row.id} className="job">
                    <div className="job-main">
                      <a href={row.kind === "posting" ? `#/openings/${row.id}` : `#/position/${row.id}`}><b>{row.company}</b> {row.title}</a>
                      <small className="muted">{row.status}</small>
                    </div>
                    <span className="tag">Next: {next(row)}</span>
                    <a className="btn btn-small" href={row.kind === "posting" ? `#/openings/${row.id}` : `#/position/${row.id}/${next(row).toLowerCase()}`}>{next(row)}</a>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="muted small">The older <a href="#/board">position board</a> shows each job's seven steps and rounds.</p>
          </>)}
        </>
      )}
    </section>
  );
}

function next(row: BoardRow): string {
  if (row.kind === "posting") return "Interest";
  return ({ 3: "Interest", 4: "Match", 5: "Tailor", 6: "Submit", 7: "Submit" } as const)[row.stage];
}
