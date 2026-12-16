import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { blankLine, groupEnd, insertAfter, isEmpty, parseLines, removeLines, replaceLine, textOf, unnamed, type Line } from "../../shared/lines.ts";
import { Button, ConfirmButton } from "./ui.tsx";

type Field = "main" | "aside";
interface Place { line: number; field: Field; end?: boolean }

/**
 * A résumé shown as one box per line, each edited where it stands. Enter adds a line, and Backspace in an empty one
 * removes it. The lines live here, so a line the person has not filled in yet keeps its place and kind; only the
 * text they have written goes to `onChange`. `onBlocked` is true while a job or section has text but no title.
 */
export function ResumeLines({ value, onChange, onBlocked }: { value: string; onChange: (next: string) => void; onBlocked: (blocked: boolean) => void }) {
  const [lines, setLines] = useState(() => parseLines(value));
  const emitted = useRef(value);
  // Text that changed elsewhere (the text box, an upload, Discard) replaces the lines; text this editor wrote does not.
  if (value !== emitted.current) {
    emitted.current = value;
    setLines(parseLines(value));
  }
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef<Place | null>(null);
  // The new line exists only after the page has drawn it.
  useEffect(() => {
    const target = focus.current;
    focus.current = null;
    if (!target) return;
    const box = root.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-line="${target.line}"][data-field="${target.field}"]`);
    box?.focus();
    if (box && target.end) box.setSelectionRange(box.value.length, box.value.length);
  });
  const missing = unnamed(lines);
  const blocked = missing.length > 0;
  useEffect(() => {
    onBlocked(blocked);
    return () => onBlocked(false);
  }, [blocked]);

  const commit = (next: Line[], to?: Place) => {
    focus.current = to ?? null;
    const text = textOf(next);
    setLines(next);
    emitted.current = text;
    onChange(text);
  };
  const before = (index: number): Place | undefined => {
    const previous = lines.findLastIndex((line, at) => at < index && line.kind !== "blank");
    return previous >= 0 ? { line: previous, field: lines[previous]!.kind === "entry" ? "aside" : "main", end: true } : undefined;
  };
  const edit = (index: number, change: Partial<Pick<Line, "text" | "aside">>) => commit(replaceLine(lines, index, change));
  const add = (after: number, kind: Line["kind"]) => commit(insertAfter(lines, after, [blankLine(kind)]), { line: after + 1, field: "main" });
  const addJob = (section: number) => {
    const end = groupEnd(lines, section);
    commit(insertAfter(lines, end, [blankLine("entry"), blankLine("bullet")]), { line: end + 1, field: "main" });
  };
  const addSection = () => {
    const last = lines.findLastIndex((line) => line.kind !== "blank");
    commit(insertAfter(lines, last, [blankLine("section")]), { line: last + 1, field: "main" });
  };
  const removeGroup = (from: number) => commit(removeLines(lines, from, groupEnd(lines, from) - from + 1), before(from));
  const nothingUnder = (index: number) => lines.slice(index, groupEnd(lines, index) + 1).every((line) => line.kind === "blank" || isEmpty(line));

  const keys = (index: number, line: Line) => (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const field = (event.target as HTMLElement).dataset.field as Field;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (line.kind === "bullet") add(index, "bullet");
      else if (line.kind === "text" || line.kind === "contact") add(index, line.kind);
      else if (line.kind === "name") add(index, "contact");
      else if (line.kind === "section") add(index, "bullet");
      else if (field === "main") root.current?.querySelector<HTMLInputElement>(`[data-line="${index}"][data-field="aside"]`)?.focus();
      else add(index, "bullet");
    } else if (event.key === "Backspace") {
      if (field !== "main" || line.kind === "name" || !isEmpty(line) || event.currentTarget.value !== "") return;
      event.preventDefault();
      // A job or section goes with whatever is empty under it, and stays while anything under it has text.
      if (line.kind === "entry" || line.kind === "section") { if (nothingUnder(index)) removeGroup(index); }
      else commit(removeLines(lines, index), before(index));
    }
  };

  // Each job and section ends where the next one begins; its "add" button sits there.
  const endsAt = new Map<number, number[]>();
  lines.forEach((line, index) => {
    if (line.kind !== "entry" && line.kind !== "section") return;
    const end = groupEnd(lines, index);
    endsAt.set(end, [index, ...(endsAt.get(end) ?? [])]);
  });
  let section = "";
  let job = "";
  const rows = lines.map((line, index) => {
    if (line.kind === "section") { section = line.text || "this section"; job = ""; }
    if (line.kind === "entry") job = line.text || "this job";
    const closing = (endsAt.get(index) ?? []).map((header) => {
      const head = lines[header]!;
      if (head.kind === "entry") return <Button key={`b${header}`} small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this job"}`}>+ Add bullet</Button>;
      const hasJob = lines.slice(header + 1, index + 1).some((other) => other.kind === "entry");
      return (
        <div className="line-add" key={`s${header}`}>
          {!hasJob && <Button small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this section"}`}>+ Add bullet</Button>}
          <Button small tone="quiet" onClick={() => addJob(header)} aria-label={`Add job to ${head.text || "this section"}`}>+ Add job</Button>
        </div>
      );
    });
    return (
      <div key={index} className={line.kind === "blank" ? undefined : `line-row line-${line.kind}`}>
        {lineBox(line, index, section, job, edit, keys(index, line))}
        {(line.kind === "section" || line.kind === "entry") && (
          <ConfirmButton
            ask={line.kind === "entry" ? `Remove ${line.text || "this job"} and its bullets?` : `Remove ${line.text || "this section"} and everything under it?`}
            onConfirm={() => removeGroup(index)}
          >Remove{line.kind === "entry" ? " job" : " section"}</ConfirmButton>
        )}
        {closing}
      </div>
    );
  });
  return (
    <div className="lines" ref={root}>
      {blocked && (
        <p className="warning" role="alert">
          Give {missing.length === 1 ? "the untitled job or section" : "each untitled job or section"} a title before saving, or remove {missing.length === 1 ? "it" : "them"}. Without one, its lines would read as part of the one before.
        </p>
      )}
      {rows}
      <div><Button small onClick={addSection}>+ Add section</Button></div>
    </div>
  );
}

