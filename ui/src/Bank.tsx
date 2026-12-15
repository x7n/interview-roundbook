import { useMemo, useState } from "react";
import { ANY_ROLE, STAGES, type QuestionDetail, type QuestionSummary, type Stage } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { CompanyPicker, resolvePicked, type Picked } from "./CompanyPicker.tsx";
import { QuestionForm } from "./QuestionForm.tsx";
import { QuestionWork } from "./QuestionWork.tsx";
import { Button, ConfirmButton, Dialog, Empty, Failed, Field, Segmented, Select, useAction, useNotify } from "./ui.tsx";

const ALL = "";
const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));

export function Bank({ questionId, go }: { questionId: string | undefined; go: (path: string) => void }) {
  const questions = useApi<QuestionSummary[]>("/api/questions");
  const [text, setText] = useState("");
  const [role, setRole] = useState(ALL);
  const [company, setCompany] = useState(ALL);
  const [stage, setStage] = useState(ALL);
  const [origin, setOrigin] = useState<"all" | "catalog" | "private">("all");
  const [dialog, setDialog] = useState<"add" | "edit" | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const all = questions.data ?? [];
  const companiesOf = (q: QuestionSummary) => [...q.usedIn.map((use) => use.company), ...q.companies.map((c) => c.name), ...q.heldBy.map((h) => h.company)];
  const choices = useMemo(() => ({
    roles: unique(all.flatMap((q) => q.roles).filter((name) => name !== ANY_ROLE)),
    companies: unique(all.flatMap(companiesOf)),
  }), [all]);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((q) =>
    (origin === "all" || q.origin === origin) &&
    (!role || q.roles.includes(role) || q.roles.includes(ANY_ROLE)) &&
    (!company || companiesOf(q).includes(company)) &&
    (!stage || q.stages.includes(stage as Stage)) &&
    words.every((word) => `${q.prompt} ${q.topics.join(" ")}`.toLowerCase().includes(word)));
  const selected = all.find((q) => q.id === questionId) ?? shown[0];
  if (questions.error) return <Failed message={questions.error} />;
  if (!questions.data) return null;
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Question bank</h1>
          <p>Catalog questions are public and shared. Your answers, diagrams and own questions stay on this computer.</p>
        </div>
        <div className="row">
          <Button tone="primary" onClick={() => setDialog("add")}>Add a question</Button>
          <Button disabled={!!busy} onClick={() => act("refresh", async () => {
            const { updated, added, retired, version } = await api("POST", "/api/catalog/refresh");
            await questions.reload();
            notify(updated ? `Catalog version ${version}: ${added} added, ${retired} retired. Your answers are unchanged.` : `The catalog is up to date (version ${version}).`);
          })}>{busy === "refresh" ? "Checking…" : "Check for new questions"}</Button>
        </div>
      </header>
      <div className="filters">
        <Field label="Search" className="grow">{(id) => <input id={id} type="search" value={text} onChange={(event) => setText(event.target.value)} />}</Field>
        <Select label="Company" value={company} onChange={setCompany} options={[[ALL, "All companies"], ...choices.companies]} />
        <Select label="Role" value={role} onChange={setRole} options={[[ALL, "All roles"], ...choices.roles]} />
        <Select label="Interview stage" value={stage} onChange={setStage} options={[[ALL, "Any stage"], ...Object.entries(STAGES)] as [string, string][]} />
        <Segmented label="Origin" value={origin} onChange={setOrigin} options={[["all", "All"], ["catalog", "Catalog"], ["private", "Yours"]]} />
      </div>
      <div className="practice">
        <div className="question-list">
          <p className="muted" role="status">{shown.length} {shown.length === 1 ? "question" : "questions"}</p>
          <ul>
            {shown.map((q) => (
              <li key={q.id}>
                <a href={`#/questions/${encodeURIComponent(q.id)}`} aria-current={q === selected ? "true" : undefined}>
                  <span>{q.prompt}</span>
                  <small>{[q.stages.map((s) => STAGES[s]).join(", "), q.origin === "private" && "Yours", q.hasAnswer && "Answer", q.hasDiagram && "Diagram", q.retired && "Retired"].filter(Boolean).join(" · ")}</small>
                </a>
              </li>
            ))}
          </ul>
        </div>
        {selected ? (
          <QuestionWork
            key={selected.id} id={selected.id} onChanged={() => void questions.reload()}
            actions={selected.origin === "private" && (
              <div className="row">
                <Button small onClick={() => setDialog("edit")}>Edit</Button>
                <ConfirmButton ask="This deletes its answer and diagram." onConfirm={() => act("delete", async () => { await api("DELETE", `/api/questions/${encodeURIComponent(selected.id)}`); await questions.reload(); go("/questions"); })}>Delete</ConfirmButton>
              </div>
            )}
          >
            <QuestionCompanies key={selected.id} question={selected} reload={() => questions.reload()} />
            {(selected.usedIn.length > 0 || selected.companies.length > 0) && (
              <div>
                <h3>Where it comes up</h3>
                <ul className="plain">
                  {selected.usedIn.map((use) => <li key={use.roundId}><a href={`#/position/${use.positionId}/practice/${use.roundId}/${encodeURIComponent(selected.id)}`}>{use.company} · {use.round}</a> <span className="muted">{use.title}</span></li>)}
                  {selected.companies.map((c) => <li key={c.name + c.stage}>{c.name} · {STAGES[c.stage]} · <a href={c.sourceUrl} target="_blank" rel="noreferrer">public source</a></li>)}
                </ul>
              </div>
            )}
          </QuestionWork>
        ) : (
          <Empty title="No questions match"><Button onClick={() => { setText(""); setRole(ALL); setCompany(ALL); setStage(ALL); setOrigin("all"); }}>Clear filters</Button></Empty>
        )}
      </div>
      {dialog === "add" && (
        <Dialog title="Add a question" onClose={() => setDialog(null)}>
          <QuestionForm linkCompanies stage={(stage || "behavioral") as Stage} role={role || ANY_ROLE} onSaved={async (question) => { await questions.reload(); setDialog(null); go(`/questions/${encodeURIComponent(question.id)}`); }} />
        </Dialog>
      )}
      {dialog === "edit" && selected && <EditQuestion id={selected.id} onClose={() => setDialog(null)} onSaved={async () => { await questions.reload(); setDialog(null); notify("Question saved."); }} />}
    </section>
  );
}

