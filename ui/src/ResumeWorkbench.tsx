import { useState } from "react";
import { cleaned } from "../../shared/lines.ts";
import type { Resume, ResumeVersionSummary } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { Assistant, useDraft } from "./ResumeEditor.tsx";
import { ResumeLines } from "./ResumeLines.tsx";
import { ImportNotes, useGlyphCheck, type Imported } from "./resumeImport.tsx";
import { Button, ConfirmButton, day, Failed, Field, ResumeSheet, Segmented, useAction, useNotify } from "./ui.tsx";

/** What a draft carries besides its text: the version it started from and the file it was read from. */
interface Origin { parentId: string | null; file: Imported | null }
const origins = new Map<string, Origin>();

export const draftKey = (resumeId: string): string => `resume:${resumeId}`;

/**
 * The page for one version of one résumé. Only the newest version can be edited, and only as a draft of the next
 * one; every other version reads as it was saved and offers "Start from this one".
 */
export function ResumeWorkbench({ resume, version, reload, go }: { resume: Resume; version: ResumeVersionSummary; reload: () => Promise<void>; go: (path: string) => void }) {
  const latest = resume.versions.at(-1)!;
  const latestBody = useApi<{ body: string }>(`/api/versions/${latest.id}`);
  const shownBody = useApi<{ body: string }>(`/api/versions/${version.id}`);
  const error = latestBody.error || shownBody.error;
  if (error) return <Failed message={error} />;
  if (!latestBody.data || !shownBody.data) return null;
  return <Loaded resume={resume} version={version} latest={latest} latestText={latestBody.data.body} shownText={shownBody.data.body} reload={reload} go={go} />;
}

