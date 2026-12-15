import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { STAGES, type QuestionDetail, type Stage } from "../../shared/types.ts";
import { api, useApi, useAutosave } from "./api.ts";
import { Button, day, Failed, Saved } from "./ui.tsx";

// The drawing editor is large, so it loads only when a question shows one.
const Diagram = lazy(() => import("./Diagram.tsx"));
const DRAWN_STAGES: Stage[] = ["system-design", "data-modeling"];

/** The newest text this session typed or saved for each note, and the saves still queued. They outlive any one editor, so reopening a note
 * after switching screens shows the last edit, a late refresh of older text cannot replace it, and saves for one note go out in order. */
const newest = new Map<string, string>();
/** A restored backup replaces every note, so remembered edits must not outlive it. */
export const forgetNotes = () => newest.clear();
const queued = new Map<string, Promise<unknown>>();
function enqueue(path: string, work: () => Promise<unknown>): Promise<unknown> {
  const next = (queued.get(path) ?? Promise.resolve()).catch(() => {}).then(work);
  queued.set(path, next);
  return next;
}

export function AutosavedText({ label, hint, path, initial, placeholder, rows, onSaved }: {
  label: string; hint?: string; path: string; initial: string; placeholder: string; rows: number; onSaved?: () => void;
}) {
  const [value, setValue] = useState(newest.get(path) ?? initial);
  const { state, change, flush } = useAutosave((body: string) => enqueue(path, () => api("PUT", path, { body })).then(onSaved));
  // A note opened while its save or reload was still on its way mounts with the older text; take the newer one unless a draft is unsaved.
  const draft = useRef(state);
  draft.current = state;
  useEffect(() => {
    if (!newest.has(path) && (draft.current === "idle" || draft.current === "saved")) setValue(initial);
  }, [initial]);
  return (
    <div className="field">
      <div className="row between">
        <label htmlFor={path}>{label}</label>
        <Saved state={state} />
      </div>
      {hint && <p className="hint">{hint}</p>}
      <textarea id={path} rows={rows} value={value} placeholder={placeholder} onBlur={() => void flush()} onChange={(event) => { newest.set(path, event.target.value); setValue(event.target.value); change(event.target.value); }} />
    </div>
  );
}

/** One question with its answer and diagram. Both belong to the question, so every round that uses it shows the same work. */
export function QuestionWork({ id, actions, children, onChanged, culture }: {
  id: string; actions?: ReactNode; children?: ReactNode; onChanged?: () => void;
  /** The company's culture text, shown above the answer when the question is a behavioral one. */
  culture?: { company: string; text: string };
}) {
  const question = useApi<QuestionDetail>(`/api/questions/${id}`);
  const [drawing, setDrawing] = useState(false);
  const q = question.data;
  if (question.error) return <Failed message={question.error} />;
  if (!q) return null;
  const draws = drawing || q.hasDiagram || q.stages.some((stage) => DRAWN_STAGES.includes(stage));
  const practiced = q.practiced.slice(0, 5);
  return (
    <article className="work">
      <header>
        <p className="eyebrow">{q.stages.map((stage) => STAGES[stage]).join(" · ")}{q.topics.length > 0 && ` · ${q.topics.join(", ")}`}</p>
        <div className="row between top-aligned">
          <h2>{q.prompt}</h2>
          {actions}
        </div>
        <p className="muted small">
          {q.origin === "private" ? "Your own question. It stays on this computer." : (
            <>Public catalog · {q.source?.url ? <a href={q.source.url} target="_blank" rel="noreferrer">{q.source.name}</a> : q.source?.name} · {q.license}{q.retired && " · Retired from the catalog"}</>
          )}
        </p>
      </header>
      {culture && culture.text && q.stages.includes("behavioral") && (
        <aside className="culture-note" aria-label={`${culture.company} culture`}>
          <b>{culture.company} culture and core values</b>
          <p>{culture.text}</p>
        </aside>
      )}
      <AutosavedText
        label="Your answer" path={`/api/questions/${id}/answer`} initial={q.answer} rows={draws ? 8 : 11} onSaved={onChanged}
        hint={q.usedIn.length > 1 ? `Shared by the ${q.usedIn.length} rounds that use this question.` : undefined}
        placeholder="Situation, what you did, the result. Or the outline you would say out loud."
      />
      {draws ? (
        <Suspense fallback={<div className="diagram"><h3>Architecture diagram</h3><div className="canvas" /></div>}>
          <Diagram questionId={id} onSaved={() => onChanged?.()} />
        </Suspense>
      ) : (
        <Button small onClick={() => setDrawing(true)}>Add a diagram</Button>
      )}
      {children}
      {practiced.length > 0 && (
        <details>
          <summary>Practice history</summary>
          <ul className="plain">{practiced.map((entry, index) => <li key={index}>{day(entry.at)} · {entry.company}, {entry.round}</li>)}</ul>
        </details>
      )}
    </article>
  );
}
