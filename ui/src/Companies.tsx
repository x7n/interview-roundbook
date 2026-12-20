import "./company-v5.css";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import { CompanyTracker } from "./CompanyTracker.tsx";
import { AddParallel, Pathway, Preview, RoleCheck, sequence } from "./CompanyPrep.tsx";
import { useMemo, useLayoutEffect, useRef, useState } from "react";
import { BEHAVIORAL_CATEGORIES, QUESTION_TYPES, STAGES, type CompanyDetail, type CompanyProcess, type CompanyRole, type CompanySummary, type QuestionSummary, type RoundQuestion, type Stage } from "../../shared/types.ts";
import { api, useApi, useAutosave } from "./api.ts";
import { EditQuestion, REMOVE_LINK } from "./Bank.tsx";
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
        go(`/companies/${created.id}`);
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

export function CompanyPage({ id, go, researchOnOpen = false, practiceId }: { id: string; go: (path: string) => void; researchOnOpen?: boolean; practiceId?: string }) {
  const company = useApi<CompanyDetail>(`/api/companies/${id}`);
  const { busy, act } = useAction();
  const notify = useNotify();
  const [open, setOpen] = useState<string | null>(null);
  const [role, setRole] = useState("");
  const [rename, setRename] = useState<string | null>(null);

  const [research, setResearch] = useState(researchOnOpen);
  const [researchRevision, setResearchRevision] = useState(0);
  const [draftRevision, setDraftRevision] = useState(0);
  const [scope,setScope] = useState("");
  const [query,setQuery] = useState("");
  const [stageFilter,setStageFilter] = useState("");
  const [questionType,setQuestionType] = useState("");
  const [category,setCategory] = useState("");
  const [adding,setAdding] = useState(false);
  const [editing,setEditing] = useState(false);
  const [revision,setRevision] = useState(0);
  const questions = useRef<HTMLDetailsElement>(null);
  const processes = useRef<HTMLDetailsElement>(null);
  const anchor = useRef<{ button: HTMLButtonElement; top: number; y: number; round?: string } | null>(null);
  const practice = (q: RoundQuestion, button: HTMLButtonElement, round?: string) => {
    anchor.current = { button, top: button.getBoundingClientRect().top, y: window.scrollY, round };
    go(`/companies/${id}/practice/${encodeURIComponent(q.id)}`);
  };
  const leave = () => {
    if (anchor.current) history.back();
    else go(`/companies/${id}`);
  };
  useLayoutEffect(() => {
    if (practiceId) { window.scrollTo(0,0); return; }
    const saved = anchor.current;
    if (!saved) return;
    const restore = () => {
      const {button,top,y} = saved;
      if (!button.isConnected) { window.scrollTo(0,y); return; }
      button.focus({preventScroll:true});
      window.scrollBy(0,button.getBoundingClientRect().top-top);
    };
    restore();
    const frame = requestAnimationFrame(restore);
    return () => cancelAnimationFrame(frame);
  },[practiceId]);
  const c = company.data;
  if (company.error) return <><p><a href="#/companies">← Companies</a></p><Failed message={company.error} /></>;
  if (!c) return null;
  const change = (name: string, work: () => Promise<CompanyDetail>) => act(name, async () => company.set(await work()));
  const path = `/api/companies/${c.id}`;
  const groups = c.processes.filter((p) => p.roleIds.length > 0);
  const opened = groups.length === 1 ? groups[0]!.id : open;
  const roleScope = c.roles.find(r=>r.id===scope);
  const questionIds = (process:CompanyProcess) => process.rounds.flatMap(r=>r.questions.map(q=>q.id));
  const relevant = new Set([...c.notInRound.map(q=>q.id), ...groups.filter(p=>!roleScope || p.id===roleScope.processId).flatMap(questionIds)]);
  const pool = c.questions.filter(q=>!roleScope || relevant.has(q.id));
  const gaps = pool.filter(q=>!q.practicedAt);
  const priority = new Set(groups.filter(p=>!roleScope || p.id===roleScope.processId).flatMap(p=>
    sequence(p).find(g=>g.some(r=>!r.prep?.done))?.filter(r=>!r.prep?.done).flatMap(r=>r.questions.map(q=>q.id)) ?? []));
  const next = gaps.find(q=>priority.has(q.id)) ?? gaps[0] ?? pool.slice().sort((a,b)=>String(a.practicedAt).localeCompare(String(b.practicedAt)))[0];
  const current = c.questions.find(q=>q.id===practiceId);
  const filtered = pool.filter(q =>
    (!stageFilter || q.stages.includes(stageFilter as Stage)) &&
    (!questionType || q.type === questionType) &&
    (!category || (q.category ?? "Uncategorized") === category) &&
    q.prompt.toLowerCase().includes(query.trim().toLowerCase())
  );
  const done = pool.length-gaps.length;
  const jump = (element:HTMLDetailsElement|null) => {
    if (element) { element.open=true; element.scrollIntoView({block:"start"}); }
  };
  return <>
    {practiceId && <section className="page company-practice">
      <div className="row between"><Button onClick={leave}>← Back to {c.name}</Button>
        {current?.origin==="private" && <Button onClick={()=>setEditing(true)}>Edit question</Button>}</div>
      {current ? <CompanyQuestion key={current.id+revision} company={c} question={current} roundId={anchor.current?.round} change={change} refresh={company.reload} busy={!!busy} leave={leave}/> : <p>This question is no longer linked.</p>}
      {editing && current && <EditQuestion id={current.id} onClose={()=>setEditing(false)} onSaved={async()=>{setEditing(false); await company.reload(); setRevision(n=>n+1);}}/>}
    </section>}
    <section className="page company-v5" hidden={!!practiceId}>
      <p><a href="#/companies">← Companies</a></p>
      <header className="page-head">
        <div>
          <h1>{c.name}</h1>
          <p>{count(c.positions.length, "job")} · {count(c.questions.length, "question")}</p>
        </div>
        <div className="row">
          <Button onClick={()=>jump(processes.current)}>Roles of interest · {c.roles.length}</Button>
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

      <section className="readiness">
        <div className="stack">
          <div className="row between"><b className="eyebrow">Practice readiness</b>
            <Select label="Scope" hideLabel value={roleScope?.id ?? ""} onChange={setScope} options={[["","All interests"],...c.roles.map(r=>[r.id,r.name] as [string,string])]}/>
          </div>
          <h2>{pool.length ? `${done} of ${pool.length} questions practiced` : "No questions yet"}</h2>
          {!!pool.length && <progress aria-label="Distinct questions practiced" value={done} max={pool.length} />}
          <p>{pool.length ? Math.round(done/pool.length*100)+"% coverage · " : ""}{roleScope?.name ?? "All interests"} + Any role. Each question counts once.</p>
          {gaps.length ? <p><b>Still to practice</b>　{Object.entries(QUESTION_TYPES).map(([type,label])=>{
            const n=gaps.filter(q=>q.type===type).length;return n ? n+" "+label : "";
          }).filter(Boolean).join(" · ")}</p> : <p>{pool.length?"Full coverage. Revisit your earliest practice.":"Add questions to start tracking practice."}</p>}
        </div>
        <div className="stack">
          <b className="eyebrow">{next ? gaps.length ? "Practice next" : "Review again" : "Get started"}</b>
          {next && <><h3>{next.prompt}</h3><p>{QUESTION_TYPES[next.type ?? "unclassified"]}{next.type === "behavioral" && " · " + (next.category ?? "Uncategorized")} · {next.stages.map(s=>STAGES[s]).join(" · ")}</p></>}
          <div className="row">{next && <Button tone="primary" onClick={e=>practice(next,e.currentTarget)}>Practice question →</Button>}
            <Button onClick={()=>jump(questions.current)}>Browse questions</Button></div>
        </div>
      </section>
      <details open className="fold"><summary>Culture &amp; core values<small>Company runbook</small></summary>
        <section className="runbook">
          <Culture key={c.id} company={c} onSaved={company.set} research={()=>setResearch(true)}/>
          <SavedCompanyResearch key={`${c.id}-${researchRevision}`} companyId={c.id} />
        </section>
      </details>
      <CompanyResearch key={`${c.id}-${draftRevision}`} company={c} open={research} onClose={() => { setResearch(false); if (researchOnOpen) go(`/companies/${c.id}`); }} onDiscard={() => setDraftRevision((n) => n + 1)} onSaved={async () => { setResearchRevision((n) => n + 1); setDraftRevision((n) => n + 1); await company.reload(); }} />

      <details className="fold" open ref={processes}><summary>Interview processes<small>{c.roles.length} roles · Résumé checks</small></summary>
        <section className="stack">
          <h2>Roles of interest</h2>
          <datalist id="role-options">{ROLE_FAMILIES.map(r=><option key={r} value={r}/>)}</datalist>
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
              <ProcessView practice={practice} company={c} process={process} roles={roles} change={change} apply={company.set} busy={!!busy} />
            </details>
          );
        })}
        <form className="filters" onSubmit={(event) => { event.preventDefault(); void change("role", async () => { const next = await api<CompanyDetail>("POST", `${path}/roles`, { name: role }); setRole(""); setOpen(next.roles.at(-1)?.processId ?? null); return next; }); }}>
          <Field label="Add a role" className="grow">{(fid) => <input id={fid} value={role} list="role-options" placeholder="Software engineer" onChange={(event) => setRole(event.target.value)} />}</Field>
          <Button type="submit" disabled={!!busy || !role.trim()}>Add a role</Button>
        </form>
        </section>
      </details>
      <details ref={questions} className="fold"><summary>Company questions<small>{c.questions.length} mapped</small></summary>
        <section className="stack">
          <div className="row">
            <Field label="Find questions" className="grow">{fid=><input id={fid} type="search" value={query} onChange={e=>setQuery(e.target.value)}/>}</Field>
            <Select label="Stage filter" value={stageFilter} options={[["","All stages"],...Object.entries(STAGES)]} onChange={setStageFilter}/>
            <Select label="Question type" value={questionType} options={[["","All types"],...Object.entries(QUESTION_TYPES)]} onChange={value=>{setQuestionType(value);setCategory("");}}/>
            {questionType==="behavioral" && <Select label="Behavioral category" value={category} options={[["","All categories"],...BEHAVIORAL_CATEGORIES,"Uncategorized"]} onChange={setCategory}/>}
            <Button tone="primary" onClick={()=>setAdding(true)}>＋ Add question</Button>
          </div>
          {filtered.map(q=>
            <div className="entry row between" key={q.id}>
              <div className="grow"><small>{QUESTION_TYPES[q.type ?? "unclassified"]}{q.type==="behavioral" && " · "+(q.category ?? "Uncategorized")} · {groups.filter(p=>questionIds(p).includes(q.id)).flatMap(p=>c.roles.filter(r=>r.processId===p.id).map(r=>r.name)).join(" · ") || "Any role · Not in a round yet"}</small>
                <h3>{q.prompt}</h3><small>{q.practicedAt ? "✓ Practiced "+new Date(q.practicedAt).toLocaleDateString() : "Not practiced"}</small></div>
              <Button onClick={e=>practice(q,e.currentTarget)}>Practice</Button>
            </div>)}
          {!filtered.length && <p>{pool.length ? "No questions match these filters." : "No questions for this scope yet."}</p>}
          {adding && <Dialog title="Add a question" onClose={()=>setAdding(false)}>
            <QuestionForm role={roleScope?.name} onSaved={async q=>{
              company.set(await api("PUT",`${path}/questions/${encodeURIComponent(q.id)}`));setAdding(false);
            }}/>
          </Dialog>}
        </section>
      </details>
      <CompanyTracker company={c} reload={company.reload}/>
    </section>
  </>;
}