function Loaded({ resume, version, latest, latestText, shownText, reload, go }: {
  resume: Resume; version: ResumeVersionSummary; latest: ResumeVersionSummary; latestText: string; shownText: string; reload: () => Promise<void>; go: (path: string) => void;
}) {
  const key = draftKey(resume.id);
  const draft = useDraft(key, latestText);
  const [, redraw] = useState(0);
  const [mode, setMode] = useState<"lines" | "text">("lines");
  const [note, setNote] = useState("");
  const [assist, setAssist] = useState(false);
  const [waiting, setWaiting] = useState<File | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const origin = origins.get(key) ?? { parentId: null, file: null };
  const glyphs = useGlyphCheck(draft.value, origin.file?.kind === "markdown" && draft.dirty);
  const isLatest = version.id === latest.id;
  // A sent version, and any tailored one, is never edited in place; a draft started from it is.
  const started = origins.has(key);
  const editable = isLatest && (draft.dirty || started || (resume.kind === "general" && latest.submissions === 0));
  const next = latest.number + 1;
  const changed = cleaned(draft.value) !== cleaned(latestText);

  const forget = () => { origins.delete(key); draft.clear(); redraw((n) => n + 1); };
  const startFrom = () => {
    origins.set(key, { parentId: version.id, file: null });
    draft.set(shownText);
    if (isLatest) redraw((n) => n + 1);
    else go(`/resume/${latest.id}`);
  };
  const importFile = (file: File) =>
    act("import", async () => {
      const result = await sendPdf<Imported>("/api/resumes/import", file);
      origins.set(key, { parentId: latest.id, file: result });
      if (result.kind === "markdown") glyphs.seed(result.text, result.missing);
      draft.set(result.text);
      setWaiting(null);
      redraw((n) => n + 1);
    });
  const chosen = (file: File) => (draft.dirty ? setWaiting(file) : void importFile(file));
  const save = () =>
    act("save", async () => {
      const { versionId } = await api("POST", `/api/resumes/${resume.id}/versions`, {
        body: cleaned(draft.value), parentId: origin.parentId ?? latest.id, fileId: origin.file?.fileId,
        note: note || (origin.file ? `Imported from ${origin.file.name}` : ""),
      });
      origins.delete(key);
      draft.clear();
      setNote("");
      await reload();
      go(`/resume/${versionId}`);
      notify(`Saved as ${resume.name} v${next}. ${version.label} is unchanged.`);
    });

  if (!editable) {
    return (
      <div className="stack">
        <ReadOnlyNotice resume={resume} version={version} />
        {draft.dirty && !isLatest && <p className="note">You have unsaved edits to {latest.label}. <a href={`#/resume/${latest.id}`}>Go to them</a></p>}
        <div className="row">
          {draft.dirty
            ? <ConfirmButton ask="Replace your unsaved edits with this version?" onConfirm={startFrom}>Start from this one</ConfirmButton>
            : <Button tone="primary" onClick={startFrom}>Start from this one</Button>}
        </div>
        <ResumeSheet body={shownText} />
      </div>
    );
  }
  return (
    <div className="editor">
      <div className="editor-text">
        <div className="row between">
          <Segmented label="Edit as" value={mode} onChange={setMode} options={[["lines", "Line by line"], ["text", "As text"]]} />
          <div className="row">
            <label className="btn btn-small file-button">
              {busy === "import" ? "Reading the file…" : "Upload Markdown or PDF"}
              <input type="file" accept=".pdf,.md,.markdown,application/pdf,text/markdown" disabled={!!busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) chosen(file); }} />
            </label>
            <Button small onClick={() => setAssist(true)}>Suggest edits with the local model</Button>
          </div>
        </div>
        {waiting && (
          <p className="note" role="alert">
            Replace your unsaved edits with the text of {waiting.name}?{" "}
            <Button small tone="danger" onClick={() => void importFile(waiting)}>Replace</Button>{" "}
            <Button small tone="quiet" onClick={() => setWaiting(null)}>Keep my edits</Button>
          </p>
        )}
        {draft.dirty && <p className="muted small" role="status">{origin.parentId && origin.parentId !== latest.id ? "A draft that started from an earlier version." : "Unsaved edits."} Saving makes version {next}; {latest.label} stays as it is.</p>}
        <ImportNotes imported={origin.file} glyphs={glyphs} body={draft.value} />
        {mode === "lines"
          ? <ResumeLines value={draft.value} onChange={draft.set} />
          : <Field label="Résumé text" hint="# name, ## section, ### title | dates, - bullet, **bold**">{(id) => <textarea id={id} className="mono" spellCheck readOnly={busy === "save"} value={draft.value} onChange={(event) => draft.set(event.target.value)} />}</Field>}
        <div className="save-bar">
          <Field label="What changed" className="grow">{(id) => <input id={id} value={note} placeholder="Added the billing project" onChange={(event) => setNote(event.target.value)} />}</Field>
          <Button tone="primary" disabled={!!busy || !changed || glyphs.blocked} onClick={save}>{busy === "save" ? "Saving…" : `Save as version ${next}`}</Button>
          {(draft.dirty || started) && <Button tone="quiet" onClick={forget}>Discard edits</Button>}
        </div>
      </div>
      <ResumeSheet body={cleaned(draft.value)} />
      {assist && <Assistant resume={draft.value} positionId={resume.positionId ?? undefined} onAccept={(edit) => draft.set(draft.value.replace(edit.find, () => edit.replace))} onClose={() => setAssist(false)} />}
    </div>
  );
}

function ReadOnlyNotice({ resume, version }: { resume: Resume; version: ResumeVersionSummary }) {
  const latest = resume.versions.at(-1)!;
  return (
    <div className="note stack">
      <p>
        {version.id !== latest.id ? <><b>An earlier version.</b> {latest.label} is the newest.</> : resume.kind === "tailored" ? <b>Tailored for one position.</b> : <b>Sent, so it cannot change.</b>}
        {" "}This version reads exactly as it was saved.
        {resume.kind === "tailored" && resume.positionId && <> <a href={`#/position/${resume.positionId}`}>Open the position</a></>}
      </p>
      {version.sentTo.map((sent) => (
        <p key={`${sent.positionId}${sent.submittedOn}`}>Sent to <a href={`#/position/${sent.positionId}`}>{sent.company} · {sent.title}</a> on {day(sent.submittedOn)}.</p>
      ))}
    </div>
  );
}
