import { useState } from "react";
import { path, place, wasApplied } from "../../shared/applications.ts";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import { STATUSES, type CompanyDetail, type PositionDetail, type Resume, type StepState } from "../../shared/types.ts";
import { api, sendPdf, useApi } from "./api.ts";
import { Match, versionOptions } from "./Match.tsx";
import { Practice } from "./Practice.tsx";
import { ResumeEditor } from "./ResumeEditor.tsx";
import { ago, AvailabilityTag, Button, ConfirmButton, day, Dialog, Empty, Failed, Field, Segmented, Select, today, useAction, useNotify } from "./ui.tsx";

const TABS = [["posting", 3, "Posting"], ["match", 4, "Match"], ["tailor", 5, "Tailor"], ["submit", 6, "Submit"], ["practice", 7, "Practice"]] as const;
type SetPosition = (position: PositionDetail) => void;

export function Position({ id, rest, go }: { id: string; rest: string[]; go: (path: string) => void }) {
  const position = useApi<PositionDetail>(`/api/positions/${id}`);
  const { act } = useAction();
  const p = position.data;
  if (position.error) return <Failed message={position.error} />;
  if (!p) return null;
  const next = TABS.find(([, step]) => step === p.stage)![0];
  const tab = TABS.find(([name]) => name === rest[0])?.[0] ?? next;
  const mark = (state: StepState) => ({ done: "✓", now: "Now", todo: "", skipped: "–" })[state];
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow"><a href="#/applications">Applications</a></p>
          <h1>{p.company}</h1>
          <p>{[p.title, p.location].filter(Boolean).join(" · ")}</p>
        </div>
        <Select
          label="Application status" value={p.status} options={[...STATUSES]}
          onChange={(status) => act("status", async () => position.set(await api("PATCH", `/api/positions/${p.id}`, { status })))}
        />
      </header>
      <PathLine position={p} />
      <nav className="tabs" aria-label="Steps for this position">
        {TABS.map(([name, step, label]) => {
          const state = p.steps[step];
          return (
            <a key={name} href={`#/position/${p.id}/${name}`} aria-current={tab === name ? "page" : undefined}>
              {step} · {label}{mark(state) && <span className={`tab-mark ${state}`}>{mark(state)}</span>}
            </a>
          );
        })}
      </nav>
      {tab === "posting" && <Posting position={p} set={position.set} reload={position.reload} go={go} />}
      {tab === "match" && <Match position={p} set={position.set} go={go} />}
      {tab === "tailor" && <Tailor position={p} reload={position.reload} go={go} />}
      {tab === "submit" && <Submit position={p} set={position.set} go={go} />}
      {tab === "practice" && <Practice position={p} set={position.set} reload={position.reload} roundId={rest[1]} questionId={rest[2]} go={go} />}
    </section>
  );
}

const PATH_WORDS = { done: "done", now: "now", todo: "to do", ended: "ended", skipped: "skipped" } as const;

/** The whole path of the job in one line, with state in words so color is never the only sign. */
function PathLine({ position }: { position: PositionDetail }) {
  const applied = wasApplied({ status: position.status, history: position.statusEvents.map((event) => event.status), sent: position.submissions.length > 0, results: position.rounds.filter((round) => round.result).length });
  const at = place(position.status, position.rounds, position.atRound);
  // The path and the practice link share one rule: a job not applied for is at no round.
  const current = applied && at.at !== null ? position.rounds[at.at] : undefined;
  return (
    <div className="path-line">
      <ol className="path" aria-label="Path from match to offer" tabIndex={0}>
        {path(position, applied).map((step, index) => (
          <li key={index} className={`path-${step.state}`}>
            {step.name}<small>{PATH_WORDS[step.state]}</small>
          </li>
        ))}
      </ol>
      <p className="row small">
        <a href={`#/companies/${position.companyId}`}>{position.company} page</a>
        {current && <a href={`#/position/${position.id}/practice/${current.id}`}>Practice {current.name}</a>}
        {at.stageNotSet && <span className="muted">Stage not set. Pick the round on Applications.</span>}
      </p>
    </div>
  );
}

