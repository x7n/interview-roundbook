import { useEffect, useMemo, useRef, useState } from "react";
import "./bank-types.css";
import { BEHAVIORAL_CATEGORIES, ANY_ROLE, QUESTION_TYPES, STAGES, type QuestionDetail, type QuestionSummary, type QuestionType, type Stage } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { CompanyPicker, resolvePicked, type Picked } from "./CompanyPicker.tsx";
import { QuestionForm } from "./QuestionForm.tsx";
import { AutosavedText, forgetNotes, QuestionWork } from "./QuestionWork.tsx";
import { Button, ConfirmButton, Dialog, Empty, Failed, Field, Segmented, Select, useAction, useNotify } from "./ui.tsx";

const ALL = "";
const categories = [...BEHAVIORAL_CATEGORIES, "Uncategorized"];
const categoryOf = (q: QuestionSummary) => q.category ?? "Uncategorized";
const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
const types = Object.entries(QUESTION_TYPES) as [QuestionType, string][];

export function Bank({ questionId, go }: { questionId: string | undefined; go: (path: string) => void }) {
  const questions = useApi<QuestionSummary[]>("/api/questions");
  const [text, setText] = useState("");
  const [type, setType] = useState<QuestionType>("behavioral");
  const [category, setCategory] = useState("");
  const [scope, setScope] = useState<"all" | "current">("all");
  const [role, setRole] = useState(ALL);
  const [company, setCompany] = useState(ALL);
  const [stage, setStage] = useState(ALL);
  const [origin, setOrigin] = useState<"all" | "catalog" | "private">("all");
  const [dialog, setDialog] = useState<"add" | "edit" | "type" | null>(null);
  const dialogEpoch = useRef(0);
  // A later form's fallback must not be replaced by an older save of the same question.
  const fallbackVersions = useRef(new Map<string, number>());
  const dialogRoute = useRef(questionId);
  const route = useRef(questionId);
  route.current = questionId;
  const changeDialog = (next: "add" | "edit" | "type" | null) => { dialogEpoch.current += 1; dialogRoute.current = route.current; setTypeSaving(false); setDialog(next); };
  const renderedEpoch = dialogEpoch.current;
  const activeDialog = dialogRoute.current === questionId ? dialog : null;
  useEffect(() => { if (dialog && dialogRoute.current !== questionId) changeDialog(null); }, [questionId, dialog]);
  const [chosenType, setChosenType] = useState<QuestionType>("unclassified");
  const [typeError, setTypeError] = useState("");
  const [typeSaving, setTypeSaving] = useState(false);
  const returnPosition = useRef<{ top: number; id: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const all = questions.data ?? [];
  const companiesOf = (q: QuestionSummary) => [...q.usedIn.map((use) => use.company), ...q.companies.map((c) => c.name), ...q.heldBy.map((h) => h.company)];
  const choices = useMemo(() => ({
    roles: unique(all.flatMap((q) => q.roles).filter((name) => name !== ANY_ROLE)),
    companies: unique(all.flatMap(companiesOf)),
  }), [all]);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const matchesFilters = (q: QuestionSummary) =>
    (origin === "all" || q.origin === origin) &&
    (!role || q.roles.includes(role) || q.roles.includes(ANY_ROLE)) &&
    (!company || companiesOf(q).includes(company)) &&
    (!stage || q.stages.includes(stage as Stage));
  const matching = all.filter((q) => matchesFilters(q) &&
    words.every((word) => `${q.prompt} ${q.topics.join(" ")}`.toLowerCase().includes(word)));
  const mixed = words.length > 0 && scope === "all";
  const grouped = type === "behavioral" && !mixed;
  const typed = mixed ? matching : matching.filter(q => q.type === type);
  const behavioral = matching.filter(q => q.type === "behavioral");
  const buckets = categories.map(label => ({label, rows: behavioral.filter(q => categoryOf(q) === label)}));
  const groups = grouped ? buckets : [{label:"",rows:typed}];
  const visible = groups.filter(g=>g.rows.length && (!grouped || !category || category===g.label));
  const shown = visible.flatMap(g=>g.rows);
  const picker = (q: QuestionSummary, detail = false) => q.type === "behavioral" && (
    <Select label={detail ? "Primary category" : "Category for " + q.prompt} hideLabel={!detail}
      disabled={!!busy} value={q.category ?? ""} options={[["", "Uncategorized"], ...BEHAVIORAL_CATEGORIES]}
      onChange={value=>act("category", async()=>{
        const saved=await api<QuestionDetail>("PUT", `/api/questions/${encodeURIComponent(q.id)}/category`, {category:value || null});
        await questions.reconcile(rows=>(rows ?? []).map(row=>row.id===q.id ? {...row,category:saved.category} : row));
        notify("Category saved. " + categoryOf(saved));
      })}/>
  );
  const selected = all.find((q) => q.id === questionId);
  const index = shown.findIndex((q) => q.id === questionId);
  useEffect(() => {
    if (questionId || !returnPosition.current || !questions.data) return;
    const position = returnPosition.current;
    requestAnimationFrame(() => {
      window.scrollTo(0, position.top);
      const row = listRef.current?.querySelector<HTMLAnchorElement>(`[data-question-id="${CSS.escape(position.id)}"]`);
      const target = row ?? listRef.current?.querySelector<HTMLElement>("h2");
      if (!target) return;
      const bounds = target.getBoundingClientRect();
      if (bounds.top < 0 || bounds.bottom > window.innerHeight) target.scrollIntoView({ block: "nearest" });
      target.focus({ preventScroll: true });
    });
    returnPosition.current = null;
  }, [questionId, questions.data]);
  const open = (id: string) => {
    returnPosition.current = { top: window.scrollY, id };
    go(`/questions/${encodeURIComponent(id)}`);
    window.scrollTo(0, 0);
  };
  const move = (id: string) => { go(`/questions/${encodeURIComponent(id)}`); window.scrollTo(0, 0); };
  const clearFilters = () => { setCategory(""); setText(""); setScope("all"); setRole(ALL); setCompany(ALL); setStage(ALL); setOrigin("all"); searchRef.current?.focus(); };
  const back = (id: string) => { returnPosition.current = { top: returnPosition.current?.top ?? 0, id }; go("/questions"); };
  const showSaved = (question: QuestionSummary) => {
    const matches = matchesFilters(question);
    setType(question.type);
    if (category && categoryOf(question)!==category) setCategory("");
    setText("");
    setScope("all");
    if (!matches) { setRole(ALL); setCompany(ALL); setStage(ALL); setOrigin("all"); }
    return !matches;
  };
  const finishSave = async (saved: QuestionDetail, epoch: number, from: string | undefined, kind: "add" | "type" | "edit") => {
    const result = await questions.reconcile((previous, newer) => {
      const rows = previous ?? [];
      if (newer || (fallbackVersions.current.get(saved.id) ?? -1) > epoch) return rows;
      const exists = rows.some((q) => q.id === saved.id);
      if (!exists && kind !== "add") return rows;
      fallbackVersions.current.set(saved.id, epoch);
      return exists ? rows.map((q) => q.id === saved.id ? saved : q) : [...rows, saved];
    });
    if (!result.applied || dialogEpoch.current !== epoch || route.current !== from) return;
    const current = result.data?.find((q) => q.id === saved.id);
    if (!current) { changeDialog(null); notify("The question is no longer available."); return; }
    const cleared = kind === "edit" ? false : showSaved(current);
    changeDialog(null);
    if (kind === "add") go(`/questions/${encodeURIComponent(saved.id)}`);
    const message = kind === "edit" ? "Question saved." : `${kind === "add" ? "Added to" : "Moved to"} ${QUESTION_TYPES[current.type]}.${cleared ? " Filters cleared to show the question." : ""}`;
    notify(`${message}${result.failed ? " The question list could not be refreshed." : ""}`);
  };
  if (questions.error) return <Failed message={questions.error} />;
  if (!questions.data) return null;
  return (
    <section className="page">
      <header className="page-head">
        <div><h1>Question bank</h1><p>Catalog questions are public and shared. Your answers, diagrams and own questions stay on this computer.</p></div>
        <div className="row">
          <Button tone="primary" onClick={() => changeDialog("add")}>Add a question</Button>
          <Button disabled={!!busy} onClick={() => act("refresh", async () => {
            const { updated, added, retired, version } = await api("POST", "/api/catalog/refresh");
            await questions.reload();
            notify(updated ? `Catalog version ${version}: ${added} added, ${retired} retired. Your answers are unchanged.` : `The catalog is up to date (version ${version}).`);
          })}>{busy === "refresh" ? "Checking…" : "Check for new questions"}</Button>
        </div>
      </header>
      {!questionId ? <>
        <div className="bank-tabs" role="group" aria-label="Question types">{types.map(([key, label]) => <button type="button" key={key} aria-pressed={type === key} onClick={() => { setType(key); setCategory(""); if (words.length) setScope("current"); }}>{label} <span>{matching.filter((q) => q.type === key).length}</span></button>)}</div>
        <div className="bank-picker"><Select label="Question type" value={type} onChange={(value) => { setType(value as QuestionType); setCategory(""); if (words.length) setScope("current"); }} options={types.map(([key, label]) => [key, `${label} (${matching.filter((q) => q.type === key).length})`])} /></div>
        <div className="filters">
          <Field label="Search" className="grow">{(id) => <input ref={searchRef} id={id} type="search" value={text} onChange={(event) => { setText(event.target.value); if (!event.target.value.trim() && !category) setScope("all"); }} />}</Field>
          <Select label="Company" value={company} onChange={setCompany} options={[[ALL, "All companies"], ...choices.companies]} />
          <Select label="Role" value={role} onChange={setRole} options={[[ALL, "All roles"], ...choices.roles]} />
          <Select label="Interview stage" value={stage} onChange={setStage} options={[[ALL, "Any stage"], ...Object.entries(STAGES)] as [string, string][]} />
          <Segmented label="Origin" value={origin} onChange={setOrigin} options={[["all", "All"], ["catalog", "Catalog"], ["private", "Yours"]]} />
        </div>
        {words.length > 0 && <div className="row"><span className="muted">Searching {mixed ? "all types" : QUESTION_TYPES[type]}.</span><Button small onClick={() => {setScope(mixed ? "current" : "all"); setCategory("");}}>{mixed ? `Search ${QUESTION_TYPES[type]}` : "Search all types"}</Button></div>}
        {type === "behavioral" && <div className="category-filter">
          <Select label="Behavioral category" value={category} onChange={value=>{setCategory(value); setScope(value || words.length ? "current" : "all");}}
            options={[["", `All categories (${behavioral.length})`], ...buckets.map(g=>[g.label, `${g.label} (${g.rows.length})`] as [string,string])]}/>
        </div>}
        <div className="bank-list" ref={listRef}>
          <h2 tabIndex={-1}>{words.length ? "Search results" : QUESTION_TYPES[type]}</h2>
          <p className="muted" role="status">{shown.length} {shown.length === 1 ? "question" : "questions"}</p>
          {shown.length ? visible.map(({label,rows})=><section key={label}>
            {label && <h3 className="category-heading">{label} <span>{rows.length}</span></h3>}
            <ul>{rows.map((q) => <li key={q.id} className={q.type==="behavioral"?"categorized-row":""}><a href={`#/questions/${encodeURIComponent(q.id)}`} data-question-id={q.id} onClick={(event) => { if (!event.metaKey && !event.ctrlKey && !event.shiftKey && event.button === 0) { event.preventDefault(); open(q.id); } }}><span>{q.prompt}</span><small>{mixed && <span className="bank-type-badge">{QUESTION_TYPES[q.type]}</span>}{[`Stage: ${q.stages.map((s) => STAGES[s]).join(", ")}`, q.origin === "private" && "Yours", q.hasAnswer && "Answer", q.hasDiagram && "Diagram", q.retired && "Retired"].filter(Boolean).join(" · ")}</small></a>{picker(q)}</li>)}</ul>
          </section>) : <Empty title="No questions match"><Button onClick={clearFilters}>Clear search and filters</Button></Empty>}
        </div>
      </> : selected ? <>
        <nav className="row between" aria-label="Question navigation">
          <Button onClick={() => back(selected.id)}>Back to questions</Button>
          {index >= 0 && <div className="row"><Button disabled={index === 0} onClick={() => move(shown[index - 1]!.id)}>Previous</Button><span>{index + 1} of {shown.length}</span><Button disabled={index === shown.length - 1} onClick={() => move(shown[index + 1]!.id)}>Next</Button></div>}
        </nav>
        {picker(selected,true)}
        <QuestionWork key={JSON.stringify([selected.id, selected.prompt, selected.stages, selected.type, selected.topics, selected.retired])} id={selected.id} focusTitle onChanged={() => void questions.reload()}
          actions={selected.origin === "private" && <div className="row"><Button small onClick={() => { setChosenType(selected.type); setTypeError(""); changeDialog("type"); }}>{selected.type === "unclassified" ? "Choose type" : "Edit type"}</Button><Button small onClick={() => changeDialog("edit")}>Edit question</Button><ConfirmButton ask="This deletes the question with its answer, design steps, diagrams and practice history, and takes it out of every company and job, with their notes and practiced marks for it." onConfirm={() => act("delete", async () => { await api("DELETE", `/api/questions/${encodeURIComponent(selected.id)}`); await questions.reload(); go("/questions"); })}>Delete</ConfirmButton></div>}>
          <QuestionCompanies key={selected.id} question={selected} reload={() => questions.reload()} />
          <QuestionPrep key={`prep-${selected.id}`} question={selected} reload={() => questions.reload()} />
          {(selected.usedIn.length > 0 || selected.heldBy.length > 0 || selected.companies.length > 0) && <div><h3>Where it comes up</h3><ul className="plain">
            {selected.usedIn.map((use) => <li key={use.roundId}><a href={`#/position/${use.positionId}/practice/${use.roundId}/${encodeURIComponent(selected.id)}`}>{use.company} · {use.round}</a> <span className="muted">{use.title}</span></li>)}
            {selected.heldBy.map((h) => <li key={h.companyId}><a href={`#/companies/${h.companyId}`}>{h.company}</a> <span className="muted">{h.rounds.length ? h.rounds.map((r) => `${r.round} (${r.roles})`).join("; ") : "company questions, not in a round yet"}</span></li>)}
            {selected.companies.map((c) => <li key={c.name + c.stage}>{c.name} · {STAGES[c.stage]} · <a href={c.sourceUrl} target="_blank" rel="noreferrer">public source</a></li>)}
          </ul></div>}
        </QuestionWork>
      </> : <Empty title="Question not found"><Button onClick={() => back(questionId)}>Back to questions</Button></Empty>}
      {activeDialog === "add" && <Dialog title="Add a question" onClose={() => changeDialog(null)}><QuestionForm linkCompanies bankType={mixed || type === "unclassified" ? "" : type} stage={(stage || "") as Stage | ""} role={role || ANY_ROLE} onSaved={(question) => finishSave(question, renderedEpoch, questionId, "add")} /></Dialog>}
      {activeDialog === "edit" && selected && <EditQuestion id={selected.id} onClose={() => changeDialog(null)} onSaved={(question) => finishSave(question, renderedEpoch, questionId, "edit")} />}
      {activeDialog === "type" && selected && <Dialog title="Change question type" onClose={() => changeDialog(null)}><div className="stack"><p>{selected.prompt}</p><Select label="Question type" value={chosenType} onChange={(value) => setChosenType(value as QuestionType)} options={types} disabled={typeSaving} /><p className="muted">The ID, interview stages, links and saved work stay the same.</p>{typeError && <p className="failed" role="alert">{typeError}</p>}<Button tone="primary" disabled={typeSaving} onClick={async () => { if (typeSaving) return; const epoch = dialogEpoch.current; const from = route.current; setTypeSaving(true); setTypeError(""); try { const saved = await api<QuestionDetail>("PUT", `/api/questions/${encodeURIComponent(selected.id)}/type`, { type: chosenType }); await finishSave(saved, epoch, from, "type"); } catch (error) { if (dialogEpoch.current === epoch && route.current === from) setTypeError((error as Error).message); } finally { if (dialogEpoch.current === epoch) setTypeSaving(false); } }}>Save type</Button></div></Dialog>}
    </section>
  );
}

export function EditQuestion({ id, onSaved, onClose }: { id: string; onSaved: (question: QuestionDetail) => Promise<void>; onClose: () => void }) {
  const question = useApi<QuestionDetail>(`/api/questions/${encodeURIComponent(id)}`);
  return <Dialog title="Edit question" onClose={onClose}>{question.data && <QuestionForm existing={question.data} onSaved={onSaved} />}</Dialog>;
}

/** What removing a question from a company takes with it. The answer and diagram never go. */
export const REMOVE_LINK = (company: string) =>
  `This also deletes ${company}'s note and practiced mark for it and takes it out of ${company}'s rounds. The answer and diagram stay in the question bank.`;

/** A note and a practiced mark for each company or job that holds the question; each belongs to that company or job alone. */
function QuestionPrep({ question, reload }: { question: QuestionSummary; reload: () => Promise<void> }) {
  const { busy, act } = useAction();
  const id = encodeURIComponent(question.id);
  if (question.heldBy.length + question.usedIn.length === 0) return null;
  const toggle = (name: string, path: string, practiced: boolean) =>
    <Button small tone={practiced ? "plain" : "primary"} disabled={!!busy} aria-pressed={practiced} onClick={() => act(name, async () => { await api("PUT", path, { practiced: !practiced }); await reload(); })}>{practiced ? "✓ Practiced" : "Mark practiced"}</Button>;
  return (
    <div className="stack">
      <h3>Notes and practice</h3>
      <p className="muted small">Each company and job keeps its own note and practiced mark.</p>
      {question.heldBy.map((h) => (
        <details key={h.companyId} className="prep">
          <summary>{h.company}{h.practicedAt ? " · practiced" : ""}</summary>
          <div className="stack">
            {toggle(`co-${h.companyId}`, `/api/companies/${h.companyId}/questions/${id}/practiced`, !!h.practicedAt)}
            <AutosavedText label={`Note for ${h.company}`} rows={3} initial={h.note} path={`/api/companies/${h.companyId}/questions/${id}/note`} onSaved={() => void reload()} placeholder="What to adapt for this company" />
          </div>
        </details>
      ))}
      {[...Map.groupBy(question.usedIn, (u) => u.positionId)].map(([positionId, uses]) => (
        <details key={positionId} className="prep">
          <summary>{uses[0]!.company} · {uses[0]!.title}{uses.some((u) => u.practicedAt) ? " · practiced" : ""}</summary>
          <div className="stack">
            <AutosavedText label={`Note for ${uses[0]!.title} at ${uses[0]!.company}`} rows={3} initial={uses[0]!.note} path={`/api/positions/${positionId}/notes/${id}`} onSaved={() => void reload()} placeholder="What to adapt for this job" />
            {uses.map((u) => (
              <div key={u.roundId} className="row">
                <span>{u.round}</span>
                {toggle(`job-${u.roundId}`, `/api/rounds/${u.roundId}/questions/${id}/practiced`, !!u.practicedAt)}
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

/** The companies that hold a question, with a way to change them. Three names and a count until opened. */
function QuestionCompanies({ question, reload }: { question: QuestionSummary; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<Picked[]>([]);
  const [error, setError] = useState("");
  const { busy, act } = useAction();
  const held = question.heldBy;
  const shown = open ? held : held.slice(0, 3);
  const path = (companyId: string) => `/api/companies/${companyId}/questions/${encodeURIComponent(question.id)}`;
  const link = () => act("add", async () => {
    setError("");
    try {
      const resolved = await resolvePicked(adding);
      setAdding(adding.map((c, i) => ({ id: resolved[i]!, name: c.name })));
      for (const id of resolved) await api("PUT", path(id));
      setAdding([]);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      // Links that went through show at once, whether or not a later one failed.
      await reload();
    }
  });
  return (
    <div className="stack">
      <h3>Companies</h3>
      {held.length === 0 ? <p className="muted">No company holds this question yet.</p> : (
        <ul className="plain" aria-label="Companies that hold this question">
          {shown.map((h) => (
            <li key={h.companyId} className="row">
              <a href={`#/companies/${h.companyId}`}>{h.company}</a>
              <ConfirmButton ask={REMOVE_LINK(h.company)} disabled={!!busy} onConfirm={() => act("remove", async () => { await api("DELETE", path(h.companyId)); forgetNotes(path(h.companyId)); await reload(); })}>Remove from {h.company}</ConfirmButton>
            </li>
          ))}
        </ul>
      )}
      {held.length > 3 && <Button small onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Show fewer" : `${held.slice(0, 3).map((h) => h.company).join(", ")} and ${held.length - 3} more`}</Button>}
      <CompanyPicker label="Add companies" value={adding} onChange={setAdding} disabled={!!busy} />
      {error && <p className="failed" role="alert">{error} Links that were made are shown above; press Link again to finish the rest.</p>}
      <Button small disabled={!!busy || adding.length === 0} onClick={link}>Link to {adding.length || ""} {adding.length === 1 ? "company" : "companies"}</Button>
    </div>
  );
}
