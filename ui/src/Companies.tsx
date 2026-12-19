import { useMemo, useRef, useState } from "react";
import { STAGES, type CompanyDetail, type CompanyProcess, type CompanyRole, type CompanySummary, type QuestionSummary, type RoundQuestion, type Stage } from "../../shared/types.ts";
import { api, useApi, useAutosave } from "./api.ts";
import { REMOVE_LINK } from "./Bank.tsx";
import { companyName, nameKey, type Picked } from "./CompanyPicker.tsx";
import { CompanyCombobox } from "./CompanyCombobox.tsx";
import { QuestionForm } from "./QuestionForm.tsx";
import { CompanyResearch, SavedCompanyResearch } from "./CompanyResearch.tsx";
import { AutosavedText, forgetNotes, QuestionWork } from "./QuestionWork.tsx";
import { Button, ConfirmButton, Dialog, Empty, Failed, Field, Menu, ORIGIN, Saved, Segmented, Select, useAction, useNotify } from "./ui.tsx";

type Filter = "all" | "jobs" | "none";
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every company from A to Z, found by name or role. The menu never lists them. */
export function Companies({ go }: { go: (path: string) => void }) {
  const companies = useApi<CompanySummary[]>("/api/companies");
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [name, setName] = useState("");
  const [selection, setSelection] = useState<Picked | null>(null);
  const { busy, act } = useAction();
  const all = companies.data ?? [];
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(
    () => all.filter((c) =>
      (filter === "all" || (filter === "jobs" ? c.jobs > 0 : c.jobs === 0)) &&
      words.every((w) => `${c.name} ${c.roles.join(" ")}`.toLowerCase().includes(w))),
    [all, filter, text],
  );
  if (companies.error) return <Failed message={companies.error} />;
  if (!companies.data) return null;
  const add = () =>
    act("add", async () => {
      const typed = companyName(name);
      if (!typed) return;
      const open = (id: string) => go(`/companies/${id}`);
      if (selection?.id && nameKey(selection.name) === nameKey(typed)) return open(selection.id);
      const matches = all.filter((c) => nameKey(c.name) === nameKey(typed));
      if (matches.length > 1) throw new Error("More than one saved company matches. Choose a saved company from the list.");
      if (matches[0]) return open(matches[0].id);
      try {
        const created = await api<CompanyDetail>("POST", "/api/companies", { name: typed });
        go(`/companies/${created.id}/setup`);
      } catch (error) {
        if ((error as { status?: number }).status !== 409) throw error;
        const fresh = await api<CompanySummary[]>("GET", "/api/companies");
        companies.set(fresh);
        const found = fresh.filter((c) => nameKey(c.name) === nameKey(typed));
        if (found.length > 1) throw new Error("More than one saved company matches. Choose a saved company from the list.");
        if (!found[0]) throw error;
        open(found[0].id);
      }
    });
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Companies</h1>
          <p>Research a company's culture, interview process and questions before there is a job. Jobs you add later start from what you prepared here.</p>
        </div>
      </header>
      <form className="filters" onSubmit={(event) => { event.preventDefault(); add(); }}>
        <Field label="Add a company" className="grow">{(id) => <CompanyCombobox id={id} value={name} autoFocus saved={all} onChange={(value) => { setName(value); setSelection(null); }} onChoose={(choice) => { setName(choice.name); setSelection(choice); }} />}</Field>
        <Button tone="primary" type="submit" disabled={!!busy || !companyName(name)}>Add a company</Button>
      </form>
      {all.length === 0 ? (
        <Empty title="No companies yet"><p>Add a target company above. You do not need a job to prepare for it.</p></Empty>
      ) : (
        <>
          <div className="filters">
            <Field label="Find a company" className="grow">{(id) => <input id={id} type="search" value={text} placeholder="Name or role" onChange={(event) => setText(event.target.value)} />}</Field>
            <Segmented label="Show" value={filter} onChange={setFilter} options={[["all", "All"], ["jobs", "With jobs"], ["none", "No job yet"]]} />
          </div>
          <p className="muted" role="status">{count(shown.length, "company", "companies")}</p>
          {shown.length === 0 ? (
            <Empty title="No company matches"><Button onClick={() => { setText(""); setFilter("all"); }}>Clear filters</Button></Empty>
          ) : (
            <ul className="company-list">
              {shown.map((c) => (
                <li key={c.id}>
                  <a className="company-link" href={`#/companies/${c.id}`}>
                    <span>{c.name}<small>{c.roles.length ? c.roles.join(", ") : "No roles yet"}</small></span>
                    <span>{count(c.jobs, "job")} · {c.practiced} practiced</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function CompanyPage({ id, go, researchOnOpen = false, setup = false }: { id: string; go: (path: string) => void; researchOnOpen?: boolean; setup?: boolean }) {
  const company = useApi<CompanyDetail>(`/api/companies/${id}`);
  const { busy, act } = useAction();
  const notify = useNotify();
  const [open, setOpen] = useState<string | null>(null);
  const [role, setRole] = useState("");
  const [rename, setRename] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [research, setResearch] = useState(researchOnOpen);
  const [researchRevision, setResearchRevision] = useState(0);
  const [draftRevision, setDraftRevision] = useState(0);
  const steps = ["Culture and core values", "Interview process", "Remaining setup"];
  const [progress, setProgress] = useState(() => {
    const [, , , , current, reached] = window.location.hash.split("/");
    const step = Number(current);
    const furthest = Number(reached);
    return setup && Number.isInteger(step) && Number.isInteger(furthest) && step >= 0 && step <= furthest && furthest < steps.length
      ? { step, furthest } : { step: 0, furthest: 0 };
  });
  const { step, furthest } = progress;
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const navigateStep = (next: number) => {
    const reached = Math.max(furthest, next);
    setProgress({ step: next, furthest: reached });
    window.history.replaceState(null, "", `#/companies/${encodeURIComponent(id)}/setup/${next}/${reached}`);
    requestAnimationFrame(() => stepHeading.current?.focus());
  };
  const c = company.data;
  if (company.error) return <><p><a href="#/companies">← Companies</a></p><Failed message={company.error} /></>;
  if (!c) return null;
  const change = (name: string, work: () => Promise<CompanyDetail>) => act(name, async () => company.set(await work()));
  const path = `/api/companies/${c.id}`;
  const groups = c.processes.filter((p) => p.roleIds.length > 0);
  const opened = groups.length === 1 ? groups[0]!.id : open;
  return (
    <section className="page">
      <p><a href="#/companies">← Companies</a></p>
      <header className="page-head">
        <div>
          <h1>{c.name}</h1>
          <p>{count(c.positions.length, "job")} · {count(c.questions.length, "question")}</p>
        </div>
        <div className="row">
          <Button onClick={() => setResearch(true)}>Research company</Button>
          <a className="btn" href={`#/openings/target?company=${encodeURIComponent(c.name)}`}>Search positions</a>
          {rename === null ? <Button small onClick={() => setRename(c.name)}>Rename</Button> : (
            <form className="row" onSubmit={(event) => { event.preventDefault(); void change("rename", async () => { const next = await api<CompanyDetail>("PATCH", path, { name: rename }); setRename(null); return next; }); }}>
              <label className="sr" htmlFor="rename">Company name</label>
              <input id="rename" value={rename} autoFocus onChange={(event) => setRename(event.target.value)} />
              <Button small tone="primary" type="submit" disabled={!!busy}>Save name</Button>
              <Button small tone="quiet" onClick={() => setRename(null)}>Cancel</Button>
            </form>
          )}
          <ConfirmButton
            ask={c.positions.length ? "This company has jobs, so it cannot be deleted." : `This deletes the culture text, roles, interview rounds, notes and practiced marks of ${c.name}.${c.roles.some((r) => r.inGoal) ? " It also removes its positions from your goal." : " If a position here became a target of your goal in another window, that target goes too."} Answers and diagrams stay in the question bank.`} disabled={!!busy || c.positions.length > 0}
            onConfirm={() => act("delete", async () => { await api("DELETE", path); notify(`${c.name} was deleted.`); go("/companies"); })}
          >Delete company</ConfirmButton>
        </div>
      </header>

      {setup && <nav className="setup-progress" aria-label="Company setup progress"><ol>{steps.map((label, index) => <li key={label}><button type="button" disabled={index > furthest} aria-current={index === step ? "step" : undefined} onClick={() => navigateStep(index)}>{index + 1}. {label} <span>{index === step ? "Current" : index <= furthest ? "Done" : "Upcoming"}</span></button></li>)}</ol></nav>}
      {setup && <h2 ref={stepHeading} tabIndex={-1} className="setup-heading">Step {step + 1}: {steps[step]}</h2>}
      <div className="stack-lg" hidden={setup && step !== 0}>
        <Culture key={c.id} company={c} onSaved={company.set} />
        <SavedCompanyResearch key={`${c.id}-${researchRevision}`} companyId={c.id} />
      </div>
      <CompanyResearch key={`${c.id}-${draftRevision}`} company={c} open={research} onClose={() => { setResearch(false); if (researchOnOpen) go(`/companies/${c.id}`); }} onDiscard={() => setDraftRevision((n) => n + 1)} onSaved={async () => { setResearchRevision((n) => n + 1); setDraftRevision((n) => n + 1); await company.reload(); }} />

      <div className="stack" hidden={setup && step !== 1}>
        <h2>Interview process by role</h2>
        <p className="muted">Each role has its own process. Roles with the same process share one row.</p>
        {groups.length === 0 && <Empty title="No roles yet"><p>Add a role to see its usual interview rounds and prepare questions for each.</p></Empty>}
        {groups.map((process) => {
          const roles = process.roleIds.map((rid) => c.roles.find((r) => r.id === rid)!).filter(Boolean);
          const names = roles.map((r) => r.name).join(" · ");
          return (
            <details key={process.id} className="role-row" open={opened === process.id} onToggle={(event) => {
              const isOpen = (event.currentTarget as HTMLDetailsElement).open;
              if (isOpen && opened !== process.id) setOpen(process.id);
              else if (!isOpen && opened === process.id && groups.length > 1) setOpen(null);
            }}>
              <summary>{names}{roles.length > 1 && <span className="muted"> · {roles.length} roles share this process</span>}</summary>
              {opened === process.id && <ProcessView company={c} process={process} roles={roles} change={change} apply={company.set} refresh={company.reload} busy={!!busy} />}
            </details>
          );
        })}
        <form className="filters" onSubmit={(event) => { event.preventDefault(); void change("role", async () => { const next = await api<CompanyDetail>("POST", `${path}/roles`, { name: role }); setRole(""); return next; }); }}>
          <Field label="Add a role" className="grow">{(fid) => <input id={fid} value={role} placeholder="Software engineer" onChange={(event) => setRole(event.target.value)} />}</Field>
          <Button type="submit" disabled={!!busy || !role.trim()}>Add a role</Button>
        </form>
      </div>

      <div className="stack-lg" hidden={setup && step !== 2}>
      {c.notInRound.length > 0 && (
        <div className="stack">
          <h2>Not in a round yet</h2>
          <ul className="plain">
            {c.notInRound.map((q) => (
              <li key={q.id} className="stack">
                <button type="button" className="chip-btn" aria-pressed={waiting === q.id} onClick={() => setWaiting(waiting === q.id ? null : q.id)}>{q.prompt}{q.practicedAt ? " ✓" : ""}</button>
                {waiting === q.id && <CompanyQuestion company={c} question={q} change={change} refresh={company.reload} busy={!!busy} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="stack">
        <h2>Jobs</h2>
        {c.positions.length === 0 ? <p className="muted">No job at {c.name}. Preparing without one is fine.</p> : (
          <ul className="plain">{c.positions.map((p) => <li key={p.id}><a href={`#/position/${p.id}`}>{p.title}</a> <span className="muted">· {p.status}</span></li>)}</ul>
        )}
      </div>
      </div>
      {setup && <div className="row setup-navigation">
        {step > 0 && <Button onClick={() => navigateStep(step - 1)}>Back</Button>}
        {step < steps.length - 1 ? <Button tone="primary" onClick={() => navigateStep(step + 1)}>Next</Button> : <Button tone="primary" onClick={() => go(`/companies/${c.id}`)}>Finish setup</Button>}
      </div>}
    </section>
  );
}

function Culture({ company, onSaved }: { company: CompanyDetail; onSaved: (next: CompanyDetail) => void }) {
  const [value, setValue] = useState(company.culture);
  const { state, change, flush } = useAutosave((culture: string) => api<CompanyDetail>("PATCH", `/api/companies/${company.id}`, { culture }).then(onSaved));
  return (
    <div className="culture">
      <div className="row between">
        <h2><label htmlFor="culture">Culture and core values</label></h2>
        <Saved state={state} />
      </div>
      <p className="hint">Write what this company values. It shows above your answer on its behavioral questions.</p>
      <textarea id="culture" rows={5} value={value} placeholder="What the company says it values, and how it shows up in how people work." onBlur={() => void flush()} onChange={(event) => { setValue(event.target.value); change(event.target.value); }} />
    </div>
  );
}

type Change = (name: string, work: () => Promise<CompanyDetail>) => Promise<void>;

const ROUND_TEMPLATES: { name: string; stage: Stage }[] = [
  { name: "Recruiter screen", stage: "screen" },
  { name: "Hiring manager screen", stage: "screen" },
  { name: "Coding screen", stage: "coding" },
  { name: "System design", stage: "system-design" },
  { name: "Behavioral and leadership", stage: "behavioral" },
  { name: "Onsite loop", stage: "final" },
];

function ProcessView({ company, process, roles, change, apply, refresh, busy }: { company: CompanyDetail; process: CompanyProcess; roles: CompanyRole[]; change: Change; apply: (next: CompanyDetail) => void; refresh: () => Promise<void>; busy: boolean }) {
  const [roundId, setRoundId] = useState<string | null>(null);
  const [questionId, setQuestionId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"pick" | "edit-round" | null>(null);
  const [newRound, setNewRound] = useState({ name: "", stage: "coding" as Stage });
  const [templateName, setTemplateName] = useState("");
  const [ask, setAsk] = useState<{ role: CompanyRole; other: CompanyRole; message: string; confirm: string } | null>(null);
  const [shareWith, setShareWith] = useState("");
  const notify = useNotify();
  const base = `/api/companies/${company.id}`;
  const round = process.rounds.find((r) => r.id === roundId) ?? process.rounds[0];
  const question = round?.questions.find((q) => q.id === questionId) ?? round?.questions[0];
  const template = ROUND_TEMPLATES.find((item) => item.name === templateName);
  const duplicate = template && process.rounds.some((item) => item.name.trim().toLocaleLowerCase() === template.name.toLocaleLowerCase());
  const others = company.roles.filter((r) => r.processId !== process.id);
  const move = (index: number, by: -1 | 1) => {
    const ids = process.rounds.map((r) => r.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    return change("order", () => api("PUT", `/api/processes/${process.id}/rounds/order`, { ids }));
  };
  const share = (role: CompanyRole, other: CompanyRole, keep?: "this" | "with", confirm?: string) =>
    change("share", async () => {
      try {
        const next = await api<CompanyDetail>("POST", `/api/roles/${role.id}/share`, { with: other.id, keep, confirm });
        setAsk(null);
        setShareWith("");
        return next;
      } catch (error) {
        const { status, confirm: code, message } = error as { status?: number; confirm?: string; message: string };
        if (status === 409 && code) { setAsk({ role, other, message, confirm: code }); return api<CompanyDetail>("GET", base); }
        throw error;
      }
    });
  return (
    <div className="role-body">
      <div className="stack">
        <ul className="plain" aria-label="Roles on this process">
          {roles.map((role) => (
            <li key={role.id} className="row">
              <b>{role.name}</b>
              {roles.length > 1 && <Button small tone="quiet" disabled={busy} aria-label={`Give ${role.name} its own process`} onClick={() => change("separate", () => api("POST", `/api/roles/${role.id}/separate`))}>Give its own process</Button>}
              {role.sameRoundsAs.map((other) => {
                const o = company.roles.find((r) => r.id === other);
                return o && <Button key={other} small tone="quiet" disabled={busy} aria-label={`Share one process with ${o.name}`} onClick={() => share(role, o)}>Same rounds as {o.name}: share one process</Button>;
              })}
              <ConfirmButton ask={`Remove ${role.name}? ${roles.length > 1 ? "The other roles keep the shared process." : `This deletes its interview rounds and where questions sit in them. The questions, notes and practiced marks stay with ${company.name}.`}${role.inGoal ? " It is also a target of your goal, so this removes that target." : " If it became a target of your goal in another window, that target goes too."}`} disabled={busy} onConfirm={() => change("remove-role", () => api("DELETE", `/api/roles/${role.id}`))}>Remove role</ConfirmButton>
            </li>
          ))}
        </ul>
        {others.length > 0 && (
          <div className="row end">
            <Select label={`Make ${roles[0]!.name} share a process with`} value={shareWith} onChange={setShareWith} options={[["", "Choose a role"], ...others.map((r) => [r.id, r.name] as [string, string])]} />
            <Button small disabled={busy || !shareWith} onClick={() => share(roles[0]!, company.roles.find((r) => r.id === shareWith)!)}>Share process</Button>
          </div>
        )}
        {ask && (
          <div className="warning" role="alert">
            <p>{ask.message}</p>
            <div className="row">
              <Button small onClick={() => share(ask.role, ask.other, "this", ask.confirm)}>Keep the rounds of {ask.role.name}</Button>
              <Button small onClick={() => share(ask.role, ask.other, "with", ask.confirm)}>Keep the rounds of {ask.other.name}</Button>
              <Button small tone="quiet" onClick={() => setAsk(null)}>Cancel</Button>
            </div>
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={process.prepared} disabled={busy} onChange={(event) => change("prepared", () => api("PUT", `/api/processes/${process.id}/prepared`, { prepared: event.target.checked }))} />
          I have prepared this process
        </label>
      </div>

      <div className="stack">
        <div className="round-line" role="group" aria-label="Interview rounds">
          {process.rounds.map((r, index) => (
            <span key={r.id} className="row">
              <button type="button" aria-pressed={r === round} onClick={() => { setRoundId(r.id); setQuestionId(null); }}>{index + 1}. {r.name}</button>
            </span>
          ))}
        </div>
        {process.rounds.length === 0 && <p className="muted">No rounds yet. Add the first one below.</p>}
        {round && (
          <div className="stack">
            <div className="row between">
              <p className="muted small">{STAGES[round.stage]} · {ORIGIN[round.origin]}</p>
              <Menu label="Round tools">
                {round.origin === "suggested" && <Button small tone="quiet" disabled={busy} onClick={() => change("confirm", () => api("PATCH", `/api/process-rounds/${round.id}`, { confirm: true }))}>Confirm round</Button>}
                <Button small tone="quiet" disabled={busy} onClick={() => setDialog("edit-round")}>Edit round</Button>
                <Button small tone="quiet" disabled={busy || process.rounds.indexOf(round) === 0} onClick={() => move(process.rounds.indexOf(round), -1)}>Move earlier</Button>
                <Button small tone="quiet" disabled={busy || process.rounds.indexOf(round) === process.rounds.length - 1} onClick={() => move(process.rounds.indexOf(round), 1)}>Move later</Button>
                <ConfirmButton ask={`This deletes the round from ${roles.map((r) => r.name).join(", ")}. Its questions, notes and practiced marks stay with ${company.name}.`} disabled={busy} onConfirm={() => change("delete-round", () => api("DELETE", `/api/process-rounds/${round.id}`))}>Delete round</ConfirmButton>
              </Menu>
            </div>
            <ul className="plain" aria-label={`Questions in ${round.name}`}>
              {round.questions.map((q) => (
                <li key={q.id} className="stack">
                  <button type="button" className="chip-btn" aria-pressed={q === question} onClick={() => setQuestionId(q.id)}>{q.prompt}{q.practicedAt ? " ✓" : ""}</button>
                  {q === question && <CompanyQuestion key={`${round.id}/${q.id}`} company={company} question={q} roundId={round.id} change={change} refresh={refresh} busy={busy} />}
                </li>
              ))}
            </ul>
            {round.questions.length === 0 && <p className="muted">No questions in this round yet.</p>}
            <Button small onClick={() => setDialog("pick")}>Add a question</Button>
          </div>
        )}
        <form className="filters" onSubmit={(event) => { event.preventDefault(); if (!template || duplicate) return; void change("template", async () => { const next = await api<CompanyDetail>("POST", `/api/processes/${process.id}/rounds`, template); setTemplateName(""); notify("Round added from template."); return next; }); }}>
          <Select label="Round template" value={templateName} onChange={setTemplateName} options={[["", "Choose a template"], ...ROUND_TEMPLATES.map((item): [string, string] => [item.name, item.name])]} />
          <Button type="submit" disabled={busy || !template || !!duplicate}>Add template round</Button>
          {duplicate && <p role="status">A round named {template.name} already exists in this process.</p>}
        </form>
        <form className="filters" onSubmit={(event) => { event.preventDefault(); void change("round", async () => { const next = await api<CompanyDetail>("POST", `/api/processes/${process.id}/rounds`, newRound); setNewRound({ ...newRound, name: "" }); notify("Round added."); return next; }); }}>
          <Field label="New round" className="grow">{(fid) => <input id={fid} value={newRound.name} placeholder="Onsite coding" onChange={(event) => setNewRound({ ...newRound, name: event.target.value })} />}</Field>
          <Select label="Kind of interview" value={newRound.stage} onChange={(stage) => setNewRound({ ...newRound, stage: stage as Stage })} options={Object.entries(STAGES)} />
          <Button type="submit" disabled={busy || !newRound.name.trim()}>Add a round</Button>
        </form>
      </div>
      {dialog === "pick" && round && (
        <Dialog title={`Add a question to ${round.name}`} onClose={() => setDialog(null)}>
          <PickQuestion
            stage={round.stage} role={roles[0]!.name} taken={new Set(round.questions.map((q) => q.id))}
            onPick={async (qid) => { apply(await api<CompanyDetail>("PUT", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(qid)}`)); setQuestionId(qid); setDialog(null); }}
          />
        </Dialog>
      )}
      {dialog === "edit-round" && round && (
        <EditRound round={round} onClose={() => setDialog(null)} onSaved={(next) => { apply(next); setDialog(null); }} />
      )}
    </div>
  );
}

function CompanyQuestion({ company, question, roundId, change, refresh, busy }: {
  company: CompanyDetail; question: RoundQuestion; roundId?: string; change: Change; refresh: () => Promise<void>; busy: boolean;
}) {
  const base = `/api/companies/${company.id}/questions/${encodeURIComponent(question.id)}`;
  return (
    <QuestionWork
      id={question.id} culture={{ company: company.name, text: company.culture }}
      actions={<Button tone={question.practicedAt ? "plain" : "primary"} disabled={busy} aria-pressed={!!question.practicedAt} onClick={() => change("practiced", () => api("PUT", `${base}/practiced`, { practiced: !question.practicedAt }))}>{question.practicedAt ? "✓ Practiced" : "Mark practiced"}</Button>}
    >
      <AutosavedText label={`Note for ${company.name}`} rows={3} initial={question.note} path={`${base}/note`} onSaved={() => void refresh()} hint="Only this company shows the note. The answer and diagram follow the question." placeholder="What to adapt for this company" />
      <div className="row">
        {roundId && (
          <ConfirmButton ask="It stays on the company, with its note and practiced mark. Its answer stays in the question bank." disabled={busy} onConfirm={() => change("unlink", () => api("DELETE", `/api/process-rounds/${roundId}/questions/${encodeURIComponent(question.id)}`))}>Take out of this round</ConfirmButton>
        )}
        <ConfirmButton ask={REMOVE_LINK(company.name)} disabled={busy} onConfirm={() => change("unhold", async () => { const next = await api<CompanyDetail>("DELETE", base); forgetNotes(base); return next; })}>Remove from {company.name}</ConfirmButton>
      </div>
    </QuestionWork>
  );
}

function EditRound({ round, onSaved, onClose }: { round: { id: string; name: string; stage: Stage }; onSaved: (next: CompanyDetail) => void; onClose: () => void }) {
  const [name, setName] = useState(round.name);
  const [stage, setStage] = useState<string>(round.stage);
  const { busy, act } = useAction();
  return (
    <Dialog title="Edit round" onClose={onClose}>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("edit", async () => onSaved(await api<CompanyDetail>("PATCH", `/api/process-rounds/${round.id}`, { name, stage }))); }}>
        <Field label="Name">{(id) => <input id={id} value={name} required autoFocus onChange={(event) => setName(event.target.value)} />}</Field>
        <Select label="Kind of interview" value={stage} onChange={setStage} options={Object.entries(STAGES)} />
        <div className="row"><Button tone="primary" type="submit" disabled={!!busy}>Save round</Button></div>
      </form>
    </Dialog>
  );
}

/** Chooses a question from the bank, or writes a new one. A failure shows here, and the dialog closes only once the question is in the round. */
function PickQuestion({ stage, role, taken, onPick }: { stage: Stage; role: string; taken: Set<string>; onPick: (id: string) => Promise<void> }) {
  const questions = useApi<QuestionSummary[]>("/api/questions");
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (questions.data ?? [])
    .filter((q) => !taken.has(q.id) && q.stages.includes(stage) && words.every((w) => q.prompt.toLowerCase().includes(w)))
    .slice(0, 12);
  const pick = async (id: string) => {
    setError("");
    try { await onPick(id); } catch (failure) { setError((failure as Error).message); }
  };
  if (writing) return <QuestionForm stage={stage} role={role} onSaved={(q) => onPick(q.id)} />;
  return (
    <div className="stack">
      <Field label={`Find a ${STAGES[stage].toLowerCase()} question`}>{(id) => <input id={id} type="search" value={text} autoFocus onChange={(event) => setText(event.target.value)} />}</Field>
      {error && <p className="failed" role="alert">{error}</p>}
      <ul className="pick-list">
        {matches.map((q) => (
          <li key={q.id} className="row between">
            <span>{q.prompt}</span>
            <Button small onClick={() => void pick(q.id)}>Add</Button>
          </li>
        ))}
      </ul>
      {questions.data && matches.length === 0 && <p className="muted">No question of this kind matches.</p>}
      <Button onClick={() => setWriting(true)}>Write a new question</Button>
    </div>
  );
}
