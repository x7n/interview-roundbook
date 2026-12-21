import { employerGroups, ResumeEmployer } from "./ResumeEmployer.tsx";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { blankLine, groupEnd, insertAfter, isEmpty, moveGroup, parseLines, removeLines, replaceLine, textOf, type Line } from "../../shared/lines.ts";
import { readJob, writeJob } from "../../shared/resumeJobs.ts";
import { readBasic, writeBasic } from "../../shared/resumeBasic.ts";
import { readSectionText, writeSectionText } from "../../shared/resumeSection.ts";
import { readSkill, writeSkill } from "../../shared/resumeSkills.ts";
import { ResumeBasicFields } from "./ResumeBasicFields.tsx";
import { ResumeJobFields } from "./ResumeJobFields.tsx";
import { ResumeEducationFields } from "./ResumeEducationFields.tsx";
import { Button, ConfirmButton } from "./ui.tsx";

type Field = "main" | "aside";
interface Place { line: number; field: Field; end?: boolean }

export function ResumeLines({ value, onChange, readOnly = false }: { value: string; onChange: (next: string) => void; readOnly?: boolean }) {
  const [lines, setLines] = useState(() => parseLines(value));
  // Keep draft fields stable while typing a partial address or phone number.
  // Apply successive edits against the header as it was before the first keystroke.
  const [basic,setBasic]=useState(()=>readBasic(parseLines(value)));
  const initialHeader=useRef(parseLines(value));
  const [openJob, setOpenJob] = useState<number | null>(() => parseLines(value).findIndex((line) => line.kind === "entry"));
  const emitted = useRef(value);
  // Text that changed elsewhere (the text box, an upload, Discard) replaces the lines; text this editor wrote does not.
  if (value !== emitted.current) {
    emitted.current = value;
    const incoming = parseLines(value);
    setLines(incoming);
    setBasic(readBasic(incoming));
    initialHeader.current=incoming;
    setOpenJob(incoming.findIndex((line) => line.kind === "entry"));
  }
  const root = useRef<HTMLDivElement>(null);
  const focusNewJob = useRef(false);
  const focus = useRef<Place | null>(null);
  // The new line exists only after the page has drawn it.
  useEffect(() => {
    if (focusNewJob.current) {
      focusNewJob.current = false;
      root.current?.querySelector('.resume-job-summary[aria-expanded="true"]')?.parentElement?.querySelector<HTMLInputElement>(".resume-job-fields input")?.focus();
    }
    const target = focus.current;
    focus.current = null;
    if (!target) return;
    const box = root.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-line="${target.line}"][data-field="${target.field}"]`);
    box?.focus();
    if (box && target.end) box.setSelectionRange(box.value.length, box.value.length);
  });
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
    setOpenJob(end + 1);
    focusNewJob.current = true;
    commit(insertAfter(lines, end, [blankLine("entry"), blankLine("bullet")]));
  };
  const addSection = () => {
    const last = lines.findLastIndex((line) => line.kind !== "blank");
    commit(insertAfter(lines, last, [blankLine("section")]), { line: last + 1, field: "main" });
  };
  const removeGroup = (from: number) => commit(removeLines(lines, from, groupEnd(lines, from) - from + 1), before(from));
  const nothingUnder = (index: number) => lines.slice(index, groupEnd(lines, index) + 1).every((line) => line.kind === "blank" || isEmpty(line));
  const move = (index: number, direction: -1 | 1) => { setOpenJob(null); commit(moveGroup(lines, index, direction)); };
  const place = (index: number, target: number) => {
    const end = groupEnd(lines, target);
    const count = lines[index]?.kind === "entry" ? groupEnd(lines, index) - index + 1 : 1;
    const remaining = removeLines(lines, index, count);
    const after = end - (index <= end ? count : 0);
    setOpenJob(null);
    commit(insertAfter(remaining, after, lines.slice(index, index + count)));
  };
  const destinations = lines.flatMap((item, index) => item.kind === "section" || item.kind === "entry"
    ? [{ index, label: `${item.kind === "section" ? "Section" : "Entry"}: ${item.text || "Untitled"}` }]
    : []);
  const moveButtons = (index: number, label: string) => <div className="row">
    <Button small disabled={moveGroup(lines, index, -1) === lines} aria-label={`Move ${label} up`} onClick={() => move(index, -1)}>Move up</Button>
    <Button small disabled={moveGroup(lines, index, 1) === lines} aria-label={`Move ${label} down`} onClick={() => move(index, 1)}>Move down</Button>
  </div>;

  const keys = (index: number, line: Line) => (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    const field = (event.target as HTMLElement).dataset.field as Field;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      add(index, "bullet");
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
  const groups=employerGroups(lines);
  const renderJob=(index:number)=>{
    const line=lines[index]!;
      const fields = readJob(lines, index);
      const count = lines.slice(index + 1, groupEnd(lines,index) + 1).filter((item) => item.kind === "bullet").length;
      return <div className="resume-job" key={index}>
        <button type="button" className="resume-job-summary" aria-expanded={openJob === index} onClick={() => setOpenJob(openJob === index ? null : index)}>
          <span>{line.text || "New job"}</span><span>{line.aside} · {count} {count === 1 ? "bullet" : "bullets"}</span>
        </button>
        {openJob === index && <fieldset className="resume-job-locked" disabled={readOnly}><ResumeJobFields job={fields} onChange={(next) => commit(writeJob(lines, index, next))} /></fieldset>}
        {!readOnly && moveButtons(index, line.text || "this job")}
        {!readOnly && <ConfirmButton ask={`Remove ${line.text || "this job"} and its bullets?`} onConfirm={() => removeGroup(index)}>Remove job</ConfirmButton>}

      </div>;
  };
  let section = "";
  let job = "";
  let jobEnd = -1;
  let unplacedCount=0;
  const rows = lines.map((line, index) => {
    if (index <= jobEnd || line.kind === "name" || line.kind === "contact") return null;
    if (line.kind === "section") {
      section = line.text || "this section";
      job = "";
      const end = groupEnd(lines, index);
      const hasEntries = lines.slice(index + 1, end + 1).some((item) => item.kind === "entry");
      if (!hasEntries && !/experience|employment|work history|education|skills/i.test(section)) {
        jobEnd = end;
        return <section className="resume-section" key={index}>
          <fieldset className="resume-job-locked" disabled={readOnly}>
            {lineBox(line, index, section, job, edit, keys(index, line))}
            <label>{section.toLowerCase() === "summary" ? "Summary" : "Section text"}<textarea rows={5} value={readSectionText(lines, index)} onChange={(event) => commit(writeSectionText(lines, index, event.target.value))} /></label>
          </fieldset>
          {!readOnly && moveButtons(index, line.text || "this section")}
          {!readOnly && <ConfirmButton ask={`Remove ${line.text || "this section"} and everything under it?`} onConfirm={() => removeGroup(index)}>Remove section</ConfirmButton>}
        </section>;
      }
    }
    if ((line.kind === "text" || line.kind === "bullet") && /education/i.test(section)) {
      unplacedCount++;
      return <UnplacedLine key={index} label="Unplaced education text" readOnly={readOnly} destinations={destinations} onPlace={(target) => place(index, target)}>
        <fieldset className="resume-job-locked" disabled={readOnly}>{lineBox(line, index, section, job, edit, keys(index, line))}</fieldset>
        {!readOnly && line.kind === "text" && <Button small onClick={() => commit(lines.map((item, at) => at === index ? { ...item, kind: "entry", raw: undefined } : item))}>Place as education</Button>}
        {!readOnly && (endsAt.get(index) ?? []).some((header) => lines[header]?.kind === "section") && <Button small onClick={() => addJob(lines.findLastIndex((item, at) => at < index && item.kind === "section"))}>+ Add education</Button>}
      </UnplacedLine>;
    }
    if ((line.kind === "text" || line.kind === "bullet") && /skills/i.test(section)) {
      const skill = readSkill(line);
      return <div className="resume-skill" key={index}>
        <fieldset className="resume-job-locked resume-job-fields" disabled={readOnly}>
          <label>Group<input data-line={index} data-field="main" value={skill.group} onChange={(event) => commit(lines.map((item, at) => at === index ? writeSkill(item, { ...skill, group: event.target.value }) : item))} /></label>
          <label>Skills<input value={skill.skills} onChange={(event) => commit(lines.map((item, at) => at === index ? writeSkill(item, { ...skill, skills: event.target.value }) : item))} /></label>
        </fieldset>
        {!readOnly && <ConfirmButton ask={`Remove ${skill.group || "this skill group"}?`} onConfirm={() => commit(removeLines(lines, index))}>Remove skill group</ConfirmButton>}
        {!readOnly && (endsAt.get(index) ?? []).some((header) => lines[header]?.kind === "section") && <Button small onClick={() => add(index, "text")}>+ Add skill group</Button>}
      </div>;
    }
    if (line.kind === "entry" && /education/i.test(section)) {
      jobEnd = groupEnd(lines, index);
      const fields = readJob(lines, index);
      return <div className="resume-job" key={index}>
        <fieldset className="resume-job-locked" disabled={readOnly}><ResumeEducationFields entry={fields} onChange={(next) => commit(writeJob(lines, index, next))} /></fieldset>
        {!readOnly && moveButtons(index, line.text || "this education")}
        {!readOnly && <ConfirmButton ask={`Remove ${line.text || "this education"} and its details?`} onConfirm={() => removeGroup(index)}>Remove education</ConfirmButton>}
        {!readOnly && (endsAt.get(jobEnd) ?? []).filter((header) => lines[header]?.kind === "section").map((header) => <Button key={header} small tone="quiet" onClick={() => addJob(header)}>+ Add education</Button>)}
      </div>;
    }
    if (line.kind === "entry" && /experience|employment|work history/i.test(section)) {
      jobEnd = groupEnd(lines, index);
      const ids=groups.get(index)!;
      const start=lines.findLastIndex((l,i)=>i<index&&l.kind==="section");
      const stop=groupEnd(lines,start);
      const entries=[...groups.keys()].filter(i=>i>start&&i<=stop);
      return <div key={index} className="stack">
        {ids[0]===index&&<ResumeEmployer lines={lines} ids={ids} entries={entries} readOnly={readOnly} render={renderJob} apply={(next,open)=>{
          if(open!==undefined){setOpenJob(open);focusNewJob.current=true}
          commit(next);
        }}/>}
        {!readOnly&&jobEnd===stop&&<Button small tone="quiet" onClick={()=>addJob(start)} aria-label={`Add job to ${section}`}>+ Add job</Button>}
      </div>;
    }
    if (line.kind === "section") { section = line.text || "this section"; job = ""; }
    if (line.kind === "entry") job = line.text || "this job";
    const unplaced = line.kind === "text" || line.kind === "bullet" || line.kind === "entry";
    if(unplaced)unplacedCount++;
    if (unplaced) return <UnplacedLine key={index} label="Unplaced text" readOnly={readOnly} destinations={destinations.filter((destination) => (line.kind !== "entry" || lines[destination.index]?.kind === "section") && (destination.index < index || destination.index > (line.kind === "entry" ? groupEnd(lines, index) : index)))} onPlace={(target) => place(index, target)}>
      <fieldset className="resume-job-locked" disabled={readOnly}>{lineBox(line, index, section, job, edit, keys(index, line))}</fieldset>
      {!readOnly && /experience|employment|work history/i.test(section) && (endsAt.get(index) ?? []).filter((header) => lines[header]?.kind === "section").map((header) => <Button key={header} small onClick={() => addJob(header)} aria-label={`Add job to ${lines[header]!.text || "this section"}`}>+ Add job</Button>)}
    </UnplacedLine>;
    const closing = (endsAt.get(index) ?? []).map((header) => {
      const head = lines[header]!;
      if (head.kind === "section" && /skills/i.test(head.text)) return <Button key={`s${header}`} small onClick={() => add(index, "text")}>+ Add skill group</Button>;
      if (head.kind === "entry") return <Button key={`b${header}`} small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this job"}`}>+ Add bullet</Button>;
      const hasJob = lines.slice(header + 1, index + 1).some((other) => other.kind === "entry");
      return (
        <div className="line-add" key={`s${header}`}>
          {!hasJob && <Button small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this section"}`}>+ Add bullet</Button>}
          <Button small tone="quiet" onClick={() => addJob(header)} aria-label={/education/i.test(head.text) ? "Add education" : `Add job to ${head.text || "this section"}`}>{/education/i.test(head.text) ? "+ Add education" : "+ Add job"}</Button>
        </div>
      );
    });
    return (
      <div key={index} className={line.kind === "blank" ? undefined : `line-row line-${line.kind}`}>
        <fieldset className="resume-job-locked" disabled={readOnly}>{lineBox(line, index, section, job, edit, keys(index, line))}</fieldset>
        {!readOnly && line.kind === "section" && moveButtons(index, line.text || "this section")}
        {!readOnly && (line.kind === "section" || line.kind === "entry") && (
          <ConfirmButton ask={line.kind === "entry" ? `Remove ${line.text || "this entry"} and its lines?` : `Remove ${line.text || "this section"} and everything under it?`} onConfirm={() => removeGroup(index)}>Remove {line.kind === "entry" ? "entry" : "section"}</ConfirmButton>
        )}
        {!readOnly && closing}
      </div>
    );
  });
  const sections=["Basic information",...lines.filter(l=>l.kind==="section").map(l=>l.text||"Untitled")];
  const [active,setActive]=useState(0);
  const current=Math.min(active,sections.length-1);
  const jump=(n:number)=>{
    const el=root.current?.querySelectorAll<HTMLElement>(".resume-basic,.line-section")[n];
    if(!el)return;
    setActive(n);
    el.scrollIntoView({block:"start"});
  };
  return (
    <div className="lines" ref={root} onFocusCapture={event=>{
      if(event.target.closest(".resume-jump"))return;
      // Native tab scrolling only accounts for the viewport, not sticky controls.
      if (event.target.matches(":focus-visible")) {
        const bounds = event.target.getBoundingClientRect();
        const top = root.current?.querySelector(".resume-jump")?.getBoundingClientRect().bottom ?? 0;
        const bottom = root.current?.closest(".editor-text")?.querySelector(".save-bar")?.getBoundingClientRect().top ?? innerHeight;
        if (bounds.bottom > bottom || bounds.top < top) event.target.scrollIntoView({ block: "center", inline: "nearest" });
      }
      const anchors=Array.from(root.current?.querySelectorAll(".resume-basic,.line-section")??[]);
      setActive(Math.max(0,anchors.findLastIndex(el=>el===event.target||!!(el.compareDocumentPosition(event.target)&Node.DOCUMENT_POSITION_FOLLOWING))));
    }}>
      <nav className="resume-jump row" aria-label="Résumé sections">
        <Button small aria-label="Previous section" disabled={!current} onClick={()=>jump(current-1)}>←</Button>
        <select aria-label="Jump to section" value={current} onChange={e=>jump(Number(e.target.value))}>{sections.map((s,n)=><option key={n} value={n}>{n+1} · {s}</option>)}</select>
        <Button small aria-label="Next section" disabled={current===sections.length-1} onClick={()=>jump(current+1)}>→</Button>
        {unplacedCount>0&&<Button small tone="quiet" onClick={()=>root.current?.querySelector(".resume-unplaced")?.scrollIntoView({block:"center"})}>{unplacedCount} unplaced</Button>}
      </nav>
      <fieldset className="resume-job-locked" disabled={readOnly}><ResumeBasicFields basic={basic} onChange={next=>{
        setBasic(next);
        const end=(rows:Line[])=>rows.findIndex(l=>l.kind!=="name"&&l.kind!=="contact"&&l.kind!=="blank");
        const initial=initialHeader.current;
        const header=initial.slice(0,end(initial)<0?initial.length:end(initial));
        commit([...writeBasic(header,next),...lines.slice(end(lines)<0?lines.length:end(lines))]);
      }} /></fieldset>
      {rows}
      {!readOnly && <div><Button small onClick={addSection}>+ Add section</Button></div>}
    </div>
  );
}

function UnplacedLine({ label, readOnly, destinations, onPlace, children }: { label: string; readOnly: boolean; destinations: { index: number; label: string }[]; onPlace: (target: number) => void; children: ReactNode }) {
  const [target, setTarget] = useState("");
  return <div className="resume-unplaced">
    <p>{label}</p>
    {children}
    {!readOnly && destinations.length > 0 && <div className="row">
      <label>Place in <select value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value="">Choose a section or entry</option>
        {destinations.map((destination) => <option key={destination.index} value={destination.index}>{destination.label}</option>)}
      </select></label>
      <Button small disabled={target === ""} onClick={() => { onPlace(Number(target)); setTarget(""); }}>Place text</Button>
    </div>}
  </div>;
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
    case "section": return <input {...common} data-field="main" aria-label="Section heading" className="line-section" placeholder="Certifications" value={line.text} onChange={(event) => edit(index, { text: event.target.value })} />;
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
