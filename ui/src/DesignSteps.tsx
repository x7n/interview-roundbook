import { lazy, Suspense, useRef, useState } from "react";
import { DESIGN_LISTS, DESIGN_PARTS, type DesignPart, type QuestionDetail, type Requirement } from "../../shared/types.ts";
import { AutosavedText, useNote } from "./QuestionWork.tsx";
import { Button, Saved } from "./ui.tsx";

const Diagram = lazy(() => import("./Diagram.tsx"));

const GUIDE = "https://www.hellointerview.com/learn/system-design/in-a-hurry/delivery";

/** The steps and suggested minutes follow Hello Interview's delivery framework; the prompts are our own. */
const STEPS = [
  { key: "requirements", name: "Requirements", time: "5 min", parts: ["functional", "non-functional", "out-of-scope"] },
  { key: "entities", name: "Core entities", time: "2 min", parts: ["entities"] },
  { key: "api", name: "API", time: "5 min", parts: ["api"] },
  { key: "flow", name: "Data flow", time: "5 min, optional", parts: ["flow"] },
  { key: "high-level", name: "High-level design", time: "10–15 min", parts: ["high-level"] },
  { key: "deep-dives", name: "Deep dives", time: "10 min", parts: ["deep-dives"] },
] as const satisfies { key: string; name: string; time: string; parts: DesignPart[] }[];
type Step = (typeof STEPS)[number];

type Note = ReturnType<typeof useNote>;

const read = (value: string): Requirement[] => (value ? JSON.parse(value) : []);
const written = (list: Requirement[]) => list.filter((r) => r.text.trim());