function Posting({ position, set, reload, go }: { position: PositionDetail; set: SetPosition; reload: () => Promise<void>; go: (path: string) => void }) {
  const [editing, setEditing] = useState(false);
  const { busy, act } = useAction();
  const { posting } = position;
  return (
    <section className="two-columns">
      <div className="stack">
        <h2>Saved description</h2>
        {position.description ? <div className="description">{position.description}</div> : (
          <Empty title="No description saved"><p>Paste the posting's text to draft match criteria from it.</p><Button onClick={() => setEditing(true)}>Add the description</Button></Empty>
        )}
      </div>
      <aside className="side stack">
        <h2>Source</h2>
        {position.url && <p><a href={position.url} target="_blank" rel="noreferrer">Open the original posting</a></p>}
        {posting && <p className="row"><AvailabilityTag value={posting.availability} /><span className="muted small">checked {ago(posting.lastCheckedAt)}</span></p>}
        <div className="row">
          {posting && position.url && (
            <Button small disabled={!!busy} onClick={() => act("check", async () => { await api("POST", `/api/postings/${posting.id}/check`); await reload(); })}>{busy === "check" ? "Checking…" : "Check again"}</Button>
          )}
          <Button small onClick={() => setEditing(true)}>Edit details</Button>
        </div>
        <p className="muted small">The description is your saved copy. Checking again never changes it.</p>
        <h2>Status history</h2>
        <ul className="plain">{position.statusEvents.map((event, index) => <li key={index}>{event.status} <span className="muted">· {day(event.at)}</span></li>)}</ul>
        {position.submissions.length === 0 && (
          <ConfirmButton
            ask="This deletes its rounds, notes and scores. Shared answers stay." disabled={!!busy}
            onConfirm={() => act("remove", async () => { await api("DELETE", `/api/positions/${position.id}`); go("/board"); })}
          >Remove position</ConfirmButton>
        )}
      </aside>
      {editing && <EditDetails position={position} onClose={() => setEditing(false)} onSaved={(next) => { set(next); setEditing(false); }} />}
    </section>
  );
}

function EditDetails({ position, onClose, onSaved }: { position: PositionDetail; onClose: () => void; onSaved: SetPosition }) {
  const company = useApi<CompanyDetail>(`/api/companies/${position.companyId}`);
  const [form, setForm] = useState({ title: position.title, role: position.role, location: position.location, description: position.description });
  const { busy, act } = useAction();
  const change = (part: Partial<typeof form>) => setForm({ ...form, ...part });
  return (
    <Dialog title="Edit details" onClose={onClose} wide>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("save", async () => onSaved(await api("PATCH", `/api/positions/${position.id}`, form))); }}>
        <Field label="Job title">{(id) => <input id={id} value={form.title} required onChange={(event) => change({ title: event.target.value })} />}</Field>
        <div className="grid-2">
          <Select label="Role" value={form.role} onChange={(role) => change({ role })} disabled={!company.ready} options={[...new Set([position.role, ...(company.data?.roles.map((role) => role.name) ?? []), ...ROLE_FAMILIES])]} />
          <Field label="Location">{(id) => <input id={id} value={form.location} onChange={(event) => change({ location: event.target.value })} />}</Field>
        </div>
        {company.error && <Failed message={company.error} />}
        <Field label="Description">{(id) => <textarea id={id} rows={14} value={form.description} onChange={(event) => change({ description: event.target.value })} />}</Field>
        <div><Button tone="primary" type="submit" disabled={!!busy}>Save details</Button></div>
      </form>
    </Dialog>
  );
}

