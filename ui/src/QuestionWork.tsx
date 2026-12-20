import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { QUESTION_TYPES, STAGES, type QuestionDetail, type Stage } from "../../shared/types.ts";
import { api, useApi, useAutosave } from "./api.ts";
import { DesignSteps, SavedDesign } from "./DesignSteps.tsx";
import { Button, day, Failed, Saved } from "./ui.tsx";

// The drawing editor is large, so it loads only when a question shows one.
const Diagram = lazy(() => import("./Diagram.tsx"));
const DRAWN_STAGES: Stage[] = ["system-design", "data-modeling"];

/** The newest text typed for each note whose save or page refresh may still be on its way. It outlives any one editor, so reopening a note
 * shows the last edit and a late refresh of older text cannot replace it. An entry goes once the page data holds the same text. */
const newest = new Map<string, string>();
/** Drops remembered text under a path: after a restore, or after the note's link is removed, so a re-added link starts empty. */
export const forgetNotes = (prefix = "") => { for (const path of [...newest.keys()]) if (path.startsWith(prefix)) newest.delete(path); };
const queued = new Map<string, Promise<unknown>>();
/** Each editor queues its own saves, so an old editor's older edit can reach the server after a newer one from the reopened editor.
 * Every write therefore sends the newest text at the moment it goes out, whichever editor queued it. */
function enqueue(path: string): Promise<unknown> {
  const next: Promise<unknown> = (queued.get(path) ?? Promise.resolve()).catch(() => {}).then(() => {
    const body = newest.get(path);
    return body === undefined ? undefined : api("PUT", path, { body });
  }).finally(() => { if (queued.get(path) === next) queued.delete(path); });
  queued.set(path, next);
  return next;
}

/** One saved text, shown as typed and saved shortly after. */
export function useNote(path: string, initial: string, onSaved?: () => void) {
  const [value, setValue] = useState(newest.get(path) ?? initial);
  const { state, change, flush } = useAutosave((_body: string) => enqueue(path).then(onSaved));
  // A note opened while its save or reload was still on its way mounts with the older text; take the newer one unless a draft is unsaved.
  const draft = useRef(state);
  draft.current = state;
  useEffect(() => {
    if (newest.get(path) === initial && !queued.has(path)) newest.delete(path);
    if (!newest.has(path) && (draft.current === "idle" || draft.current === "saved")) setValue(initial);
  }, [initial]);
  return { value, state, flush, set: (next: string) => { newest.set(path, next); setValue(next); change(next); } };
}

export function AutosavedText({ evaluateId, label, hint, path, initial, placeholder, rows, onSaved }: {
  evaluateId?: string; label: string; hint?: string; path: string; initial: string; placeholder: string; rows: number; onSaved?: () => void;
}) {
  const { value, state, flush, set } = useNote(path, initial, onSaved);
  return (
    <div className="field">
      <div className="row between">
        <label htmlFor={path}>{label}</label>
        <Saved state={state} />
      </div>
      {hint && <p className="hint">{hint}</p>}
      <textarea id={path} rows={rows} value={value} placeholder={placeholder} onBlur={() => void flush()} onChange={(event) => set(event.target.value)} />
      {evaluateId && <Evaluate key={evaluateId} id={evaluateId} answer={value} />}
    </div>
  );
}

