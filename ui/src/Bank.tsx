import { useMemo, useState } from "react";
import { ANY_ROLE, STAGES, type QuestionDetail, type QuestionSummary, type Stage } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { CompanyPicker, resolvePicked, type Picked } from "./CompanyPicker.tsx";
import { QuestionForm } from "./QuestionForm.tsx";
import { AutosavedText, forgetNotes, QuestionWork } from "./QuestionWork.tsx";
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
            // An edit or a catalog update can change which editors the question has, so it then loads afresh.
            key={JSON.stringify([selected.id, selected.prompt, selected.stages, selected.topics, selected.retired])} id={selected.id} onChanged={() => void questions.reload()}
            actions={selected.origin === "private" && (
              <div className="row">
                <Button small onClick={() => setDialog("edit")}>Edit</Button>
                <ConfirmButton ask="This deletes the question with its answer, design steps, diagrams and practice history, and takes it out of every company and job, with their notes and practiced marks for it." onConfirm={() => act("delete", async () => { await api("DELETE", `/api/questions/${encodeURIComponent(selected.id)}`); await questions.reload(); go("/questions"); })}>Delete</ConfirmButton>
              </div>
            )}
          >
            <QuestionCompanies key={selected.id} question={selected} reload={() => questions.reload()} />
            <QuestionPrep key={`prep-${selected.id}`} question={selected} reload={() => questions.reload()} />
            {(selected.usedIn.length > 0 || selected.heldBy.length > 0 || selected.companies.length > 0) && (
              <div>
                <h3>Where it comes up</h3>
                <ul className="plain">
                  {selected.usedIn.map((use) => <li key={use.roundId}><a href={`#/position/${use.positionId}/practice/${use.roundId}/${encodeURIComponent(selected.id)}`}>{use.company} · {use.round}</a> <span className="muted">{use.title}</span></li>)}
                  {selected.heldBy.map((h) => (
                    <li key={h.companyId}>
                      <a href={`#/companies/${h.companyId}`}>{h.company}</a>{" "}
                      <span className="muted">{h.rounds.length ? h.rounds.map((r) => `${r.round} (${r.roles})`).join("; ") : "company questions, not in a round yet"}</span>
                    </li>
                  ))}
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
