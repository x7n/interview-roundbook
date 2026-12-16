import type { ReactNode } from "react";
import type { BoardRow, CompanySummary, Resume } from "../../shared/types.ts";
import { useApi } from "./api.ts";
import { PHASES } from "./Board.tsx";
import { Failed } from "./ui.tsx";

const NEXT_SHOWN = 5;
const COMPANIES_SHOWN = 3;
const FINISHED = new Set(["Offer", "Rejected", "Withdrawn"]);

/** Where to pick up: the next step on each opening, and target companies with no job yet. */
export function Today({ title = "Today", setup, hideHeader = false }: { title?: string; setup?: ReactNode; hideHeader?: boolean }) {
  const board = useApi<BoardRow[]>("/api/board");
  const companies = useApi<CompanySummary[]>("/api/companies");
  const resumes = useApi<Resume[]>("/api/resumes");
  const error = board.error || companies.error || resumes.error;
  if (error) return <Failed message={error} />;
  if (!board.data || !companies.data || !resumes.data) return null;
  const rows = board.data.filter((row) => !FINISHED.has(row.status));
  const waiting = companies.data.filter((c) => c.jobs === 0).sort((a, b) => b.added - a.added);
  const empty = board.data.length === 0 && companies.data.length === 0 && resumes.data.length === 0;
  return (
    <section className="page">
      {!hideHeader && <header className="page-head">
        <div>
          <h1>{title}</h1>
          <p>{empty ? "Start with a target company, an opening or your résumé. None needs the others first." : "Pick up where you left off."}</p>
        </div>
      </header>}
      {setup}
      {empty && (
        <div className="start-actions">
          <a className="btn btn-primary" href="#/companies">Add a company</a>
          <a className="btn" href="#/openings">Find openings</a>
          <a className="btn" href="#/resume">Upload a résumé</a>
        </div>
      )}
      {rows.length > 0 && (
        <div className="stack">
          <h2>Next for your applications</h2>
          <ul className="company-list">
            {rows.slice(0, NEXT_SHOWN).map((row) => (
              <li key={row.id}>
                <a className="company-link" href={`#/${row.kind === "position" ? "position" : "openings"}/${row.id}`}>
                  <span>{row.company}<small>{row.title}</small></span>
                  <span>{row.ask === "offer" ? "Rounds passed: record the outcome" : row.ask === "ended" ? "A round ended: choose how it ended" : PHASES[row.stage]}</span>
                </a>
              </li>
            ))}
          </ul>
          {rows.length > NEXT_SHOWN && <p><a href="#/applications">All {rows.length} applications</a></p>}
        </div>
      )}
      {waiting.length > 0 && (
        <div className="stack">
          <h2>Companies with no job yet</h2>
          <ul className="company-list">
            {waiting.slice(0, COMPANIES_SHOWN).map((c) => (
              <li key={c.id}>
                <a className="company-link" href={`#/companies/${c.id}`}>
                  <span>{c.name}<small>{c.roles.length ? c.roles.join(", ") : "No roles yet"}</small></span>
                  <span>{c.practiced} practiced</span>
                </a>
              </li>
            ))}
          </ul>
          {waiting.length > COMPANIES_SHOWN && <p><a href="#/companies">All {companies.data.length} companies</a></p>}
        </div>
      )}
      {!empty && (
        <div className="start-actions">
          <a className="btn" href="#/companies">Add a company</a>
          <a className="btn" href="#/openings">Find openings</a>
        </div>
      )}
    </section>
  );
}