function Culture({ company, onSaved, research }: { research: () => void; company: CompanyDetail; onSaved: (next: CompanyDetail) => void }) {
  const [value, setValue] = useState(company.culture);
  const saved = useRef(company.culture);
  const { state, change, flush } = useAutosave(async (culture: string) => {
    const next = await api<CompanyDetail>("PATCH", `/api/companies/${company.id}`, { culture, expectedCulture: saved.current });
    saved.current = next.culture;
    onSaved(next);
  });
  return (
    <><div className="culture">
      <div className="row between">
        <h2><label htmlFor="culture">Interview runbook</label></h2>
        <Saved state={state} />
      </div>
      <p className="hint">Write what this company values. It shows above your answer on its behavioral questions.</p>
      {state === "failed" && <p role="alert">Save failed. Keep a copy of your text and check whether the runbook changed in another window.</p>}
      <textarea id="culture" aria-label="Culture and core values" rows={9} value={value} placeholder="What the company says it values, and how it shows up in how people work." onBlur={() => void flush()} onChange={(event) => { setValue(event.target.value); change(event.target.value); }} />
    </div>
    <aside className="stack"><h2>Research culture</h2>
      <Preview company={company} kind="culture" apply={text=>{
        const next = [value,text].filter(Boolean).join("\n\n");
        setValue(next);change(next);void flush();
      }}/>
      <Button onClick={research}>Research company</Button>
      <p className="hint">Review sources and link questions manually.</p>
    </aside></>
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

function ProcessView({ practice, company, process, roles, change, apply, busy }: { practice: (q:RoundQuestion, button:HTMLButtonElement, round?:string)=>void; company: CompanyDetail; process: CompanyProcess; roles: CompanyRole[]; change: Change; apply: (next: CompanyDetail) => void; busy: boolean }) {
  const [roundId, setRoundId] = useState<string | null>(null);

  const [dialog, setDialog] = useState<"pick" | "edit-round" | null>(null);
  const [newRound, setNewRound] = useState({ name: "", stage: "coding" as Stage });
  const [templateName, setTemplateName] = useState("");
  const [ask, setAsk] = useState<{ role: CompanyRole; other: CompanyRole; message: string; confirm: string } | null>(null);
  const [shareWith, setShareWith] = useState("");
  const notify = useNotify();
  const base = `/api/companies/${company.id}`;
  const round = process.rounds.find((r) => r.id === roundId) ?? process.rounds[0];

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
        {roles.map(role=><RoleCheck key={role.id} company={company} role={role} apply={apply}/>)}
        <AddParallel process={process} apply={apply}/>
        <Pathway process={process} selected={round?.id} select={setRoundId} apply={apply}/>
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
                  <Button onClick={e=>practice(q,e.currentTarget,round.id)}>{q.prompt}{q.practicedAt ? " ✓" : ""} · Practice</Button>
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
            onPick={async (qid) => { apply(await api<CompanyDetail>("PUT", `/api/process-rounds/${round.id}/questions/${encodeURIComponent(qid)}`));  setDialog(null); }}
          />
        </Dialog>
      )}
      {dialog === "edit-round" && round && (
        <EditRound round={round} onClose={() => setDialog(null)} onSaved={(next) => { apply(next); setDialog(null); }} />
      )}
    </div>
  );
}

