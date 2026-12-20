import { useEffect, useState } from "react";
import { BLANK_RESUME } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { ResumeWorkbench } from "./ResumeWorkbench.tsx";
import { ImportNotes, useGlyphCheck, type Imported } from "./resumeImport.tsx";
import { Button, day, Dialog, Failed, Field, useAction } from "./ui.tsx";

export function Resumes({ versionId, go }: { versionId: string | undefined; go: (path: string) => void }) {
  const resumes = useApi<Resume[]>("/api/resumes");
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState(false);
  const list = resumes.data;
  if (resumes.error) return <Failed message={resumes.error} />;
  if (!list) return null;
  const general = list.filter((resume) => resume.kind === "general");
  const tailored = list.filter((resume) => resume.kind === "tailored");
  const current = list.find((resume) => resume.versions.some((version) => version.id === versionId)) ?? general[0] ?? tailored[0];
  const version = current?.versions.find((v) => v.id === versionId) ?? current?.versions.at(-1);
  const created = async (id: string) => { await resumes.reload(); setCreating(false); go(`/resume/${id}`); };

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>General résumé</h1>
          <p>Keep one source of facts for every role. Tailoring for a position never edits it.</p>
        </div>
        {current && <Button onClick={() => setCreating(true)}>New résumé</Button>}
      </header>
      {!current || !version ? (
        <div className="panel narrow"><NewResume onCreated={created} /></div>
      ) : (
        <div className="library">
          <nav aria-label="Saved résumés" className="library-list">
            {[["For any role", general], ["For one position", tailored]].map(([label, group]) => (group as Resume[]).length > 0 && (
              <div key={label as string}>
                <h2>{label as string}</h2>
                {(group as Resume[]).map((resume) => (
                  <details key={resume.id} open={resume === current || undefined}>
                    <summary>{resume.name}</summary>
                    <ul>
                      {resume.versions.toReversed().map((v) => (
                        <li key={v.id}>
                          <a href={`#/resume/${v.id}`} aria-current={v === version ? "true" : undefined}>
                            <span>v{v.number}{v.submissions > 0 && <b className="sent">Sent</b>}</span>
                            <small>{[day(v.createdAt), v.note].filter(Boolean).join(" · ")}</small>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
              </div>
            ))}
          </nav>
          <div className="stack">
            <ResumeHeader resume={current} versionId={version.id} fileId={version.fileId} label={version.label} preview={preview} setPreview={setPreview} reload={resumes.reload} />
            <ResumeWorkbench key={version.id} resume={current} version={version} preview={preview} reload={resumes.reload} go={go} />
          </div>
        </div>
      )}
      {creating && <Dialog title="New résumé" onClose={() => setCreating(false)}><NewResume onCreated={created} /></Dialog>}
    </section>
  );
}

function ResumeHeader({ resume, versionId, fileId, label, preview, setPreview, reload }: { resume: Resume; versionId: string; fileId: string | null; label: string; preview: boolean; setPreview: (value: boolean) => void; reload: () => Promise<void> }) {
  const [name, setName] = useState<string | null>(null);
  const { act } = useAction();
  return (
    <div className="row between">
      {name === null ? (
        <div className="row"><h2>{label}</h2><Button tone="quiet" small onClick={() => setName(resume.name)}>Rename</Button></div>
      ) : (
        <form className="row" onSubmit={(event) => { event.preventDefault(); void act("rename", async () => { await api("PATCH", `/api/resumes/${resume.id}`, { name }); await reload(); setName(null); }); }}>
          <input aria-label="Résumé name" value={name} autoFocus onChange={(event) => setName(event.target.value)} />
          <Button type="submit" small>Save name</Button>
        </form>
      )}
      <div className="row">
        <Button small aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Preview"}</Button>
        {fileId && <a className="btn btn-small" href={`/api/files/${fileId}`}>Original file</a>}
        <a className="btn btn-small" href={`/api/versions/${versionId}/pdf`}>Download PDF</a>
      </div>
    </div>
  );
}

function NewResume({ onCreated }: { onCreated: (versionId: string) => Promise<void> }) {
  const [name, setName] = useState("General");
  const [body, setBody] = useState("");
  const [imported, setImported] = useState<Imported | null>(null);
  const { busy, act } = useAction();
  const glyphs = useGlyphCheck(body, imported?.kind === "markdown");
  useEffect(() => {
    if (!body && !imported && name === "General") return;
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, [body, imported, name]);
  const importFile = (file: File) =>
    act("import", async () => {
      const result = await sendPdf<Imported>("/api/resumes/import", file);
      setImported(result);
      setBody(result.text);
      if (result.kind === "markdown") glyphs.seed(result.text, result.missing);
    });
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void act("save", async () => {
          const { versionId } = await api("POST", "/api/resumes", { name, body, fileId: imported?.fileId, note: imported ? `Imported from ${imported.name}` : "" });
          await onCreated(versionId);
        });
      }}
    >
      <div className="row">
        <label className="btn btn-primary file-button">
          {busy === "import" ? "Reading the file…" : "Import a PDF or Markdown file"}
          <input type="file" accept=".pdf,.md,.markdown,application/pdf,text/markdown" disabled={!!busy} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void importFile(file); }} />
        </label>
        <Button onClick={() => { setBody(BLANK_RESUME); setImported(null); }}>Start from a blank outline</Button>
      </div>
      <ImportNotes imported={imported} glyphs={glyphs} body={body} />
      <Field label="Name">{(id) => <input id={id} value={name} required onChange={(event) => setName(event.target.value)} />}</Field>
      <Field label="Résumé text" hint="Or paste your résumé. Imported Markdown is converted to this form. Use # name, ## section, ### title | dates, - bullet and **bold**.">{(id) => <textarea id={id} className="mono" rows={14} required value={body} onChange={(event) => setBody(event.target.value)} />}</Field>
      <div><Button tone="primary" type="submit" disabled={!!busy || !body.trim() || glyphs.blocked}>Save as version 1</Button></div>
    </form>
  );
}
