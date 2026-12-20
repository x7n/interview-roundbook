import { useState } from "react";
import { companyNameKey } from "../../shared/company-name.ts";
import { place } from "../../shared/applications.ts";
import { type CompanyDetail, type ApplicationJob, type Source, type PostingSummary } from "../../shared/types.ts";
import { useApi, api } from "./api.ts";
import { Button, Dialog, Failed, Field, Select, useAction } from "./ui.tsx";
import { where } from "./Applications.tsx";

type Job = ApplicationJob & { history: { at: string; kind: string; detail: string; due: string }[] };
const closed = (job: Job) => ["Rejected", "Withdrawn"].includes(job.status);
const date = (iso: string) => new Date(iso.length === 10 ? iso + "T12:00:00" : iso).toLocaleDateString();

export function CompanyTracker({ company, reload }: { company: CompanyDetail; reload: () => Promise<void> }) {
  const postings = useApi<PostingSummary[]>("/api/postings");
  const tracker = useApi<Job[]>(`/api/companies/${company.id}/tracker`);
  const { busy, act } = useAction();
  const [filter, setFilter] = useState("");
  const jobs = [...(tracker.data ?? [])].sort((a, b) => Number(closed(a)) - Number(closed(b)));
  const active = jobs.filter((j) => !closed(j)).length;
  const openings =
    postings.data?.filter(
      (p) =>
        (!p.positionId && companyNameKey(p.company) === companyNameKey(company.name)) ||
        company.positions.some((position) => position.id === p.positionId),
    ) ?? [];
  const refresh = async () => {
    await Promise.all([tracker.reload(), postings.reload(), reload()]);
  };
  return (
    <>
      <details className="fold">
        <summary>
          Openings<small>{openings.length} saved listings</small>
        </summary>
        <section className="stack">
          <div className="row between">
            <Field label="Filter openings">
              {(id) => <input type="search" id={id} value={filter} onChange={(e) => setFilter(e.target.value)} />}
            </Field>
            <a className="btn" href={`#/openings/target?company=${encodeURIComponent(company.name)}`}>
              Find openings →
            </a>
          </div>
          <Discover company={company} refresh={refresh} />
          {postings.error && <Failed message={postings.error} />}
          <p className="hint">
            Search connected boards or save an opening in Openings. Mark applied records your application locally.
          </p>
          {openings
            .filter((p) => [p.location, p.title, p.role].join(" ").toLowerCase().includes(filter.toLowerCase()))
            .map((p) => {
              const job = jobs.find((j) => j.id === p.positionId);
              return (
                <div className="row between entry" key={p.id}>
                  <div className="grow">
                    <a href={p.positionId ? `#/position/${p.positionId}` : `#/openings/${p.id}`}>
                      <b>{p.title}</b>
                    </a>
                    <p className="muted">
                      {p.location} · {p.availability} · {p.source}
                    </p>
                  </div>
                  {p.url && (
                    <a href={p.url} target="_blank" rel="noreferrer">
                      Original listing
                    </a>
                  )}
                  {job ? (
                    <a href={`#/position/${job.id}`}>{job.status}</a>
                  ) : (
                    <Button
                      disabled={!!busy || p.availability === "closed" || !tracker.ready}
                      onClick={() =>
                        act(p.id, async () => {
                          await api("POST", `/api/postings/${p.id}/apply`);
                          await refresh();
                        })
                      }
                    >
                      Mark applied
                    </Button>
                  )}
                </div>
              );
            })}
          {company.positions
            .filter((p) => !openings.some((o) => o.positionId === p.id))
            .map((p) => (
              <a key={p.id} href={`#/position/${p.id}`}>
                {p.title} · {p.status}
              </a>
            ))}
        </section>
      </details>
      <details className="fold">
        <summary>
          Applications
          <small>
            {active} active · {jobs.length - active} closed
          </small>
        </summary>
        <section>
          {tracker.error && <Failed message={tracker.error} />}
          {!jobs.length && <p>Mark an opening applied to track it here.</p>}
          {jobs.map((job) => (
            <Card key={job.id} job={job} refresh={refresh} />
          ))}
        </section>
      </details>
    </>
  );
}

