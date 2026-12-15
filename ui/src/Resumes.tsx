import { useEffect, useState } from "react";
import { BLANK_RESUME } from "../../shared/resume.ts";
import type { Resume } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { ResumeEditor } from "./ResumeEditor.tsx";
import { Button, day, Dialog, Failed, Field, useAction, useNotify } from "./ui.tsx";

const SAVE_LIMIT = 100_000;

interface Imported { kind: "pdf" | "markdown"; text: string; pages: number; name: string; fileId: string; notes: string[]; missing: string[] }

export function Resumes({ versionId, go }: { versionId: string | undefined; go: (path: string) => void }) {
  const resumes = useApi<Resume[]>("/api/resumes");
  const [creating, setCreating] = useState(false);
  const notify = useNotify();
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
            <ResumeHeader resume={current} versionId={version.id} fileId={version.fileId} label={version.label} reload={resumes.reload} />
            <VersionEditor
              key={version.id} versionId={version.id}
              onSave={async (body, note) => {
                const { versionId: next } = await api("POST", `/api/resumes/${current.id}/versions`, { body, parentId: version.id, note });
                await resumes.reload();
                go(`/resume/${next}`);
                notify(`Saved as a new version. ${version.label} is unchanged.`);
              }}
            />
          </div>
        </div>
      )}
      {creating && <Dialog title="New résumé" onClose={() => setCreating(false)}><NewResume onCreated={created} /></Dialog>}
    </section>
  );
}

function VersionEditor({ versionId, onSave }: { versionId: string; onSave: (body: string, note: string) => Promise<void> }) {
  const version = useApi<{ body: string }>(`/api/versions/${versionId}`);
  if (version.error) return <Failed message={version.error} />;
  if (!version.data) return null;
  return <ResumeEditor draftKey={`resume:${versionId}`} saved={version.data.body} saveLabel="Save new version" notePlaceholder="Added the billing project" onSave={onSave} />;
}

function ResumeHeader({ resume, versionId, fileId, label, reload }: { resume: Resume; versionId: string; fileId: string | null; label: string; reload: () => Promise<void> }) {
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
  const [check, setCheck] = useState<{ body: string; missing: string[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const markdown = imported?.kind === "markdown";
  const tooLong = markdown && body.length > SAVE_LIMIT;
  // The exact draft is checked before it can be saved, since a replacement character can be as undrawable as the one it replaced.
  useEffect(() => {
    if (!markdown || tooLong || (check?.body === body && check.missing)) return;
    let current = true;
    const timer = setTimeout(() => {
      api<{ missing: string[] }>("POST", "/api/resumes/glyphs", { text: body })
        .then((answer) => { if (current) setCheck({ body, missing: answer.missing }); })
        .catch(() => { if (current) setCheck({ body, missing: null }); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [body, markdown, tooLong, attempt]);
  const checked = markdown && !tooLong && check?.body === body;
  const checking = markdown && !tooLong && !checked;
  const checkFailed = checked && check.missing === null;
  const lacking = (checked && check.missing) || [];
  const importFile = (file: File) =>
    act("import", async () => {
      const result = await sendPdf<Imported>("/api/resumes/import", file);
      setImported(result);
      setBody(result.text);
      setCheck(result.kind === "markdown" ? { body: result.text, missing: result.missing } : null);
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
      {imported && (
        <p className="note">
          {imported.kind === "markdown"
            ? `Converted ${imported.name} on this computer.`
            : `Read ${imported.pages} ${imported.pages === 1 ? "page" : "pages"} of ${imported.name} on this computer.`}{" "}
          Check the text below. The original file is kept with this version.
        </p>
      )}
      {imported?.notes.map((note) => <p className="note" key={note}>{note}</p>)}
      {tooLong && (
        <p className="warning" role="alert">
          The text is {body.length.toLocaleString()} characters, and a version holds at most {SAVE_LIMIT.toLocaleString()}. Trim it before saving.
        </p>
      )}
      {checking && <p className="note">Checking the text for characters the PDF font cannot draw…</p>}
      {checkFailed && (
        <p className="warning" role="alert">
          The text could not be checked for characters the PDF font cannot draw. <Button small onClick={() => setAttempt(attempt + 1)}>Check again</Button>
        </p>
      )}
      {lacking.length > 0 && (
        <p className="warning" role="alert">
          The PDF font cannot draw {lacking.join(" ")}. The version will save, but its PDF will not export until you remove {lacking.length === 1 ? "it" : "them"}.
        </p>
      )}
      <Field label="Name">{(id) => <input id={id} value={name} required onChange={(event) => setName(event.target.value)} />}</Field>
      <Field label="Résumé text" hint="Or paste your résumé. Imported Markdown is converted to this form. Use # name, ## section, ### title | dates, - bullet and **bold**.">{(id) => <textarea id={id} className="mono" rows={14} required value={body} onChange={(event) => setBody(event.target.value)} />}</Field>
      <div><Button tone="primary" type="submit" disabled={!!busy || !body.trim() || tooLong || checking || checkFailed}>Save as version 1</Button></div>
    </form>
  );
}