function Tailor({ position, reload, go }: { position: PositionDetail; reload: () => Promise<void>; go: (path: string) => void }) {
  const resumes = useApi<Resume[]>("/api/resumes");
  const latest = position.tailored.at(-1);
  const options = versionOptions(resumes.data ?? [], position.id);
  const [chosen, setChosen] = useState("");
  const startId = [chosen, latest?.id, position.reviews[0]?.resumeVersionId].find(id => options.some(([value]) => value === id)) ?? options[0]?.[0] ?? "";
  const start = useApi<{ body: string; label: string }>(startId ? `/api/versions/${startId}` : null);
  const notify = useNotify();
  if (!resumes.data) return null;
  if (options.length === 0) {
    return <Empty title="Save a general résumé first"><p>A tailored version starts from a saved résumé and never changes it.</p><Button tone="primary" onClick={() => go("/resume")}>Create your general résumé</Button></Empty>;
  }
  const gaps = position.reviews[0]?.results.filter((result) => result.points < result.weight) ?? [];
  return (
    <section className="stack-lg">
      <div className="row between">
        <Select label="Start from" value={startId} onChange={setChosen} options={options} />
        {latest && <Button tone="primary" onClick={() => go(`/position/${position.id}/submit`)}>Record submission</Button>}
      </div>
      {gaps.length > 0 && (
        <details className="note">
          <summary>{gaps.length} {gaps.length === 1 ? "criterion has" : "criteria have"} room to show more</summary>
          <ul className="plain">{gaps.map((gap) => <li key={gap.criterionId}><b>{gap.name}</b> {gap.points}/{gap.weight}{gap.gap && ` · ${gap.gap}`}</li>)}</ul>
        </details>
      )}
      {start.error && <Failed message={start.error} />}
      {start.data && (
        <ResumeEditor
          key={startId} draftKey={`tailor:${position.id}:${startId}`} saved={start.data.body} positionId={position.id} alwaysSavable={!latest}
          saveLabel="Save tailored version" notePlaceholder={`What you emphasized for ${position.company}`}
          onSave={async (body, note) => {
            const { versionId } = await api("POST", `/api/positions/${position.id}/tailored`, { body, parentId: startId, note });
            await Promise.all([reload(), resumes.reload()]);
            setChosen(versionId);
            notify(`Saved for ${position.company}. ${start.data!.label} is unchanged.`);
          }}
        />
      )}
      {position.tailored.length > 0 && (
        <div>
          <h2>Versions for this position</h2>
          <ul className="versions">
            {position.tailored.toReversed().map((version) => (
              <li key={version.id}>
                <div><b>{version.label}</b><small className="muted">{[day(version.createdAt), version.parent && `from ${version.parent}`, version.note].filter(Boolean).join(" · ")}</small></div>
                <a className="btn btn-small" href={`/api/versions/${version.id}/pdf`}>Download PDF</a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function Submit({ position, set, go }: { position: PositionDetail; set: SetPosition; go: (path: string) => void }) {
  const resumes = useApi<Resume[]>("/api/resumes");
  const [again, setAgain] = useState(false);
  const { submissions } = position;
  if (!resumes.data) return null;
  return (
    <section className="stack-lg">
      {submissions.length > 0 && (
        <div>
          <h2>What you sent</h2>
          <ul className="versions">
            {submissions.map((submission) => (
              <li key={submission.id}>
                <div>
                  <b>{day(submission.submittedOn)}</b>
                  <span>{submission.document}</span>
                  <small className="muted">{[submission.version ?? "Finished outside Roundbook", `${Math.max(1, Math.round(submission.size / 1024))} KB`, submission.note].filter(Boolean).join(" · ")}</small>
                  <small className="muted mono">SHA-256 {submission.sha256.slice(0, 16)}…</small>
                </div>
                <div className="row">
                  <a className="btn btn-small" href={`/api/files/${submission.fileId}?view`} target="_blank" rel="noreferrer">Open</a>
                  <a className="btn btn-small" href={`/api/files/${submission.fileId}`}>Download</a>
                </div>
              </li>
            ))}
          </ul>
          <p className="muted small">Each copy is frozen. Later résumé edits cannot change it.</p>
        </div>
      )}
      {submissions.length > 0 && !again ? (
        <div className="row">
          <Button tone="primary" onClick={() => go(`/position/${position.id}/practice`)}>Practice by round</Button>
          <Button onClick={() => setAgain(true)}>Record another submission</Button>
        </div>
      ) : (
        <SubmitForm position={position} resumes={resumes.data} onSaved={(next) => { set(next); setAgain(false); }} />
      )}
    </section>
  );
}

function SubmitForm({ position, resumes, onSaved }: { position: PositionDetail; resumes: Resume[]; onSaved: SetPosition }) {
  const options = versionOptions(resumes, position.id);
  const [source, setSource] = useState<"version" | "file">(options.length > 0 ? "version" : "file");
  const [versionId, setVersion] = useState(position.tailored.at(-1)?.id ?? options[0]?.[0] ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [submittedOn, setDate] = useState(today);
  const [note, setNote] = useState("");
  const { busy, act } = useAction();
  const notify = useNotify();
  const save = () =>
    act("save", async () => {
      const document = source === "version" ? { resumeVersionId: versionId } : { fileId: (await sendPdf<{ fileId: string }>("/api/files", file!)).fileId };
      onSaved(await api("POST", `/api/positions/${position.id}/submissions`, { ...document, submittedOn, note }));
      notify("Submission recorded with a frozen copy of the PDF.");
    });
  return (
    <form className="stack narrow" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <header>
        <h2>Record a submission</h2>
        <p className="muted">
          Roundbook never applies for you. Send the PDF yourself{position.url && <> on <a href={position.url} target="_blank" rel="noreferrer">the employer's page</a></>}, then record it here.
        </p>
      </header>
      {options.length > 0 && <Segmented label="Document you sent" value={source} onChange={setSource} options={[["version", "A saved version"], ["file", "Another PDF"]]} />}
      {source === "version" ? (
        <div className="save-bar">
          <Select label="Résumé version" value={versionId} onChange={setVersion} options={options} />
          <a className="btn" href={`/api/versions/${versionId}/pdf`}>Download PDF</a>
        </div>
      ) : (
        <Field label="PDF you sent" hint="For a résumé finished in another app. Its exact bytes are kept.">{(id) => <input id={id} type="file" accept="application/pdf" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />}</Field>
      )}
      <Field label="Date sent">{(id) => <input id={id} type="date" required max={today()} value={submittedOn} onChange={(event) => setDate(event.target.value)} />}</Field>
      <Field label="Note">{(id) => <input id={id} value={note} placeholder="Referral, cover letter, portal" onChange={(event) => setNote(event.target.value)} />}</Field>
      <div><Button tone="primary" type="submit" disabled={!!busy || (source === "file" && !file)}>{busy ? "Saving…" : "Record submission"}</Button></div>
    </form>
  );
}