function Card({ job, refresh }: { job: Job; refresh: () => Promise<void> }) {
  const { busy, act } = useAction();
  const [editing, setEditing] = useState(false);
  const action = job.history.find((h) => h.kind === "Next action");
  const applied = job.appliedOn ?? job.history.findLast((h) => h.detail === "Applied" && h.kind === "Status")?.at;
  const stage = where(job, place(job.status, job.rounds, job.atRound));
  const update = (suffix: string, data: object) =>
    act("save", async () => {
      await api(suffix ? "PUT" : "PATCH", `/api/positions/${job.id}${suffix}`, { ...data, expected: job.updatedAt });
      setEditing(false);
      await refresh();
    });
  return (
    <article className="entry stack">
      <div className="ledger">
        <div>
          <h3>
            <a href={`#/position/${job.id}`}>{job.title}</a>
          </h3>
          <p>{applied ? "Applied " + date(applied) : "Application date unknown"}</p>
          <small>Updated {date(job.updatedAt)}</small>
        </div>
        <div className="stack">
          <Select
            label="Status"
            value={job.status}
            options={["Applied", "Interviewing", "Offer", "Rejected", "Withdrawn"]}
            disabled={!!busy}
            onChange={(status) => update("", { status })}
          />
          <b>{stage}</b>
          {!closed(job) && !job.rounds.some((r) => r.result) && job.rounds.length > 0 && (
            <Select
              label="Stage"
              options={[["", "Not set"], ...job.rounds.map((r) => [r.id, r.name] as [string, string])]}
              value={job.atRound ?? ""}
              disabled={!!busy}
              onChange={(roundId) => update("/stage", { roundId: roundId || null })}
            />
          )}
        </div>
        <div className="stack">
          <b className="eyebrow">Next action</b>
          <p>{action?.detail || (closed(job) ? "Closed" : "No action scheduled")}</p>
          {action?.due && <b>Due {date(action.due)}</b>}
          <div className="row">
            <Button small onClick={() => setEditing(true)}>
              Edit next action
            </Button>
            {!closed(job) && (
              <Button small disabled={!!busy} onClick={() => update("", { status: "Rejected" })}>
                Mark rejected
              </Button>
            )}
          </div>
        </div>
      </div>
      <details>
        <summary>Change log · {job.history.length}</summary>
        {job.history.map((h, i) => (
          <p key={i}>
            {new Date(h.at).toLocaleString()} · {h.kind} · {h.detail || "Cleared"} {h.due && " · Due " + date(h.due)}
          </p>
        ))}
      </details>
      {editing && (
        <Dialog title={job.title} onClose={() => setEditing(false)}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void update("/action", Object.fromEntries(new FormData(e.currentTarget)));
            }}
          >
            <Field label="Next action">{(id) => <input id={id} name="detail" maxLength={2000} defaultValue={action?.detail} />}</Field>
            <Field label="Due date">{(id) => <input id={id} name="due" type="date" defaultValue={action?.due} />}</Field>
            <Button type="submit" disabled={!!busy}>
              Save action
            </Button>
          </form>
        </Dialog>
      )}
    </article>
  );
}

type Listing = { id: string; title: string; location: string; company: string; url: string | null };
type BoardResult = { name: string; state: string; message: string; postings: Listing[] };

function Discover({ company, refresh }: { company: CompanyDetail; refresh: () => Promise<void> }) {
  const sources = useApi<Source[]>("/api/sources");
  const [results, setResults] = useState<BoardResult[]>([]);
  const { busy, act } = useAction();
  const boards =
    sources.data?.filter((s) => s.kind !== "index" && s.enabled && companyNameKey(s.name) === companyNameKey(company.name)) ?? [];
  if (sources.error) return <Failed message={sources.error} />;
  if (!sources.ready) return null;
  if (!boards.length) return <p>No enabled board matches this company. Use Find openings to connect a board or paste a listing.</p>;
  return (
    <div className="stack">
      <p className="hint">Checking {boards.map((b) => b.name).join(", ")} contacts the employer boards. Your roles stay local.</p>
      <Button
        disabled={!!busy}
        onClick={() =>
          act("search", async () => {
            const preview = await api<{ sources: BoardResult[] }>("POST", "/api/search/preview", {
              sourceIds: boards.map((b) => b.id),
              roles: company.roles.map((r) => r.name),
              fresh: true,
            });
            setResults(preview.sources);
          })
        }
      >
        {busy === "search" ? "Searching…" : "Check employer boards"}
      </Button>
      {results.map((result, i) => (
        <div key={i} className="stack">
          <b>
            {result.name} · {result.state === "done" ? result.postings.length + " matches" : result.message || "Board unavailable"}
          </b>
          {result.postings.map((p) => (
            <div className="row between" key={p.id}>
              <div className="grow">
                {p.url ? (
                  <a target="_blank" rel="noreferrer" href={p.url}>
                    {p.title}
                  </a>
                ) : (
                  p.title
                )}{" "}
                · {p.location}
              </div>
              <Button
                small
                disabled={!!busy}
                onClick={() =>
                  act(p.id, async () => {
                    await api("POST", `/api/search/preview/${p.id}/save`);
                    setResults((old) =>
                      old.map((source) => ({ ...source, postings: source.postings.filter((item) => item.id !== p.id) })),
                    );
                    await refresh();
                  })
                }
              >
                Save opening
              </Button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
