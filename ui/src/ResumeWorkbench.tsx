import {ResumeEvaluation} from "./ResumeEvaluation.tsx";
import { ResumeRecovery } from "./ResumeRecovery.tsx";
import { useEffect, useState, type ReactNode } from "react";
import { ambiguous, cleaned, parseLines, unnamed } from "../../shared/lines.ts";
import { orderImportedSections } from "../../shared/resumeImportOrder.ts";
import type { Resume, ResumeVersionSummary, SentTo } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { Assistant, peekDraft, useDraft } from "./ResumeEditor.tsx";
import { ResumeLines } from "./ResumeLines.tsx";
import { pasteDocument, PasteResume, Original, exportMarkdown, ImportNotes, useGlyphCheck, type Imported } from "./resumeImport.tsx";
import { Button, ConfirmButton, day, Dialog, Failed, Field, ResumeSheet, Segmented, useAction, useNotify } from "./ui.tsx";

/** What a draft carries besides its text: the version it started from and the file it was read from. */
interface Origin { parentId: string | null; file: Imported | null }
const origins = new Map<string, Origin>();

export const draftKey = (resumeId: string): string => `resume:${resumeId}`;

/**
 * The page for one version of one résumé. Only the newest version can be edited, and only as a draft of the next
 * one; every other version reads as it was saved and offers "Start from this one".
 */
export function ResumeWorkbench({ resume, version, preview, reload, go, renderHeader }: { resume: Resume; version: ResumeVersionSummary; preview: boolean; reload: () => Promise<void>; go: (path: string) => void; renderHeader: (upload: ReactNode, more: ReactNode) => ReactNode }) {
  const latest = resume.versions.at(-1)!;
  const latestBody = useApi<{ body: string }>(`/api/versions/${latest.id}`);
  const shownBody = useApi<{ body: string; sentTo: SentTo[] }>(`/api/versions/${version.id}`);
  const error = latestBody.error || shownBody.error;
  if (error) return <Failed message={error} />;
  if (!latestBody.data || !shownBody.data) return null;
  return <Loaded resume={resume} version={version} latest={latest} latestText={latestBody.data.body} shownText={shownBody.data.body} sentTo={shownBody.data.sentTo} preview={preview} reload={reload} go={go} renderHeader={renderHeader} />;
}