function EditQuestion({ id, onSaved, onClose }: { id: string; onSaved: () => Promise<void>; onClose: () => void }) {
  const question = useApi<QuestionDetail>(`/api/questions/${encodeURIComponent(id)}`);
  return <Dialog title="Edit question" onClose={onClose}>{question.data && <QuestionForm existing={question.data} onSaved={() => void onSaved()} />}</Dialog>;
}

/** The companies that hold a question, with a way to change them. Three names and a count until opened. */
function QuestionCompanies({ question, reload }: { question: QuestionSummary; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<Picked[]>([]);
  const { busy, act } = useAction();
  const held = question.heldBy;
  const shown = open ? held : held.slice(0, 3);
  const path = (companyId: string) => `/api/companies/${companyId}/questions/${encodeURIComponent(question.id)}`;
  return (
    <div className="stack">
      <h3>Companies</h3>
      {held.length === 0 ? <p className="muted">No company holds this question yet.</p> : (
        <ul className="plain" aria-label="Companies that hold this question">
          {shown.map((h) => (
            <li key={h.companyId} className="row">
              <a href={`#/companies/${h.companyId}`}>{h.company}</a>
              <Button tone="quiet" small disabled={!!busy} aria-label={`Remove ${h.company}`} onClick={() => act("remove", async () => { await api("DELETE", path(h.companyId)); await reload(); })}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
      {held.length > 3 && <Button small onClick={() => setOpen(!open)} aria-expanded={open}>{open ? "Show fewer" : `${held.slice(0, 3).map((h) => h.company).join(", ")} and ${held.length - 3} more`}</Button>}
      <CompanyPicker label="Add companies" value={adding} onChange={setAdding} />
      <Button small disabled={!!busy || adding.length === 0} onClick={() => act("add", async () => {
        for (const id of await resolvePicked(adding)) await api("PUT", path(id));
        setAdding([]);
        await reload();
      })}>Link to {adding.length || ""} {adding.length === 1 ? "company" : "companies"}</Button>
    </div>
  );
}
