import { useEffect, useState, type ReactNode } from "react";
import { BLANK_RESUME } from "../../shared/resume.ts";
import { ambiguous, cleaned, parseLines, unnamed } from "../../shared/lines.ts";
import { orderImportedSections } from "../../shared/resumeImportOrder.ts";
import type { Resume } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { ResumeWorkbench } from "./ResumeWorkbench.tsx";
import { ResumeLines } from "./ResumeLines.tsx";
import { Original, ImportNotes, useGlyphCheck, type Imported } from "./resumeImport.tsx";
import { Button, day, Dialog, Failed, Field, ResumeSheet, useAction } from "./ui.tsx";

export function Resumes({ versionId, go }: { versionId: string | undefined; go: (path: string) => void }) {
  const resumes = useApi<Resume[]>("/api/resumes");
  const [creating, setCreating] = useState(false);
  const [newDirty,setNewDirty]=useState(false);
  const [preview, setPreview] = useState(false);
  const list = resumes.data;
  if (resumes.error) return <Failed message={resumes.error} />;
  if (!list) return null;
  const general = list.filter((resume) => resume.kind === "general");
  const tailored = list.filter((resume) => resume.kind === "tailored");
  let selected=versionId;
  try {selected ||= localStorage.getItem("resume-last-version")??undefined;}catch{/* Browser storage is optional. */}
  const current = list.find((resume) => resume.versions.some((version) => version.id === selected)) ?? general[0] ?? tailored[0];
  const version = current?.versions.find((v) => v.id === selected) ?? current?.versions.at(-1);
  const created = async (id: string) => { await resumes.reload(); setCreating(false); go(`/resume/${id}`); };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Résumé</h1>
          <p>Keep one source of facts for every role. Tailoring for a position never edits it.</p>
        </div>
        {current && <Button onClick={() => setCreating(true)}>New résumé</Button>}
      </header>
      {!current || !version ? (
        <div className="panel resume-create"><NewResume onCreated={created} /></div>
      ) : (
        <div className="stack">
          <ResumeWorkbench key={version.id} resume={current} version={version} preview={preview} reload={resumes.reload} go={go} renderHeader={(upload, more) => <ResumeHeader resume={current} general={general} tailored={tailored} versionId={version.id} fileId={version.fileId} label={version.label} preview={preview} setPreview={setPreview} reload={resumes.reload} upload={upload} more={more} />} />
        </div>
      )}
      {creating && <Dialog title="New résumé" onClose={() => setCreating(false)} confirmClose={newDirty?"Discard the unsaved résumé?":undefined}><NewResume onDirty={setNewDirty} onCreated={created} /></Dialog>}
    </section>
  );
}

function ResumeHeader({ resume, general, tailored, versionId, fileId, label, preview, setPreview, reload, upload, more }: { resume: Resume; general: Resume[]; tailored: Resume[]; versionId: string; fileId: string | null; label: string; preview: boolean; setPreview: (value: boolean) => void; reload: () => Promise<void>; upload: ReactNode; more: ReactNode }) {
  const [name, setName] = useState<string | null>(null);
  const [target,setTarget]=useState(resume.role??"");
  const { act } = useAction();
  return (
    <div className="row between">
      <details className="resume-version-menu">
        <summary><h2>{label}</h2><small>{resume.role|| (resume.kind==="general"?"Any role":"Tailored")} · {new Date(resume.versions.find(v=>v.id===versionId)!.createdAt).toLocaleString()}</small></summary>
        <nav aria-label="Saved résumés" className="library-list resume-version-list">
          {([["For any role", general], ["For one position", tailored]] as const).map(([groupLabel, group]) => group.length > 0 && <div key={groupLabel}>
            <h3>{groupLabel}</h3>
            {group.map((item) => <div key={item.id}>
              <strong>{item.name}</strong> · {item.role|| (item.kind==="general"?"Any role":"Tailored")}
              <ul>{item.versions.toReversed().map((v) => <li key={v.id}>
                <a href={`#/resume/${v.id}`} aria-current={v.id === versionId ? "true" : undefined} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>
                  <span>v{v.number}{v.submissions > 0 && <b className="sent">Sent</b>}</span>
                  <small>{[day(v.createdAt), v.note].filter(Boolean).join(" · ")}</small>
                </a>
              </li>)}</ul>
            </div>)}
          </div>)}
          {name === null ? <Button tone="quiet" small onClick={() => setName(resume.name)}>Rename</Button> : <form className="row" onSubmit={(event) => { event.preventDefault(); void act("rename", async () => { await api("PATCH", `/api/resumes/${resume.id}`, { name,role:target }); await reload(); setName(null); }); }}>
            <input aria-label="Résumé name" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
            {resume.kind==="general"&&<input aria-label="Target role" value={target} placeholder="Any role" onChange={e=>setTarget(e.target.value)}/>}
            <Button type="submit" small>Save name</Button>
          </form>}
        </nav>
      </details>
      <div className="row">
        {upload}
        <Button small aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Preview"}</Button>
        <a className="btn btn-small" href={`/api/versions/${versionId}/pdf`}>Download PDF</a>
        {fileId && <a className="btn btn-small" href={`/api/files/${fileId}`}>Original file</a>}
        {more}
      </div>
    </div>
  );
}