function CompanyQuestion({ leave, company, question, roundId, change, refresh, busy }: {
  leave: () => void; company: CompanyDetail; question: RoundQuestion; roundId?: string; change: Change; refresh: () => Promise<void>; busy: boolean;
}) {
  const base = `/api/companies/${company.id}/questions/${encodeURIComponent(question.id)}`;
  return (
    <QuestionWork
      focusTitle id={question.id} culture={{ company: company.name, text: company.culture }}
      actions={<div className="row"><Button tone="primary" disabled={busy} onClick={()=>change("complete",async()=>{
        if (window.__roundbookPrepareToClose && !await window.__roundbookPrepareToClose()) throw new Error("Save your changes before completing practice.");
        const next = await api<CompanyDetail>("PUT", `${base}/practiced`, { practiced:true });
        leave();return next;
      })}>Complete practice</Button><Button tone={question.practicedAt ? "plain" : "primary"} disabled={busy} aria-pressed={!!question.practicedAt} onClick={() => change("practiced", () => api("PUT", `${base}/practiced`, { practiced: !question.practicedAt }))}>{question.practicedAt ? "✓ Practiced" : "Mark practiced"}</Button></div>}
    >
      {question.type !== "behavioral" && !(question.type === "unclassified" && question.stages.includes("behavioral")) && <Preview company={company} kind="answer" question={question.id}/>}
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