/** One question with its answer and diagram. Both belong to the question, so every round that uses it shows the same work. */
export function QuestionWork({ id, actions, children, onChanged, culture, focusTitle }: {
  id: string; actions?: ReactNode; children?: ReactNode; onChanged?: () => void; focusTitle?: boolean;
  /** The company's culture text, shown above the answer when the question is a behavioral one. */
  culture?: { company: string; text: string };
}) {
  const question = useApi<QuestionDetail>(`/api/questions/${id}`);
  const [drawing, setDrawing] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const q = question.data;
  useEffect(() => { if (focusTitle && q) title.current?.focus({ preventScroll: true }); }, [focusTitle, q?.id]);
  if (question.error) return <Failed message={question.error} />;
  if (!q) return null;
  const designs = q.type === "system-design" || (q.type === "unclassified" && q.stages.includes("system-design"));
  const answers = !designs || (q.type === "unclassified" && q.stages.includes("behavioral"));
  const draws = !designs && (drawing || q.drawings.architecture || q.stages.some((stage) => DRAWN_STAGES.includes(stage)));
  // Keep design work readable when this question no longer uses the design editor.
  const left = !designs && (q.drawings.flow || Object.values(q.design).some(Boolean));
  const practiced = q.practiced.slice(0, 5);
  return (
    <article className="work">
      <header>
        <p className="eyebrow">Type: {QUESTION_TYPES[q.type]} · Interview {q.stages.length === 1 ? "stage" : "stages"}: {q.stages.map((stage) => STAGES[stage]).join(", ")}{q.topics.length > 0 && ` · ${q.topics.join(", ")}`}</p>
        <div className="row between top-aligned">
          <h2 ref={title} tabIndex={focusTitle ? -1 : undefined}>{q.prompt}</h2>
          {actions}
        </div>
        <p className="muted small">
          {q.origin === "private" ? "Your own question. Saved locally. Evaluating shares it with Codex." : (
            <>Public catalog · {q.source?.url ? <a href={q.source.url} target="_blank" rel="noreferrer">{q.source.name}</a> : q.source?.name} · {q.license}{q.retired && " · Retired from the catalog"}</>
          )}
        </p>
      </header>
      {q.type === "unclassified" && <p className="muted">{q.origin === "catalog" ? "This catalog question has no clear type yet." : "Choose a type when you know it; its stage and saved work will stay the same."}</p>}
      {culture && culture.text && (q.type === "behavioral" || (q.type === "unclassified" && q.stages.includes("behavioral"))) && (
        <aside className="culture-note" aria-label={`${culture.company} culture`}>
          <b>{culture.company} culture and core values</b>
          <p>{culture.text}</p>
        </aside>
      )}
      {answers && (
        <AutosavedText
          evaluateId={q.type === "behavioral" || (q.type === "unclassified" && q.stages.includes("behavioral")) ? id : undefined}
          label={q.type === "coding" ? "Solution notes" : q.type === "ai-coding" ? "Review notes" : "Your answer"} path={`/api/questions/${id}/answer`} initial={q.answer} rows={draws ? 8 : 11} onSaved={onChanged}
          hint={q.usedIn.length > 1 ? `Shared by the ${q.usedIn.length} rounds that use this question.` : undefined}
          placeholder="Situation, what you did, the result. Or the outline you would say out loud."
        />
      )}
      {designs ? (
        <DesignSteps question={q} earlier={!answers} onChanged={onChanged} />
      ) : draws ? (
        <Suspense fallback={<div className="diagram"><h3>Architecture diagram</h3><div className="canvas" /></div>}>
          <Diagram path={`/api/questions/${id}/diagram`} title="Architecture diagram" file="diagram" onSaved={() => onChanged?.()} />
        </Suspense>
      ) : (
        <Button small onClick={() => setDrawing(true)}>Add a diagram</Button>
      )}
      {left && <SavedDesign question={q} onChanged={onChanged} />}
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

type Feedback = { name: string; missing: boolean; general: boolean; evidence: string; gaps: string; suggestions: string };

function Evaluate({ id, answer }: { id: string; answer: string }) {
  const [feedback, setFeedback] = useState<Feedback[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState("");
  return <div className="stack">
    <div className="row"><Button disabled={busy || !answer.trim()} onClick={async () => {
      setSubmitted(answer); setBusy(true); setError(""); setFeedback([]);
      try { setFeedback(await api("POST", `/api/questions/${encodeURIComponent(id)}/evaluate`, { answer })); }
      catch (e) { setError((e as Error).message); }
      finally { setBusy(false); }
    }}>{busy ? "Evaluating…" : "Evaluate"}</Button>
      <p className="hint">{!answer.trim() && "Write an answer first. "}Sends the question, current draft and linked company runbooks to Codex. Practice progress stays unchanged.</p>
    </div>
    {error && <p role="alert">{error} <a href="#/workspace">Agent settings</a></p>}
    {feedback.length > 0 && submitted !== answer && <p role="status">Feedback covers an earlier draft.</p>}
    {feedback.map((f,i) => <section className="culture-note stack" key={i}>
      <h3>{f.name}</h3>
      {f.missing && <b>Company runbook missing. Using general criteria only.</b>}
      {(f.general || f.missing) && <p>General behavioral runbook · STAR, ownership, impact and reflection</p>}
      <p><b>Evidence</b> {f.evidence}</p><p><b>Gaps</b> {f.gaps}</p><p><b>Suggestions</b> {f.suggestions}</p>
    </section>)}
  </div>;
}