function NewResume({ onCreated,onDirty }: { onDirty?:(dirty:boolean)=>void; onCreated: (versionId: string) => Promise<void> }) {
  const [name, setName] = useState("General");
  const [role,setRole]=useState("");
  const [preview,setPreview]=useState(false);
  const [body, setBody] = useState(BLANK_RESUME);
  const [mode, setMode] = useState<"structured" | "text">("structured");
  const [imported, setImported] = useState<Imported | null>(null);
  const { busy, act } = useAction();
  const glyphs = useGlyphCheck(body, imported?.kind === "markdown");
  useEffect(() => {
    const dirty=body!==BLANK_RESUME||!!imported||name!=="General"||!!role;
    onDirty?.(dirty);
    if (!dirty) return;
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    const navigate=(event:MouseEvent)=>{
      if(!onDirty && event.target instanceof Element && event.target.closest("a.place") && !window.confirm("Discard the unsaved résumé?"))event.preventDefault();
    };
    document.addEventListener("click",navigate,true);
    window.addEventListener("beforeunload", leaving);
    return () => {window.removeEventListener("beforeunload", leaving);document.removeEventListener("click",navigate,true);};
  }, [body, imported, name,role,onDirty]);
  const importFile = (file: File) =>
    act("import", async () => {
      if((body!==BLANK_RESUME||imported)&&!window.confirm("Replace the current draft with this file?"))return;
      const result = await sendPdf<Imported>("/api/resumes/import", file);
      const ordered = orderImportedSections(result.text);
      setImported({ ...result, notes: [...result.notes, ...(ordered.moved.length ? [`Moved ${ordered.moved.join(", ")} to the standard section order.`] : [])] });
      setBody(ordered.text);
      if (result.kind === "markdown") glyphs.seed(ordered.text, result.missing);
    });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void act("save", async () => {
          const { versionId } = await api("POST", "/api/resumes", { name, role, body: cleaned(body), fileId: imported?.fileId, note: imported ? `Imported from ${imported.name}` : "" });
          await onCreated(versionId);
        });
      }}
    >
      <fieldset className="resume-job-locked stack" disabled={!!busy}>
      <div className="row">
        <label className="btn btn-primary file-button">
          {busy === "import" ? "Reading the file…" : "Import a PDF or Markdown file"}
          <input type="file" accept=".pdf,.md,.markdown,application/pdf,text/markdown" disabled={!!busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} />
        </label>
        <Button onClick={() => { if((body!==BLANK_RESUME||imported)&&!window.confirm("Discard this draft?"))return;setBody(BLANK_RESUME); setImported(null); }}>Start from a blank outline</Button>
      </div>
      {imported&&<div className="row between"><h2>Review imported sections</h2><small>Save as version 1 to confirm</small></div>}
      <ImportNotes imported={imported} glyphs={glyphs} body={body} />
      <div className="row between"><Original key={imported?.fileId} source={imported?.original}/><Button small onClick={()=>setPreview(!preview)}>{preview?"Hide preview":"Preview"}</Button></div>
      {preview&&<ResumeSheet body={cleaned(body)}/>}
      <div className="grid-2"><Field label="Target role (optional)">{id=><input id={id} value={role} placeholder="Any role" onChange={e=>setRole(e.target.value)}/>}</Field>
      <Field label="Résumé name">{(id) => <input id={id} value={name} required onChange={(event) => setName(event.target.value)} />}</Field></div>
      <details className="resume-more">
        <summary className="btn btn-small">More</summary>
        <div className="resume-more-menu"><Button small onClick={() => setMode(mode === "structured" ? "text" : "structured")}>{mode === "structured" ? "As text" : "Structured"}</Button></div>
      </details>
      {mode === "structured" ? <ResumeLines value={body} onChange={setBody} /> : <Field label="Résumé text" hint="Use # name, ## section, ### title | dates, - bullet and **bold**.">{(id) => <textarea id={id} className="mono" rows={14} value={body} onChange={(event) => setBody(event.target.value)} />}</Field>}
      {(unnamed(parseLines(body)).length > 0 || ambiguous(parseLines(body)).length > 0) && <p className="warning" role="alert">Give every section and job a title, and reword text that starts with a heading or bullet mark before saving.</p>}
      <div><Button tone="primary" type="submit" disabled={!!busy || !body.trim() || glyphs.blocked || unnamed(parseLines(body)).length > 0 || ambiguous(parseLines(body)).length > 0}>Save as version 1</Button></div>
      </fieldset>
    </form>
  );
}
