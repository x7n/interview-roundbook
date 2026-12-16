import { useEffect, useRef, type KeyboardEvent } from "react";
import { blankLine, formatLines, groupEnd, insertAfter, parseLines, removeLines, replaceLine, type Line } from "../../shared/lines.ts";
import { Button, ConfirmButton } from "./ui.tsx";

type Field = "main" | "aside";

/** A résumé shown as one box per line, each edited where it stands. Enter adds a bullet; Backspace on an empty line removes it. */
export function ResumeLines({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const lines = parseLines(value);
  const root = useRef<HTMLDivElement>(null);
  const focus = useRef<{ line: number; field: Field; end?: boolean } | null>(null);
  // The new line exists only after the draft has changed and the page has drawn it.
  useEffect(() => {
    const target = focus.current;
    focus.current = null;
    if (!target) return;
    const box = root.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-line="${target.line}"][data-field="${target.field}"]`);
    box?.focus();
    if (box && target.end) box.setSelectionRange(box.value.length, box.value.length);
  });

  const commit = (next: Line[], to?: { line: number; field: Field; end?: boolean }) => {
    focus.current = to ?? null;
    onChange(formatLines(next));
  };
  const edit = (index: number, change: Partial<Pick<Line, "text" | "aside">>) => commit(replaceLine(lines, index, change));
  const addBullet = (after: number) => commit(insertAfter(lines, after, [blankLine("bullet")]), { line: after + 1, field: "main" });
  const addJob = (section: number) => {
    const end = groupEnd(lines, section);
    commit(insertAfter(lines, end, [blankLine("entry"), blankLine("bullet")]), { line: end + 1, field: "main" });
  };
  const addSection = () => {
    const last = lines.findLastIndex((line) => line.kind !== "blank");
    commit(insertAfter(lines, last, [blankLine("section")]), { line: last + 1, field: "main" });
  };
  const remove = (from: number, to: number) => commit(removeLines(lines, from, to - from + 1));
  const backspaceOnEmpty = (index: number) => {
    const previous = lines.findLastIndex((line, at) => at < index && line.kind !== "blank");
    commit(removeLines(lines, index), previous >= 0 ? { line: previous, field: lines[previous]!.kind === "entry" ? "aside" : "main", end: true } : undefined);
  };
  const keys = (index: number, line: Line) => (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (line.kind === "bullet") addBullet(index);
      else if (line.kind === "entry") {
        if ((event.target as HTMLElement).dataset.field === "main") root.current?.querySelector<HTMLInputElement>(`[data-line="${index}"][data-field="aside"]`)?.focus();
        else addBullet(index);
      }
    } else if (event.key === "Backspace" && line.kind === "bullet" && line.text === "") {
      event.preventDefault();
      backspaceOnEmpty(index);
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
      if (head.kind === "entry") return <Button key={`b${header}`} small tone="quiet" onClick={() => addBullet(index)} aria-label={`Add bullet to ${head.text || "this job"}`}>+ Add bullet</Button>;
      const hasJob = lines.slice(header + 1, index + 1).some((other) => other.kind === "entry");
      return (
        <div className="line-add" key={`s${header}`}>
          {!hasJob && <Button small tone="quiet" onClick={() => addBullet(index)} aria-label={`Add bullet to ${head.text || "this section"}`}>+ Add bullet</Button>}
          <Button small tone="quiet" onClick={() => addJob(header)} aria-label={`Add job to ${head.text || "this section"}`}>+ Add job</Button>
        </div>
      );
    });
    const box = lineBox(line, index, section, job, edit, keys(index, line));
    return (
      <div key={index} className={line.kind === "blank" ? undefined : `line-row line-${line.kind}`}>
        {box}
        {(line.kind === "section" || line.kind === "entry") && (
          <ConfirmButton
            ask={line.kind === "entry" ? `Remove ${line.text || "this job"} and its bullets?` : `Remove ${line.text || "this section"} and everything under it?`}
            onConfirm={() => remove(index, groupEnd(lines, index))}
          >Remove{line.kind === "entry" ? " job" : " section"}</ConfirmButton>
        )}
        {closing}
      </div>
    );
  });
  return (
    <div className="lines" ref={root}>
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
