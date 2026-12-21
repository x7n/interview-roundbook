import {category,materialized,storedSource} from "../../shared/resumeSchema.ts";
import {Evaluate} from "./ResumeEvaluation.tsx";
import {skillCategory} from "../../shared/resumeCategories.ts";
import { fieldLines, editFields, fieldText } from "../../shared/resumeFields.ts";
import { repairAssignments } from "../../shared/resumeAssignments.ts";
import { employerGroups, ResumeEmployer } from "./ResumeEmployer.tsx";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { blankLine, formatLines, groupEnd, insertAfter, isEmpty, moveGroup, removeLines, replaceLine, textOf, type Line } from "../../shared/lines.ts";
import { readJob, writeJob } from "../../shared/resumeJobs.ts";
import { readBasic, writeBasic } from "../../shared/resumeBasic.ts";
import { readSectionText, writeSectionText } from "../../shared/resumeSection.ts";
import {editorRows} from "../../shared/resumePresentation.ts";
import { ResumeBasicFields } from "./ResumeBasicFields.tsx";
import { ResumeJobFields } from "./ResumeJobFields.tsx";
import { ResumeEducationFields } from "./ResumeEducationFields.tsx";
import { Button, ConfirmButton, Dialog } from "./ui.tsx";

type Field = "main" | "aside";
interface Place { line: number; field: Field; end?: boolean }

