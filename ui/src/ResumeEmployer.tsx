import { useState, type ReactNode } from "react";
import { blankLine, groupEnd, insertAfter, type Line } from "../../shared/lines.ts";
import { readJob, writeJob } from "../../shared/resumeJobs.ts";
import { Button, Dialog } from "./ui.tsx";

export function employerGroups(lines: Line[], renaming: number[] | null) {
  const groups = new Map<string, number[]>();
  const pinned = new Set(renaming);
  const byEntry = new Map<number, number[]>();
  let work = false;
  lines.forEach((line, i) => {
    if (line.kind === "section") {
      groups.clear();
      work = line.text==="Experience";
    }
    if (!work || line.kind !== "entry") return;
    // While typing, a blank name or a partial match to another company
    // must never split the group or rename unrelated assignments.
    if (renaming && pinned.has(i)) {
      byEntry.set(i,renaming);
      return;
    }
    const company = readJob(lines, i).company.trim().toLowerCase();
    const ids = groups.get(company) ?? [];
    ids.push(i);
    if (company) groups.set(company, ids);
    byEntry.set(i, ids);
  });
  return byEntry;
}

interface Props {
  lines: Line[];
  ids: number[];
  entries: number[];
  readOnly: boolean;
  onRename: (ids:number[]|null)=>void;
  render: (i: number) => ReactNode;
  apply: (lines: Line[], open?: number) => void;
}

export function ResumeEmployer({ lines, ids, entries, readOnly, render, apply, onRename }: Props) {
  const [edit, setEdit] = useState<{ company: string; selected: number[] } | null>(null);
  const [split, setSplit] = useState<number | null>(null);
  const first = ids[0]!;
  const { company } = readJob(lines, first);
  function assign(selected: number[], name: string) {
    let next = lines;
    for (const i of selected) next = writeJob(next, i, { ...readJob(next, i), company: name });
    apply(next);
  }
  function add(i: number, cut?: number) {
    const end = groupEnd(lines, i);
    const at = cut ?? end + 1;
    const next = insertAfter(lines, at - 1, [blankLine("entry"), ...(cut === undefined ? [blankLine("bullet")] : [])]);
    apply(writeJob(next, at, { ...readJob(next, at), company }), at);
    setSplit(null);
  }
  return (
    <article className="resume-employer">
      <header className="row between">
        <div className="employer-heading">
          <small>
            Employer · {ids.length} {ids.length === 1 ? "assignment" : "assignments"}
          </small>
          <h3 aria-label={company || "New employer"}>
            {readOnly ? company || "Employer needed" : <input aria-label="Company" placeholder="Company name"
              value={company} onFocus={()=>onRename(ids)} onBlur={()=>onRename(null)}
              onChange={event=>assign(ids,event.target.value)} />}
          </h3>
        </div>
        {!readOnly && (
          <Button small onClick={() => setEdit({ company, selected: ids })}>
            Correct grouping
          </Button>
        )}
      </header>
      {ids.map((i,n) => (
        <div className="assignment" role="group" aria-label={`Assignment ${n+1} of ${ids.length}`} key={i}>
          {render(i)}
          {!readOnly && lines.slice(i + 1, groupEnd(lines, i) + 1).some((l) => l.text) && (
            <Button small tone="quiet" onClick={() => setSplit(i)}>
              Split assignment
            </Button>
          )}
        </div>
      ))}
      {!readOnly && company && (
        <Button small tone="quiet" onClick={() => add(ids.at(-1)!)}>
          + Add role or team
        </Button>
      )}
      {edit && (
        <Dialog title="Correct grouping" onClose={() => setEdit(null)}>
          <div className="stack">
            <label>
              Employer
              <input autoFocus value={edit.company} onChange={(e) => setEdit({ ...edit, company: e.target.value })} />
            </label>
            <p>Apply this employer to the selected assignments. Each keeps its team, dates and achievements.</p>
            {entries.map((i) => {
              const j = readJob(lines, i);
              return (
                <label key={i} className="row">
                  <input
                    type="checkbox"
                    checked={edit.selected.includes(i)}
                    onChange={(e) => setEdit({ ...edit, selected: e.target.checked ? [...edit.selected, i] : edit.selected.filter((x) => x !== i) })}
                  />
                  {[j.company, j.role, j.team, j.start, j.end].filter(Boolean).join(" · ") || "New job"}
                </label>
              );
            })}
            <Button
              tone="primary"
              disabled={!edit.company.trim() || !edit.selected.length}
              onClick={() => {
                assign(edit.selected, edit.company.trim());
                setEdit(null);
              }}
            >
              Apply to selected
            </Button>
          </div>
        </Dialog>
      )}
      {split !== null && (
        <Dialog title="Split assignment" onClose={() => setSplit(null)}>
          <p>Choose the first line to move into a new role at {company || "this employer"}.</p>
          <div className="stack">
            {lines.slice(split + 1, groupEnd(lines, split) + 1).map(
              (l, n) =>
                l.text && (
                  <Button key={n} onClick={() => add(split, split + 1 + n)}>
                    {l.text}
                  </Button>
                ),
            )}
          </div>
        </Dialog>
      )}
    </article>
  );
}