/** A system design question's six steps on one page. They belong to the question, as its answer and drawing do. */
export function DesignSteps({ question, earlier, onChanged }: {
  question: QuestionDetail; /** Show a saved single-box answer above the steps. */ earlier: boolean; onChanged: (() => void) | undefined;
}) {
  const base = `/api/questions/${question.id}`;
  // DESIGN_PARTS is constant, so the hooks run in the same order every time.
  const notes = Object.fromEntries(DESIGN_PARTS.map((part) => [part, useNote(`${base}/design/${part}`, question.design[part], onChanged)])) as Record<DesignPart, Note>;
  const [hadAnswer] = useState(question.answer !== "");
  const [drawings, setDrawings] = useState(question.drawings);
  const [flowOpen, setFlowOpen] = useState(false);
  const [outAdded, setOutAdded] = useState(false);
  const [outOpen, setOutOpen] = useState(false);
  const sections = useRef<Partial<Record<Step["key"], HTMLElement | null>>>({});

  const functional = read(notes.functional.value);
  const nonFunctional = read(notes["non-functional"].value);
  const outOfScope = read(notes["out-of-scope"].value);
  const showFlow = flowOpen || drawings.flow || !!notes.flow.value.trim();
  const showOut = outOpen || outAdded || outOfScope.length > 0;
  // An optional section stays for the visit once shown: emptying it must not take away the cursor or the drawing's undo.
  if (showFlow && !flowOpen) setFlowOpen(true);
  if (showOut && !outOpen) setOutOpen(true);
  const filled = (step: Step): boolean => {
    if (step.key === "requirements") return [functional, nonFunctional, outOfScope].some((list) => written(list).length > 0);
    if (step.key === "flow" && drawings.flow) return true;
    if (step.key === "high-level" && drawings.architecture) return true;
    return step.parts.some((part) => notes[part].value.trim() !== "");
  };
  const jump = (key: Step["key"]) => {
    const section = sections.current[key];
    section?.scrollIntoView({ block: "start" });
    section?.focus({ preventScroll: true });
  };
  const drew = (which: keyof typeof drawings) => (drawn: boolean) => {
    setDrawings((now) => ({ ...now, [which]: drawn }));
    onChanged?.();
  };
  const diagram = (title: string, address: string, file: string, which: keyof typeof drawings) => (
    <Suspense fallback={<div className="diagram"><h3>{title}</h3><div className="canvas" /></div>}>
      <Diagram path={`${base}/${address}`} title={title} file={file} onSaved={drew(which)} />
    </Suspense>
  );
  const text = (part: DesignPart, label: string, hint: string, rows: number) => {
    const note = notes[part];
    const id = `${base}/design/${part}`;
    return (
      <div className="field">
        <div className="row between">
          <label htmlFor={id}>{label}</label>
          <Saved state={note.state} />
        </div>
        <p className="hint" id={`${id}-hint`}>{hint}</p>
        <textarea id={id} rows={rows} value={note.value} aria-describedby={`${id}-hint`} onBlur={() => void note.flush()} onChange={(event) => note.set(event.target.value)} />
      </div>
    );
  };

  const body: Record<Step["key"], () => React.ReactNode> = {
    requirements: () => (
      <>
        <div className="grid-2 requirements-pair">
          <Requirements label="Functional requirements" one="functional requirement" hint="What a user can do with it. Keep the top few." note={notes.functional} checked />
          <Requirements label="Non-functional requirements" one="non-functional requirement" hint="How well it must do it, with numbers where you can." note={notes["non-functional"]} checked />
        </div>
        {showOut
          ? <Requirements label="Out of scope" one="out-of-scope item" hint="What you agreed to leave out." note={notes["out-of-scope"]} focus={outAdded} />
          : <Button small onClick={() => setOutAdded(true)}>Add out of scope</Button>}
      </>
    ),
    entities: () => text("entities", "Core entities", "The things the system stores and passes around. A short first list is enough.", 3),
    api: () => text("api", "API", "A call for each functional requirement, with what goes in and what comes back.", 5),
    flow: () => (showFlow ? (
      <>
        {text("flow", "Data flow", "The stages data passes through, in order.", 4)}
        {diagram("Data flow diagram", "flow-diagram", "data-flow", "flow")}
      </>
    ) : (
      <div className="row">
        <Button small onClick={() => setFlowOpen(true)}>Add data flow</Button>
        <span className="hint">Worth it when data goes through several stages.</span>
      </div>
    )),
    "high-level": () => (
      <>
        <div className="beside">
          <Reminder title="Draw the path for each call" empty="Your API calls show here.">
            {notes.api.value.split("\n").filter((line) => line.trim()).map((line, i) => <li key={i} className="mono">{line}</li>)}
          </Reminder>
          {diagram("Architecture diagram", "diagram", "diagram", "architecture")}
        </div>
        {text("high-level", "Design notes", "What each part does and which data matters. Let the drawing carry the rest.", 3)}
      </>
    ),
    "deep-dives": () => (
      <>
        <Reminder title="Show how you meet each one" empty="Your non-functional requirements show here.">
          {written(nonFunctional).map((r) => <li key={r.id}>{r.done && <span aria-label="Answered">✓ </span>}{r.text}</li>)}
        </Reminder>
        {text("deep-dives", "Deep dives", "Take the hardest requirements first, then failure cases and bottlenecks.", 6)}
      </>
    ),
  };

  return (
    <div className="design">
      {earlier && hadAnswer && (
        <div className="earlier">
          <AutosavedText
            label="Your earlier answer" path={`${base}/answer`} initial={question.answer} rows={6} onSaved={onChanged} placeholder=""
            hint="Saved before the steps. It is kept whole; copy what you want into them."
          />
        </div>
      )}
      <div className="design-head">
        <nav aria-label="Design steps">
          <ol>
            {STEPS.map((step, i) => (
              <li key={step.key}>
                <button type="button" className={filled(step) ? "step-filled" : undefined} onClick={() => jump(step.key)}>
                  <span aria-hidden="true">{filled(step) ? "✓" : i + 1}</span>{step.name}{filled(step) && <span className="sr">, has content</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <p className="muted small">
          Steps from <a href={GUIDE} target="_blank" rel="noreferrer">Hello Interview's delivery framework</a>. Every step is optional, and the times are suggestions.
        </p>
      </div>
      {STEPS.map((step, i) => (
        <section key={step.key} className="design-step" tabIndex={-1} aria-labelledby={`step-${step.key}`} ref={(element) => { sections.current[step.key] = element; }}>
          <header className="row between">
            <h3 id={`step-${step.key}`}>{i + 1}. {step.name}</h3>
            <span className="muted small">{step.time}</span>
          </header>
          {body[step.key]()}
        </section>
      ))}
    </div>
  );
}

const PART_NAMES: Record<DesignPart, string> = {
  functional: "Functional requirements", "non-functional": "Non-functional requirements", "out-of-scope": "Out of scope",
  entities: "Core entities", api: "API", flow: "Data flow", "high-level": "Design notes", "deep-dives": "Deep dives",
};

/**
 * What was written in the steps of a question that has since moved to another stage, to read and copy from. The
 * architecture drawing is not here: it is the question's diagram, which the stage's own editor shows.
 */
export function SavedDesign({ question, onChanged }: { question: QuestionDetail; onChanged: (() => void) | undefined }) {
  // The editor cannot measure itself inside a closed disclosure, so it loads on opening.
  const [opened, setOpened] = useState(false);
  return (
    <details className="prep" onToggle={(event) => { if (event.currentTarget.open) setOpened(true); }}>
      <summary>Saved design steps</summary>
      <div className="stack">
        {DESIGN_PARTS.filter((part) => question.design[part]).map((part) => (
          <div key={part} className="saved-part">
            <h4>{PART_NAMES[part]}</h4>
            {(DESIGN_LISTS as readonly string[]).includes(part)
              ? <ul>{written(read(question.design[part])).map((r) => <li key={r.id}>{r.done && <span aria-label="Answered">✓ </span>}{r.text}</li>)}</ul>
              : <p>{question.design[part]}</p>}
          </div>
        ))}
        {opened && question.drawings.flow && (
          <Suspense fallback={<div className="diagram"><h3>Data flow diagram</h3><div className="canvas" /></div>}>
            <Diagram path={`/api/questions/${question.id}/flow-diagram`} title="Data flow diagram" file="data-flow" onSaved={() => onChanged?.()} />
          </Suspense>
        )}
      </div>
    </details>
  );
}

function Reminder({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <aside className="culture-note reminder" aria-label={title}>
      <b>{title}</b>
      {children.length > 0 ? <ul>{children}</ul> : <p className="muted">{empty}</p>}
    </aside>
  );
}

/** A list of short lines that can be edited, removed and, when `checked`, ticked off once the design answers it. */
function Requirements({ label, one, hint, note, checked, focus }: {
  label: string; one: string; hint: string; note: Note; checked?: boolean; /** Start with a new line ready to type in. */ focus?: boolean;
}) {
  const stored = read(note.value);
  const [first] = useState(() => (focus && stored.length === 0 ? crypto.randomUUID() : null));
  const [untouched, setUntouched] = useState(true);
  const list = first && untouched && stored.length === 0 ? [{ id: first, text: "", done: false }] : stored;
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const adder = useRef<HTMLButtonElement>(null);
  const wanted = useRef<string | null>(first);
  const save = (next: Requirement[]) => {
    setUntouched(false);
    note.set(next.length ? JSON.stringify(next) : "");
  };
  const change = (id: string, part: Partial<Requirement>) => save(list.map((r) => (r.id === id ? { ...r, ...part } : r)));
  /** Puts a new line after `index` and moves to it. An empty line already there is used instead of adding another. */
  const add = (index: number) => {
    const blank = list.find((r) => !r.text.trim());
    if (blank) return inputs.current.get(blank.id)?.focus();
    const id = crypto.randomUUID();
    wanted.current = id;
    save(list.toSpliced(index + 1, 0, { id, text: "", done: false }));
  };
  const remove = (index: number) => {
    const next = list.toSpliced(index, 1);
    save(next);
    const near = next[Math.min(index, next.length - 1)];
    if (near) inputs.current.get(near.id)?.focus();
    else adder.current?.focus();
  };
  return (
    <div className="requirements" role="group" aria-label={label}>
      <div className="row between">
        <h4>{label}</h4>
        <span className="row">
          {checked && written(list).length > 0 && <span className="muted small">{written(list).filter((r) => r.done).length} of {written(list).length} answered</span>}
          <Saved state={note.state} />
        </span>
      </div>
      <p className="hint">{hint}</p>
      <ul>
        {list.map((r, i) => (
          <li key={r.id} className={r.done ? "done" : undefined}>
            {checked && <input type="checkbox" checked={r.done} disabled={!r.text.trim()} aria-label={`Answered: ${r.text || `${one} ${i + 1}`}`} onChange={(event) => change(r.id, { done: event.target.checked })} />}
            <textarea
              rows={1} maxLength={2000} value={r.text} aria-label={`${label} ${i + 1}`}
              ref={(element) => {
                if (!element) return void inputs.current.delete(r.id);
                inputs.current.set(r.id, element);
                if (wanted.current === r.id) { wanted.current = null; element.focus(); }
              }}
              onBlur={() => void note.flush()}
              onChange={(event) => change(r.id, { text: event.target.value.replace(/[\r\n]+/g, " ") })}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); if (r.text.trim()) add(i); }
                if (event.key === "Backspace" && r.text === "") { event.preventDefault(); remove(i); }
              }}
            />
            <Button tone="quiet" small aria-label={`Remove ${r.text || `${one} ${i + 1}`}`} onClick={() => remove(i)}>Remove</Button>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-small" ref={adder} onClick={() => add(list.length - 1)}>Add {one}</button>
    </div>
  );
}
