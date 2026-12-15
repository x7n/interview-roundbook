import { useMemo, useState } from "react";
import { STATUSES, type BoardRow, type StepState } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { Button, day, Empty, Failed, Segmented, Select, useAction } from "./ui.tsx";

export const PHASES = {
  3: "Review interest",
  4: "Score the match",
  5: "Tailor the résumé",
  6: "Record submission",
  7: "Practice by round",
} as const;
const COLUMNS = [[3, "Interest"], [4, "Match"], [5, "Tailor"], [6, "Submit"], [7, "Practice"]] as const;
const ALL = "";

function StepCell({ state, name }: { state: StepState; name: string }) {
  if (state === "now") return <span className="step-cell now"><span className="sr">{name}: </span>Now</span>;
  const [mark, words] = { done: ["✓", "done"], todo: ["·", "not started"], skipped: ["–", "skipped"] }[state] as [string, string];
  return <span className={`step-cell ${state}`}><span aria-hidden="true">{mark}</span><span className="sr">{name}: {words}</span></span>;
}

export function Board({ focus, go }: { focus: string | undefined; go: (path: string) => void }) {
  const board = useApi<BoardRow[]>("/api/board");
  const [company, setCompany] = useState(ALL);
  const [role, setRole] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [view, setView] = useState<"steps" | "rounds">("steps");
  const rows = board.data ?? [];
  const choices = useMemo(() => {
    const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
    return { companies: unique(rows.map((row) => row.company)), roles: unique(rows.map((row) => row.role)) };
  }, [rows]);
  const shown = rows.filter((row) => (!company || row.company === company) && (!role || row.role === role) && (!status || row.status === status));
  const selected = shown.find((row) => row.id === focus) ?? shown[0];

  if (board.error) return <Failed message={board.error} />;
  if (!board.data) return null;
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Position board</h1>
          <p>{view === "steps" ? "Each row is one opening. Now marks its next step." : "Every interview round, in order. Open a round to prepare its questions."}</p>
        </div>
        {rows.length > 0 && (
          <div className="filters">
            <a className="btn btn-primary" href="#/openings">Find openings</a>
            <Select label="Company" value={company} onChange={setCompany} options={[[ALL, "All companies"], ...choices.companies]} />
            <Select label="Role" value={role} onChange={setRole} options={[[ALL, "All roles"], ...choices.roles]} />
            <Select label="Status" value={status} onChange={setStatus} options={[[ALL, "Any status"], "Discovered", ...STATUSES]} />
            <Segmented label="Show" value={view} onChange={setView} options={[["steps", "Steps"], ["rounds", "Rounds"]]} />
          </div>
        )}
      </header>
      {rows.length === 0 ? (
        <Empty title="No openings yet">
          <p>Search public job pages and mark the roles that interest you. Each one becomes a row here. A general résumé, when you have one, is used to score the match; you can also prepare for a company on its Companies page with no opening.</p>
          <div className="row">
            <Button tone="primary" onClick={() => go("/openings")}>Find openings</Button>
            <Button onClick={() => go("/resume")}>Start with your résumé</Button>
          </div>
        </Empty>
      ) : shown.length === 0 ? (
        <Empty title="No openings match these filters">
          <Button onClick={() => { setCompany(ALL); setRole(ALL); setStatus(ALL); }}>Clear filters</Button>
        </Empty>
      ) : (
        <div className="board-layout">
          <div className="board-table">
            <div className={view === "steps" ? "board-grid board-th" : "rounds-grid board-th"} aria-hidden="true">
              <span>Position</span>
              {view === "steps" ? COLUMNS.map(([step, name]) => <span key={step}>{step} · {name}</span>) : <span>Interview rounds</span>}
            </div>
            <ul>
              {shown.map((row) => (
                <li key={row.id}>
                  {view === "steps" ? (
                    <button type="button" className="board-grid board-row" aria-pressed={row === selected} onClick={() => go(`/board/${row.id}`)}>
                      <Name row={row} />
                      {COLUMNS.map(([step, name]) => <StepCell key={step} state={row.steps[step]} name={name} />)}
                    </button>
                  ) : (
                    <div className={`rounds-grid board-row${row === selected ? " selected" : ""}`}>
                      <button type="button" className="bare" onClick={() => go(`/board/${row.id}`)}><Name row={row} /></button>
                      <RoundChips row={row} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </div>
          {selected && <Focus key={selected.id} row={selected} go={go} reload={board.reload} />}
        </div>
      )}
    </section>
  );
}

function Name({ row }: { row: BoardRow }) {
  return <span className="board-name">{row.company}<small>{row.title}</small></span>;
}

function RoundChips({ row }: { row: BoardRow }) {
  if (row.kind === "posting") return <span className="muted">Rounds are created when you mark it Interested.</span>;
  if (row.rounds.length === 0) return <a href={`#/position/${row.id}/practice`}>Add the first round</a>;
  return (
    <span className="chips">
      {row.rounds.map((round) => (
        <a key={round.id} className={`chip${round.total > 0 && round.practiced === round.total ? " chip-done" : ""}`} href={`#/position/${row.id}/practice/${round.id}`}>
          {round.name}<small>{round.practiced}/{round.total}</small>
        </a>
      ))}
    </span>
  );
}

function Focus({ row, go, reload }: { row: BoardRow; go: (path: string) => void; reload: () => Promise<void> }) {
  const { busy, act } = useAction();
  const triage = (to: "interested" | "dismissed") =>
    act(to, async () => {
      const { positions } = await api("POST", "/api/postings/triage", { ids: [row.id], triage: to });
      await reload();
      go(positions[0] ? `/board/${positions[0]}` : "/board");
    });
  const open = (tab: string) => go(`/position/${row.id}/${tab}`);
  const prepared = row.rounds.reduce((sum, round) => sum + round.practiced, 0);
  const total = row.rounds.reduce((sum, round) => sum + round.total, 0);
  return (
    <aside className="focus" aria-live="polite" aria-label="Selected opening">
      <p className="eyebrow">{row.company} · {row.role}</p>
      <h2><span className="lit">{row.stage} / 7</span> {PHASES[row.stage]}</h2>
      {row.kind === "position" ? (
        <Select
          label="Application status" value={row.status} options={[...STATUSES]}
          onChange={(status) => act("status", async () => { await api("PATCH", `/api/positions/${row.id}`, { status }); await reload(); })}
        />
      ) : (
        <p className="muted">Application status: Discovered</p>
      )}
      {row.stage === 3 && (
        <>
          <p>
            {row.knownCompany
              ? `Marking it Interested adds the position and starts from ${row.company}'s saved rounds when the role matches.`
              : `${row.company} is new here. Marking it Interested creates the company and a draft interview process you can edit.`}
          </p>
          <div className="row">
            <Button tone="primary" disabled={!!busy} onClick={() => triage("interested")}>{busy === "interested" ? "Adding…" : "Mark Interested"}</Button>
            <Button disabled={!!busy} onClick={() => go(`/openings/${row.id}`)}>Read the posting</Button>
            <Button tone="quiet" disabled={!!busy} onClick={() => triage("dismissed")}>Dismiss</Button>
          </div>
        </>
      )}
      {row.stage === 4 && (
        <>
          <p>Compare a saved résumé with what this posting asks for. Each point cites a passage.</p>
          <Button tone="primary" onClick={() => open("match")}>Score the match</Button>
        </>
      )}
      {row.stage === 5 && row.score && (
        <>
          <p className="score"><b>{row.score.points}</b> of {row.score.outOf} points · {row.score.version}</p>
          <p>Save a version for this role. Your general résumé stays as it is.</p>
          <Button tone="primary" onClick={() => open("tailor")}>Tailor the résumé</Button>
        </>
      )}
      {row.stage === 6 && (
        <>
          <p>{row.tailored} is ready. Apply on the employer's site, then record the date and the exact PDF you sent.</p>
          <Button tone="primary" onClick={() => open("submit")}>Record submission</Button>
        </>
      )}
      {row.stage === 7 && (
        <>
          {row.submitted && <p>Sent {row.submitted.document} on {day(row.submitted.on)}. The copy is frozen.</p>}
          <p>{total === 0 ? "Add questions to a round to start practicing." : `${prepared} of ${total} questions practiced.`}</p>
          <RoundChips row={row} />
          <Button tone="primary" onClick={() => open("practice")}>Practice by round</Button>
        </>
      )}
      {row.kind === "position" && (
        <nav className="other-steps" aria-label="Open another step">
          {([["posting", "Posting"], ["match", "Match"], ["tailor", "Tailor"], ["submit", "Submit"], ["practice", "Practice"]] as const).map(([tab, name]) => (
            <a key={tab} href={`#/position/${row.id}/${tab}`}>{name}</a>
          ))}
        </nav>
      )}
    </aside>
  );
}