function lineBox(
  line: Line, index: number, section: string, job: string,
  edit: (index: number, change: Partial<Pick<Line, "text" | "aside">>) => void,
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => void,
) {
  const common = { "data-line": index, onKeyDown };
  switch (line.kind) {
    case "blank": return null;
    case "name": return <input {...common} data-field="main" aria-label="Name" className="line-name" value={line.text} onChange={(event) => edit(index, { text: event.target.value })} />;
    case "section": return <input {...common} data-field="main" aria-label="Section heading" className="line-section" value={line.text} onChange={(event) => edit(index, { text: event.target.value })} />;
    case "entry":
      return (
        <div className="line-entry-fields">
          <input {...common} data-field="main" aria-label="Job title and company" value={line.text} placeholder="Title, Company" onChange={(event) => edit(index, { text: event.target.value })} />
          <input {...common} data-field="aside" aria-label="Job dates" value={line.aside} placeholder="Start–End" onChange={(event) => edit(index, { aside: event.target.value })} />
        </div>
      );
    case "bullet": return <textarea {...common} data-field="main" rows={1} aria-label={`Bullet under ${job || section || "the top"}`} value={line.text} onChange={(event) => edit(index, { text: event.target.value })} />;
    default: return <textarea {...common} data-field="main" rows={1} aria-label={line.kind === "contact" ? "Contact line" : `Text under ${section || "the name"}`} value={line.text} onChange={(event) => edit(index, { text: event.target.value.replace(/\s*\n\s*/g, " ") })} />;
  }
}