export function ResumeLines({ value, onChange, readOnly = false }: { value: string; onChange: (next: string) => void; readOnly?: boolean }) {
  const [lines, setLines] = useState(() => editorRows(fieldLines(storedSource(value)),true));
  // Keep draft fields stable while typing a partial address or phone number.
  // Apply successive edits against the header as it was before the first keystroke.
  const [basic,setBasic]=useState(()=>readBasic(lines));
  const initialHeader=useRef(lines);
  const [renaming,setRenaming]=useState<number[]|null>(null);
  const emitted = useRef(value);
  // Text that changed elsewhere (the text box, an upload, Discard) replaces the lines; text this editor wrote does not.
  if (value !== emitted.current) {
    emitted.current = value;
    const incoming = editorRows(fieldLines(storedSource(value)),true);
    setLines(incoming);
    setBasic(readBasic(incoming));
    initialHeader.current=incoming;
    setRenaming(null);
  }
  const root = useRef<HTMLDivElement>(null);
  const focusNewJob = useRef<number|null>(null);
  const focus = useRef<Place | null>(null);
  // The new line exists only after the page has drawn it.
  useEffect(() => {
    if (focusNewJob.current!==null) {
      const at=focusNewJob.current;
      focusNewJob.current=null;
      root.current?.querySelector<HTMLInputElement>(`[data-assignment="${at}"] input`)?.focus();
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
    next=editFields(lines,next);
    const text = textOf(materialized(next));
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
    focusNewJob.current = end+1;
    commit(insertAfter(lines, end, [blankLine("entry"), blankLine("bullet")]));
  };
  const [naming,setNaming]=useState<{index:number;name:string}|null>(null);
  const addSection = (name:string) => {
    const last = lines.findLastIndex((line) => line.kind !== "blank");
    commit(insertAfter(lines, last, [{...blankLine("section"),text:name}]));
    setNaming(null);
  };
  const removeGroup = (from: number) => commit(removeLines(lines, from, groupEnd(lines, from) - from + 1), before(from));
  const nothingUnder = (index: number) => lines.slice(index, groupEnd(lines, index) + 1).every((line) => line.kind === "blank" || isEmpty(line));
  const move = (index: number, direction: -1 | 1) => { commit(moveGroup(lines, index, direction)); };
  const place = (index: number, target: number) => {
    const end = groupEnd(lines, target);
    const count = lines[index]?.kind === "entry" ? groupEnd(lines, index) - index + 1 : 1;
    const remaining = removeLines(lines, index, count);
    const after = end - (index <= end ? count : 0);
    commit(insertAfter(remaining, after, lines.slice(index, index + count)));
  };
  const destinations = lines.flatMap((item, index) => item.kind === "section" || item.kind === "entry"
    ? [{ index, label: `${item.kind === "section" ? "Section" : "Entry"}: ${item.text || "Untitled"}` }]
    : []);
  const moveButtons = (index: number, label: string) => <div className="row">
    <Button small disabled={(lines[index]?.kind==="section" && fixed(lines.slice(0,index).findLast(row=>row.kind==="section")?.text??"")) || moveGroup(lines, index, -1) === lines} aria-label={`Move ${label} up`} onClick={() => move(index, -1)}>Move up</Button>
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
  const groups=employerGroups(lines,renaming);
  const repair=readOnly?null:repairAssignments(value);
  const renderJob=(index:number)=>{
    const line=lines[index]!;
    const fields = readJob(lines, index);
    return <div className="resume-job" key={index} data-assignment={index}>
        <fieldset className="resume-job-locked" disabled={readOnly}>
          <ResumeJobFields job={fields} onChange={(next) => commit(writeJob(lines, index, next))} />
        </fieldset>
        <Evaluate entry={[...groups.keys()].indexOf(index)} text={formatLines(lines.slice(index,groupEnd(lines,index)+1))}/>
        {!readOnly && moveButtons(index, line.text || "this job")}
        {!readOnly && <ConfirmButton ask={`Remove ${line.text || "this job"} and its bullets?`} onConfirm={() => removeGroup(index)}>Remove job</ConfirmButton>}

      </div>;
  };
  const fixed = (title:string)=>!!category(title)||/^basic information$/i.test(title.trim());
  const sectionHead=(index:number)=>{
    const name=lines[index]!.text;
    return <div className="resume-heading">
      <h2 className="line-section">{name||"Untitled"}</h2>
      {!readOnly && <div className="row">
        {!fixed(name)&&moveButtons(index,name)}
        {!fixed(name)&&<>
          <Button small aria-label={"Rename "+name} onClick={()=>setNaming({index,name})}>Rename</Button>
          <ConfirmButton ask={`Remove ${name} and everything under it?`} onConfirm={()=>removeGroup(index)}>Remove section</ConfirmButton>
        </>}
      </div>}
    </div>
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
      const title=section;
      if(skillCategory.test(section)){
        jobEnd=end;
        const items=lines.slice(index+1,end+1).flatMap((item,n)=>item.kind==="blank"?[]:[index+n+1]);
        return <section key={index} className="resume-flat">
          {sectionHead(index)}
          <ul>{items.map((at,n)=><li key={at} className="resume-skill">
            <div>
              <textarea rows={1} aria-label={"Skill "+(n+1)} data-line={at} data-field="main" readOnly={readOnly}
                value={lines[at]!.text} onChange={event=>{
                  const values=event.target.value.split(/\r?\n/).map(v=>v.replace(/^\s*[-•*]\s+/,""));
                  const next=lines.slice();
                  next.splice(at,1,...values.map(text=>({...blankLine("bullet"),text})));
                  commit(next,values.length>1?{line:at+values.length-1,field:"main",end:true}:undefined);
                }}
                onKeyDown={event=>{
                  if(readOnly||event.nativeEvent.isComposing||event.key!=="Enter")return;
                  event.preventDefault();
                  add(at,"bullet");
                }}/>
              {!readOnly&&<Button small tone="quiet" aria-label={"Remove skill "+(n+1)} onClick={()=>commit(removeLines(lines,at))}>Remove</Button>}
            </div>
          </li>)}</ul>
          {!readOnly&&<Button small onClick={()=>add(end,"bullet")}>+ Add skill</Button>}
        </section>;
      }
      const hasEntries = lines.slice(index + 1, end + 1).some((item) => item.kind === "entry");
      if (!hasEntries && !/^(Experience|Education)$/.test(section) && !skillCategory.test(section)) {
        jobEnd = end;
        return <section className="resume-section" key={index}>
          {sectionHead(index)}
          <fieldset className="resume-job-locked" disabled={readOnly}>
            <textarea aria-label={fixed(title) ? title : "Section text"} data-section={index} rows={5} value={readSectionText(lines, index)} onChange={(event) => commit(writeSectionText(lines, index, event.target.value))} />
          </fieldset>
          {!readOnly && !fixed(section) && <Button small onClick={()=>{
            const area=root.current?.querySelector<HTMLTextAreaElement>(`[data-section="${index}"]`);
            const value=readSectionText(lines,index);
            commit(writeSectionText(lines,index,value+(value?"\n":"")+"• "));
            area?.focus();
            requestAnimationFrame(()=>area?.setSelectionRange(area.value.length,area.value.length));
          }}>+ Add item</Button>}
        </section>;
      }
    }
    if ((line.kind === "text" || line.kind === "bullet") && /^Education$/.test(section)) {
      return !readOnly && (endsAt.get(index)??[]).some(h=>lines[h]?.kind==="section")
        ? <Button key={index} small onClick={()=>addJob(lines.findLastIndex((l,i)=>i<index && l.kind==="section"))}>+ Add education</Button> : null;
    }
    if (line.kind === "entry" && /^Education$/.test(section)) {
      jobEnd = groupEnd(lines, index);
      const fields = readJob(lines, index);
      return <div className="resume-job" key={index} data-assignment={index}>
        <fieldset className="resume-job-locked" disabled={readOnly}><ResumeEducationFields entry={fields} onChange={(next) => commit(writeJob(lines, index, next))} /></fieldset>
        {!readOnly && moveButtons(index, line.text || "this education")}
        {!readOnly && <ConfirmButton ask={`Remove ${line.text || "this education"} and its details?`} onConfirm={() => removeGroup(index)}>Remove education</ConfirmButton>}
        {!readOnly && (endsAt.get(jobEnd) ?? []).filter((header) => lines[header]?.kind === "section").map((header) => <Button key={header} small tone="quiet" onClick={() => addJob(header)}>+ Add education</Button>)}
      </div>;
    }
    if (line.kind === "entry" && section==="Experience") {
      jobEnd = groupEnd(lines, index);
      const ids=groups.get(index)!;
      const start=lines.findLastIndex((l,i)=>i<index&&l.kind==="section");
      const stop=groupEnd(lines,start);
      const entries=[...groups.keys()].filter(i=>i>start&&i<=stop);
      return <div key={index} className="stack">
        {ids[0]===index&&<ResumeEmployer lines={lines} ids={ids} entries={entries} readOnly={readOnly} render={renderJob} onRename={setRenaming} apply={(next,open)=>{
          if(open!==undefined)focusNewJob.current=open;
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
      {!readOnly && section==="Experience" && (endsAt.get(index) ?? []).filter((header) => lines[header]?.kind === "section").map((header) => <Button key={header} small onClick={() => addJob(header)} aria-label={`Add job to ${lines[header]!.text || "this section"}`}>+ Add job</Button>)}
    </UnplacedLine>;
    const closing = (endsAt.get(index) ?? []).map((header) => {
      const head = lines[header]!;

      if (head.kind === "entry") return <Button key={`b${header}`} small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this job"}`}>+ Add bullet</Button>;
      const hasJob = lines.slice(header + 1, index + 1).some((other) => other.kind === "entry");
      return (
        <div className="line-add" key={`s${header}`}>
          {!hasJob && !/^Education$/.test(head.text) && <Button small tone="quiet" onClick={() => add(index, "bullet")} aria-label={`Add bullet to ${head.text || "this section"}`}>+ Add bullet</Button>}
          <Button small tone="quiet" onClick={() => addJob(header)} aria-label={/^Education$/.test(head.text) ? "Add education" : `Add job to ${head.text || "this section"}`}>{/^Education$/.test(head.text) ? "+ Add education" : "+ Add job"}</Button>
        </div>
      );
    });
    return (
      <div key={index} className={line.kind === "blank" ? undefined : "line-row"}>
        {line.kind==="section" && sectionHead(index)}
        {!readOnly && closing}
      </div>
    );
  });
  const names=lines.filter(l=>l.kind==="section").map(l=>l.text||"Untitled");
  const sections=["Basic Information",...names];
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
      {repair && repair.changes.length>0 && <details className="panel">
        <summary>Review suggested assignment corrections</summary>
        <p>Group matching headings with the following job and separate dates from location. Check each team before applying. Saving creates a new version.</p>
        <ul>{repair.changes.map((line,i)=><li key={i}>{fieldText(line)}</li>)}</ul>
        <Button onClick={()=>onChange(repair.text)}>Apply to draft</Button>
      </details>}
      <fieldset className="resume-job-locked" disabled={readOnly}><ResumeBasicFields basic={basic} onChange={next=>{
        const clean={...next}; for(const key of Object.keys(clean) as (keyof typeof clean)[])clean[key]=fieldText(next[key]); setBasic(clean);
        const end=(rows:Line[])=>rows.findIndex(l=>l.kind!=="name"&&l.kind!=="contact"&&l.kind!=="blank");
        const initial=initialHeader.current;
        const header=initial.slice(0,end(initial)<0?initial.length:end(initial));
        commit([...writeBasic(header,next),...lines.slice(end(lines)<0?lines.length:end(lines))]);
      }} /></fieldset>
      {rows}
      {!readOnly && <div><Button small onClick={()=>setNaming({index:-1,name:""})}>+ Add section</Button></div>}
      {naming && <Dialog title={naming.index<0?"Add section":"Rename section"} onClose={()=>setNaming(null)}>
        <div className="stack">
          <label>Section name<input autoFocus placeholder="Certifications" maxLength={100} value={naming.name} onChange={e=>setNaming({...naming,name:e.target.value})}/></label>
          {(fixed(naming.name.trim())||lines.some(l=>l.kind==="section" && l.text.toLowerCase()===naming.name.trim().toLowerCase())) && <p>That section already exists.</p>}
          <Button tone="primary" disabled={!naming.name.trim() || /^#/.test(naming.name.trim()) || (fixed(naming.name.trim())||lines.some(l=>l.kind==="section" && l.text.toLowerCase()===naming.name.trim().toLowerCase()))} onClick={()=>{
            if(naming.index<0)addSection(naming.name.trim());
            else {edit(naming.index,{text:naming.name.trim()});setNaming(null)}
          }}>{naming.index<0?"Create section":"Save name"}</Button>
        </div>
      </Dialog>}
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
    case "section": return null;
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