function Loaded({ resume, version, latest, latestText, shownText, sentTo, preview, reload, go, renderHeader }: {
  resume: Resume; version: ResumeVersionSummary; latest: ResumeVersionSummary; latestText: string; shownText: string; sentTo: SentTo[]; preview: boolean; reload: () => Promise<void>; go: (path: string) => void; renderHeader: (upload: ReactNode, more: ReactNode) => ReactNode;
}) {
  const key = draftKey(resume.id);
  const draft = useDraft(key, latestText);
  const [, redraw] = useState(0);
  const [mode, setMode] = useState<"lines" | "text">("lines");
  const [copy,setCopy]=useState<{name:string;role:string}|null>(null);
  useEffect(()=>{try{localStorage.setItem("resume-last-version",version.id)}catch{/* Browser storage is optional. */}},[version.id]);
  const [note, setNote] = useState("");
  const [assist, setAssist] = useState(false);
  const [waiting, setWaiting] = useState<File | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const origin = origins.get(key) ?? { parentId: null, file: null };
  // A file counts as an unsaved change even when its text matches the latest version, since saving keeps the file.
  const unsaved = draft.dirty || origin.file !== null;
  // What is checked is what would be saved, without the draft markers.
  const saved = cleaned(draft.value);
  const parentFile=resume.versions.find(v=>v.id===(origin.parentId??latest.id))?.fileId;
  useEffect(()=>{
    if(!origin.file)return;
    const guard=(e:BeforeUnloadEvent)=>e.preventDefault();
    window.addEventListener("beforeunload",guard);
    return ()=>window.removeEventListener("beforeunload",guard);
  },[origin.file]);
  const glyphs = useGlyphCheck(saved, origin.file?.kind === "markdown" && unsaved);
  const isLatest = version.id === latest.id;
  // A sent version, and any tailored one, is never edited in place; a draft started from it is.
  const started = origins.has(key);
  const editable = isLatest && (unsaved || started || (resume.kind === "general" && latest.submissions === 0));
  const next = resume.nextNumber ?? latest.number + 1;
  const [deleting, setDeleting] = useState(false);
  // A pending original is saved with the version whatever the text says, so it makes the draft savable by itself.
  const changed = origin.file !== null || saved !== cleaned(latestText);
  const untitled = unnamed(parseLines(draft.value)).length > 0;
  const confusing = ambiguous(parseLines(draft.value)).length > 0;
  // A request outlives the screen that sent it, so what it may change is judged against the shared draft, not this one.
  const shared = () => peekDraft(key) ?? latestText;
  const here = () => window.location.hash === "#/resume" || window.location.hash.startsWith(`#/resume/${version.id}`);

  const forget = () => { origins.delete(key); draft.clear(); redraw((n) => n + 1); };
  const startFrom = () => {
    origins.set(key, { parentId: version.id, file: null });
    draft.set(shownText);
    if (isLatest) redraw((n) => n + 1);
    else go(`/resume/${latest.id}`);
  };
  const importFile = (file: File) =>
    act("import", async () => {
      const [text, from] = [shared(), origins.get(key)];
      const result = await sendPdf<Imported>("/api/resumes/import", file);
      // Edits or another start made meanwhile, here or on another version, keep the draft they made.
      if (shared() !== text || origins.get(key) !== from) {
        notify(`${file.name} was read, but you changed the draft meanwhile, so it was not applied. Upload it again.`, "error");
        return;
      }
      const ordered = orderImportedSections(result.text);
      const imported = { ...result, notes: [...result.notes, ...(ordered.moved.length ? [`Moved ${ordered.moved.join(", ")} to the standard section order.`] : [])] };
      origins.set(key, { parentId: latest.id, file: imported });
      if (result.kind === "markdown") glyphs.seed(cleaned(ordered.text), result.missing);
      draft.set(ordered.text);
      setWaiting(null);
      redraw((n) => n + 1);
      if (!isLatest && here()) go(`/resume/${latest.id}`);
    });
  const chosen = (file: File) => (unsaved ? setWaiting(file) : void importFile(file));
  const save = () =>
    act("save", async () => {
      const [saving, from] = [shared(), origins.get(key)];
      const { versionId } = await api("POST", `/api/resumes/${resume.id}/versions`, {
        body: orderImportedSections(cleaned(saving)).text, parentId: from?.parentId ?? latest.id, fileId: from?.file?.fileId??resume.versions.find(v=>v.id===(from?.parentId??latest.id))?.fileId,
        note: note || (from?.file ? `Imported from ${from.file.name}` : ""),
      });
      // Anything drafted since, here or on another version, is a draft of the version after this one.
      if (shared() === saving && origins.get(key) === from) { origins.delete(key); draft.clear(); setNote(""); }
      await reload();
      if (here()) go(`/resume/${versionId}`);
      notify(`Saved as ${resume.name} v${next}. ${version.label} is unchanged.`);
    });

  const upload = (<>
    <label className="btn btn-small file-button">
      {busy === "import" ? "Reading the file…" : "Upload Markdown or PDF"}
      <input type="file" accept=".pdf,.md,.markdown,application/pdf,text/markdown" disabled={!!busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) chosen(file); }} />
    </label><PasteResume accept={chosen} disabled={!!busy}/></>
  );
  const replacing = waiting && (
    <p className="note" role="alert">
      Replace your unsaved edits with the text of {waiting.name}?{" "}
      <Button small tone="danger" onClick={() => void importFile(waiting)}>Replace</Button>{" "}
      <Button small tone="quiet" onClick={() => setWaiting(null)}>Keep my edits</Button>
    </p>
  );

  const discard = isLatest || origin.parentId === version.id;
  const remove = () => act("delete", async () => {
    const { retained } = await api("DELETE", "/api/versions/" + version.id);
    if (discard) forget();
    try {
      if (localStorage.getItem("resume-last-version") === version.id) localStorage.removeItem("resume-last-version");
    } catch { /* Browser storage is optional. */ }
    const remaining = resume.versions.filter(item => item.id !== version.id).at(-1);
    if (here()) window.location.replace(remaining ? "#/resume/" + remaining.id : "#/resume");
    await reload();
    notify(retained ? "Deleted from saved résumés. A historical copy was retained." : "Résumé version deleted.");
  });
  const deletion = <>
    <Button small tone="danger" disabled={!!busy} onClick={() => setDeleting(true)}>Delete résumé</Button>
    {deleting && <Dialog title="Delete résumé?" onClose={() => setDeleting(false)}>
      <div className="stack">
        <p>Delete <strong>{version.label}</strong> · {resume.role || (resume.kind === "general" ? "Any role" : "Tailored for " + resume.name)}?</p>
        <p>This cannot be undone. Other versions and application history stay intact. Records used by applications, reviews or later versions are retained.</p>
        {(unsaved || note.trim()) && <p className="warning" role="alert">{discard
          ? "Your unsaved changes will also be discarded."
          : "Your unsaved changes to " + latest.label + " will be kept."}</p>}
        <div className="row">
          <Button disabled={!!busy} onClick={() => setDeleting(false)}>Cancel</Button>
          <Button tone="danger" disabled={!!busy} onClick={() => { setDeleting(false); void remove(); }}>Delete version</Button>
        </div>
      </div>
    </Dialog>}
  </>;
  if (!editable) {
    return (
      <div className="stack">
        {renderHeader(upload, <><Button small onClick={()=>exportMarkdown(shownText,version.label)}>Download Markdown</Button>{deletion}</>)}
        <Original fileId={version.fileId}/>
        <ReadOnlyNotice resume={resume} version={version} sentTo={sentTo} />
        {unsaved && !isLatest && <p className="note">You have unsaved edits to {latest.label}. <a href={`#/resume/${latest.id}`}>Go to them</a></p>}
        <div className="row">
          {unsaved
            ? <ConfirmButton ask="Replace your unsaved edits with this version?" onConfirm={startFrom}>Start from this one</ConfirmButton>
            : <Button tone="primary" onClick={startFrom}>Start from this one</Button>}
        </div>
        {replacing}
        <div className={preview ? "editor editor-preview" : undefined}>
          <div className="editor-text"><ResumeEvaluation version={"v"+version.number} body={shownText} target={resume.role} position={resume.positionId}><ResumeLines value={shownText} readOnly onChange={() => {}} /></ResumeEvaluation></div>
          {preview && <ResumeSheet body={shownText} />}
        </div>
      </div>
    );
  }
  const more = <details className="resume-more">
    <summary className="btn btn-small">More</summary>
    <div className="resume-more-menu">
      <Segmented label="Edit as" value={mode} onChange={setMode} options={[["lines", "Structured"], ["text", "As text"]]} />
      <Button small onClick={() => setAssist(true)}>Suggest edits with the local model</Button>
    </div>
  </details>;
  return (
    <div className="stack">
      {renderHeader(upload, <><Button small onClick={()=>exportMarkdown(saved,version.label)}>Download Markdown</Button>{more}{deletion}</>)}
      <div className="row between"><Original key={origin.file?.fileId??version.id} source={origin.file?.original} fileId={parentFile}/>
      {parentFile && !origin.file && <ResumeRecovery key={parentFile} file={parentFile} body={draft.value} apply={draft.set}/>}
      <Button small disabled={!!busy||!saved||untitled||confusing||glyphs.blocked} onClick={()=>setCopy({name:resume.name+" copy",role:resume.role??""})}>Save as new version</Button></div>
      {copy&&<Dialog title="Save as new version" onClose={()=>setCopy(null)}>
        <div className="stack">
          <p>Create an independent résumé from these edits. The saved version stays unchanged.</p>
          <Field label="Version name">{id=><input id={id} value={copy.name} onChange={e=>setCopy({...copy,name:e.target.value})}/>}</Field>
          <Field label="Target role (optional)">{id=><input id={id} placeholder="Any role" value={copy.role} onChange={e=>setCopy({...copy,role:e.target.value})}/>}</Field>
          <Button tone="primary" disabled={!!busy||!copy.name.trim()} onClick={()=>void act("copy",async()=>{
            const snapshot=shared(),from=origins.get(key);
            const {versionId}=await api("POST","/api/resumes",{...copy,body:orderImportedSections(saved).text,fileId:from?.file?.fileId??parentFile,note:"From "+version.label});
            if(shared()===snapshot&&origins.get(key)===from){origins.delete(key);draft.clear()}
            setCopy(null);await reload();if(here())go("/resume/"+versionId);
          })}>Save independent copy</Button>
        </div>
      </Dialog>}
      <div className={preview ? "editor editor-preview" : undefined}>
      <fieldset className="editor-text" disabled={!!busy}>
        {replacing}
        {unsaved && <p className="muted small" role="status">{origin.parentId && origin.parentId !== latest.id ? "A draft that started from an earlier version." : "Unsaved edits."} Saving makes version {next}; {latest.label} stays as it is.</p>}
        <ImportNotes imported={origin.file} glyphs={glyphs} body={saved} />
        {confusing && (
          <p className="warning" role="alert">
            A text line starts with a mark Roundbook reads as a name, heading or bullet. Reword it before saving, or it would be read as one.
          </p>
        )}
        {untitled && (
          <p className="warning" role="alert">
            A job or section has text under it but no title. Give it one before saving, or remove it. Without one, its lines would read as part of the one before.
          </p>
        )}
        <ResumeEvaluation change={draft.set} save={save} blocked={!!busy || !changed || glyphs.blocked || untitled || confusing} version={origin.file?"Imported draft":(unsaved||started?"Draft based on v":"v")+(resume.versions.find(v=>v.id===origin.parentId)?.number??version.number)} body={draft.value} target={resume.role} position={resume.positionId}>
        {mode === "lines"
          ? <ResumeLines value={draft.value} onChange={draft.set} />
          : <Field label="Résumé text" hint="# name, ## section, ### title | dates, - bullet, **bold**">{(id) => <textarea id={id} className="mono" onPaste={pasteDocument(chosen)} spellCheck value={draft.value} onChange={(event) => draft.set(event.target.value)} />}</Field>}
        </ResumeEvaluation>
        <div className="save-bar">
          <Field label="What changed" className="grow">{(id) => <input id={id} value={note} placeholder="Added the billing project" onChange={(event) => setNote(event.target.value)} />}</Field>
          <Button tone="primary" disabled={!!busy || !changed || glyphs.blocked || untitled || confusing} onClick={save}>{busy === "save" ? "Saving…" : `Save as version ${next}`}</Button>
          {(unsaved || started) && <Button tone="quiet" onClick={forget}>Discard edits</Button>}
        </div>
      </fieldset>
      {preview && <ResumeSheet body={saved} />}
      {assist && <Assistant resume={draft.value} positionId={resume.positionId ?? undefined} onAccept={(edit) => draft.set(draft.value.replace(edit.find, () => edit.replace))} onClose={() => setAssist(false)} />}
      </div>
    </div>
  );
}

function ReadOnlyNotice({ resume, version, sentTo }: { resume: Resume; version: ResumeVersionSummary; sentTo: SentTo[] }) {
  const latest = resume.versions.at(-1)!;
  return (
    <div className="note stack">
      <p>
        {version.id !== latest.id ? <><b>An earlier version.</b> {latest.label} is the newest.</> : resume.kind === "tailored" ? <b>Tailored for one position.</b> : <b>Sent, so it cannot change.</b>}
        {" "}This version reads exactly as it was saved.
        {resume.kind === "tailored" && resume.positionId && <> <a href={`#/position/${resume.positionId}`}>Open the position</a></>}
      </p>
      {sentTo.map((sent) => (
        <p key={`${sent.positionId}${sent.submittedOn}`}>Sent to <a href={`#/position/${sent.positionId}`}>{sent.company} · {sent.title}</a> on {day(sent.submittedOn)}.</p>
      ))}
    </div>
  );
}
