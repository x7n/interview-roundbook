import { useState } from "react";
import {
  STAGES,
  type AgentStatus,
  type CompanyDetail,
  type CompanyProcess,
  type CompanyRole,
  type Resume,
  type StagePrep,
} from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { Button, Dialog, Field, Select, useAction, Failed } from "./ui.tsx";

export function Preview({
  company,
  kind,
  role,
  question,
  excerpt,
  apply,
}: {
  company: CompanyDetail;
  kind: "culture" | "answer" | "resume";
  role?: string;
  question?: string;
  excerpt?: string;
  apply?: (text: string) => void;
}) {
  const status = useApi<AgentStatus>("/api/agent");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const research = kind === "culture";
  const target = role ? company.roles.find(r => r.id === role) : undefined;
  const stages = target && company.processes.find(p => p.id === target.processId)?.rounds.map(r => r.name);
  const context = JSON.stringify([company.name, role, target?.name, stages, excerpt, question, research ? "" : company.culture]);
  return (
    <div className="stack">
      {status.error ? (
        <Failed message={status.error} />
      ) : !status.ready ? (
        <p>Checking agent…</p>
      ) : !status.data?.added || status.data.signIn !== "logged-in" ? (
        <p>
          Agent unavailable. <a href="#/workspace">Connect Codex in Workspace</a>.
        </p>
      ) : (
        <>
          <p className="hint">
            {research
              ? "Send the company name to Codex for public web research. Check the linked sources before applying."
              : kind === "resume"
                ? "Send this excerpt, role, interview stages and runbook to Codex for feedback."
                : "Send the question, runbook and saved answer or design text to Codex."}
          </p>
          <Button
            disabled={busy || (kind === "resume" && !excerpt?.trim())}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                if (window.__roundbookPrepareToClose && !(await window.__roundbookPrepareToClose()))
                  throw new Error("Resolve unsaved edits before sending.");
                const result = await api("POST", `/api/companies/${company.id}/preview`, { kind, role, excerpt, question });
                setText(result.text);
                setSource(context);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Waiting for Codex…" : research ? "Research culture" : kind === "resume" ? "Check résumé" : "Evaluate answer"}
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {text && (
        <>
          <b>Agent preview · Verify before using</b>
          <textarea aria-label="Agent preview" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          {source !== context && <p>Inputs changed. Run another check.</p>}
          <div className="row">
            {apply && (
              <Button
                disabled={source !== context || !text.trim() || busy}
                onClick={() => {
                  apply(text);
                  setText("");
                }}
              >
                {research ? "Append to runbook" : "Save feedback"}
              </Button>
            )}
            <Button onClick={() => setText("")}>Discard preview</Button>
          </div>
        </>
      )}
    </div>
  );
}

export function RoleCheck({ company, role, apply }: { company: CompanyDetail; role: CompanyRole; apply: (c: CompanyDetail) => void }) {
  const { busy, act } = useAction();
  const [started, setStarted] = useState(false);
  const resumes = useApi<Resume[]>(started ? "/api/resumes" : null);
  const [version, setVersion] = useState("");
  const [excerpt, setExcerpt] = useState(role.check?.excerpt ?? "");
  const [name, setName] = useState(role.name);
  const save = (feedback: string) =>
    act("save", async () => apply(await api("PUT", `/api/roles/${role.id}/check`, { excerpt, feedback })));
  return (
    <details className="entry" onToggle={e => { if (e.currentTarget.open) setStarted(true); }}>
      <summary>Check résumé / Edit role</summary>
      <b>{role.name}</b>
      <div className="stack">
        <div className="row">
          <Field label="Role name">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Button
            disabled={!name.trim() || !!busy || name === role.name}
            onClick={() => act("rename", async () => apply(await api("PATCH", `/api/roles/${role.id}`, { name })))}
          >
            Rename role
          </Button>
        </div>
        {resumes.error && <Failed message={resumes.error} />}
        <div className="row">
          <Select
            label="Saved résumé"
            value={version}
            onChange={setVersion}
            options={[
              ["", "Choose a version"],
              ...(resumes.data ?? []).flatMap((r) => r.versions.map((v) => [v.id, v.label] as [string, string])),
            ]}
          />
          <Button
            disabled={!version || !!busy}
            onClick={() =>
              act("load", async () => {
                const v = await api("GET", `/api/versions/${version}`);
                if (!v.body) throw new Error("No readable text. Paste a résumé excerpt.");
                setExcerpt((old) => [old, v.body].filter(Boolean).join("\n"));
              })
            }
          >
            Append version text
          </Button>
        </div>
        <Field label="Résumé excerpt for this role">
          {(id) => <textarea rows={6} id={id} value={excerpt} onChange={(e) => setExcerpt(e.target.value)} />}
        </Field>
        <div>
          <Button disabled={!!busy} onClick={() => save(role.check?.feedback ?? "")}>
            Save excerpt
          </Button>
        </div>
        {started && <Preview company={company} kind="resume" role={role.id} excerpt={excerpt} apply={save} />}
        {role.check?.feedback && <p className="prose">{role.check.feedback}</p>}
      </div>
    </details>
  );
}

export function sequence(process: CompanyProcess) {
  const groups: CompanyProcess["rounds"][] = [];
  for (const r of process.rounds) {
    const last = groups.at(-1);
    if (last && r.prep?.parallel && last[0]?.prep?.parallel === r.prep.parallel) last.push(r);
    else groups.push([r]);
  }
  return groups;
}

export function Pathway({
  process,
  select,
  selected,
  apply,
}: {
  process: CompanyProcess;
  select: (id: string) => void;
  selected?: string;
  apply: (next: CompanyDetail) => void;
}) {
  const { busy, act } = useAction();
  const groups = sequence(process);
  const upcoming = groups.find((g) => g.some((r) => !r.prep?.done));
  const save = (id: string, prep: StagePrep) =>
    act("save", async () => apply(await api("PUT", `/api/process-rounds/${id}/prep`, prep)));
  return (
    <div className="stack" role="group" aria-label="Interview rounds">
      {groups.map((group, index) => (
        <div key={group[0]!.id} className="step">
          <span className={group === upcoming ? "now" : ""}>{index + 1}</span>
          <div className="stack">
            {group[0]?.prep?.parallel && (
              <div>
                <b>{group[0].prep.parallel}</b>
                <p>
                  Parallel group · Any order · {group.filter((r) => r.prep?.done).length} of {group.length} complete
                </p>
              </div>
            )}
            <div className={group.length > 1 ? "peers" : "stack"}>
              {group.map((r) => {
                const prep = r.prep ?? { minutes: 0, parallel: "", done: false, notes: "" };
                return (
                  <div className="stage-box stack" key={r.id}>
                    <div className="row between">
                      <Button aria-label={`${index + 1}. ${r.name}`} aria-pressed={selected === r.id} onClick={() => select(r.id)}>
                        {r.name}
                      </Button>
                      <small>{prep.done ? "✓ Complete" : upcoming === group ? "Up next" : "Planned"}</small>
                    </div>
                    <p>
                      {STAGES[r.stage]}
                      {prep.minutes ? ` · ${prep.minutes} min` : ""} · {r.questions.length} questions
                    </p>
                    {prep.notes && <p className="prose">{prep.notes}</p>}
                    <div className="row">
                      <Button small disabled={!!busy} onClick={() => save(r.id, { ...prep, done: !prep.done })}>
                        {prep.done ? "Undo completion" : "Mark done"}
                      </Button>
                      <details>
                        <summary>Stage details</summary>
                        <form
                          key={JSON.stringify(prep)}
                          className="stack"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const data = new FormData(e.currentTarget);
                            void save(r.id, {
                              ...prep,
                              minutes: Number(data.get("minutes")),
                              notes: String(data.get("notes")),
                              parallel: String(data.get("parallel")),
                            });
                          }}
                        >
                          <Field label="Parallel group">
                            {(id) => <input id={id} name="parallel" defaultValue={prep.parallel} />}
                          </Field>
                          <p className="hint">
                            Give adjacent stages the same group name for any order. Leave blank for a sequential stage.
                          </p>
                          <Field label="Minutes">
                            {(id) => <input type="number" min={0} max={1440} id={id} name="minutes" defaultValue={prep.minutes} />}
                          </Field>
                          <Field label="Preparation notes">
                            {(id) => <textarea id={id} name="notes" defaultValue={prep.notes} />}
                          </Field>
                          <Button type="submit" disabled={!!busy}>
                            Save stage
                          </Button>
                        </form>
                      </details>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function AddParallel({ process, apply }: { process: CompanyProcess; apply: (c: CompanyDetail) => void }) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(2);
  const { busy, act } = useAction();
  return (
    <>
      <Button onClick={() => setOpen(true)}>＋ Add parallel group</Button>
      {open && (
        <Dialog title="Add parallel group" onClose={() => setOpen(false)}>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const rounds = Array.from({ length: size }, (_, i) => ({ name: data.get("name" + i), stage: data.get("stage" + i) }));
              void act("group", async () => {
                apply(await api("POST", `/api/processes/${process.id}/parallel`, { name: data.get("group"), rounds }));
                setOpen(false);
                setSize(2);
              });
            }}
          >
            <Field label="Group name">{(id) => <input name="group" required id={id} />}</Field>
            <p>Complete these interviews in any order before moving to the next stage.</p>
            {Array.from({ length: size }, (_, i) => (
              <div className="row" key={i}>
                <Field label={`Interview ${i + 1}`}>{(id) => <input id={id} required name={"name" + i} />}</Field>
                <Field label="Stage">
                  {(id) => (
                    <select id={id} name={"stage" + i}>
                      {Object.entries(STAGES).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              </div>
            ))}
            <div className="row">
              <Button disabled={size >= 20} onClick={() => setSize(size + 1)}>
                Add interview
              </Button>
              {size > 2 && <Button onClick={() => setSize(size - 1)}>Remove last</Button>}
              <Button tone="primary" type="submit" disabled={!!busy}>
                Save group
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
