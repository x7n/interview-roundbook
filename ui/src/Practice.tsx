import { useState } from "react";
import { STAGES, type CompanyDetail, type PositionDetail, type QuestionSummary, type Round, type Stage } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { QuestionForm } from "./QuestionForm.tsx";
import { AutosavedText, QuestionWork } from "./QuestionWork.tsx";
import { Button, ConfirmButton, Dialog, Empty, Field, ORIGIN, Segmented, Select, useAction, useNotify } from "./ui.tsx";

type SetPosition = (position: PositionDetail) => void;

export function Practice({ position, set, reload, roundId, questionId, go }: {
  position: PositionDetail; set: SetPosition; reload: () => Promise<void>; roundId: string | undefined; questionId: string | undefined; go: (path: string) => void;
}) {
  const [dialog, setDialog] = useState<"add-round" | "edit-round" | "add-question" | null>(null);
  const companyPage = useApi<CompanyDetail>(`/api/companies/${position.companyId}`);
  const [replaceAsk, setReplaceAsk] = useState<{ message: string; confirm: string } | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const round = position.rounds.find((r) => r.id === roundId) ?? position.rounds[0];
  const question = round?.questions.find((q) => q.id === questionId) ?? round?.questions[0];
  const at = `/position/${position.id}/practice`;
  const index = round ? position.rounds.indexOf(round) : -1;

  const reuse = (confirm?: string) =>
    act("process", async () => {
      try {
        await api("POST", `/api/positions/${position.id}/process`, confirm ? { confirm } : undefined);
      } catch (error) {
        // The company already has prepared rounds here. The code sent back ties a Replace to exactly what was shown;
        // if anything changed since, the refusal comes again with a new message and code.
        const { status, confirm: code } = error as { status?: number; confirm?: string };
        if (confirm && status === 409) {
          // The person confirmed something that has changed since: show the job as it is now and ask them to start again.
          setReplaceAsk(null);
          await reload();
          notify("The rounds changed since you were asked. Review them, then press Reuse again.");
          return;
        }
        if (status !== 409 || !code) throw error;
        setReplaceAsk({ message: (error as Error).message, confirm: code });
        return;
      }
      setReplaceAsk(null);
      notify(`New ${position.role} openings at ${position.company} will start from these rounds.`);
    });

  const move = (by: -1 | 1) =>
    act("move", async () => {
      const ids = position.rounds.map((r) => r.id);
      [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
      set(await api("PUT", `/api/positions/${position.id}/rounds/order`, { ids }));
      go(`${at}/${round!.id}`);
    });

  return (
    <section className="stack-lg">
      <div className="rounds-bar">
        <ol className="rounds" aria-label="Interview rounds">
          {position.rounds.map((r, i) => {
            const practiced = r.questions.filter((q) => q.practicedAt).length;
            return (
              <li key={r.id}>
                <a href={`#${at}/${r.id}`} aria-current={r === round ? "step" : undefined}>
                  <span>{i + 1}. {r.name}</span>
                  <small>{STAGES[r.stage]} · {practiced}/{r.questions.length}</small>
                </a>
              </li>
            );
          })}
        </ol>
        <Button small onClick={() => setDialog("add-round")}>Add round</Button>
      </div>

      {round ? (
        <>
          <div className="row between round-tools">
            <p className={`origin origin-${round.origin}`}>{ORIGIN[round.origin]}</p>
            <div className="row">
              {round.origin !== "own" && (
                <Button tone="quiet" small disabled={!!busy} onClick={() => act("confirm", async () => set(await api("PATCH", `/api/rounds/${round.id}`, {})))}>Confirm round</Button>
              )}
              <Button tone="quiet" small onClick={() => setDialog("edit-round")}>Edit round</Button>
              <Button tone="quiet" small disabled={!!busy || index === 0} onClick={() => move(-1)}>Move earlier</Button>
              <Button tone="quiet" small disabled={!!busy || index === position.rounds.length - 1} onClick={() => move(1)}>Move later</Button>
              <ConfirmButton
                ask="Your answers stay in the question bank." disabled={!!busy}
                onConfirm={() => act("remove", async () => { set(await api("DELETE", `/api/rounds/${round.id}`)); go(at); })}
              >Delete round</ConfirmButton>
              {replaceAsk === null ? (
                <Button
                  tone="quiet" small disabled={!!busy}
                  onClick={() => reuse()}
                >Reuse for {position.company}</Button>
              ) : (
                <span className="confirm" role="group" aria-label={replaceAsk.message}>
                  <span>{replaceAsk.message}</span>
                  <Button tone="danger" small autoFocus disabled={!!busy} onClick={() => reuse(replaceAsk.confirm)}>Replace</Button>
                  <Button tone="quiet" small onClick={() => setReplaceAsk(null)}>Keep</Button>
                </span>
              )}
            </div>
          </div>
          <div className="practice">
            <div className="question-list">
              <ul>
                {round.questions.map((q) => (
                  <li key={q.id}>
                    <a href={`#${at}/${round.id}/${encodeURIComponent(q.id)}`} aria-current={q === question ? "true" : undefined}>
                      <span>{q.prompt}</span>
                      <small>
                        {[q.practicedAt ? "✓ Practiced" : "", q.hasAnswer ? "Answer" : "", q.hasDiagram ? "Diagram" : "", q.origin === "private" ? "Yours" : ""].filter(Boolean).join(" · ") || "Not started"}
                      </small>
                    </a>
                  </li>
                ))}
              </ul>
              <Button small onClick={() => setDialog("add-question")}>Add a question</Button>
            </div>
            {question ? (
              <QuestionWork
                key={question.id} id={question.id} onChanged={() => void reload()}
                culture={{ company: position.company, text: companyPage.data?.culture ?? "" }}
                actions={
                  <Button
                    tone={question.practicedAt ? "plain" : "primary"} disabled={!!busy} aria-pressed={!!question.practicedAt}
                    onClick={() => act("practiced", async () => set(await api("PUT", `/api/rounds/${round.id}/questions/${encodeURIComponent(question.id)}/practiced`, { practiced: !question.practicedAt })))}
                  >{question.practicedAt ? "✓ Practiced" : "Mark practiced"}</Button>
                }
              >
                <AutosavedText
                  key={`${position.id}/${question.id}`} label={`Note for ${position.company}`} rows={3} initial={question.note}
                  path={`/api/positions/${position.id}/notes/${encodeURIComponent(question.id)}`} onSaved={() => void reload()}
                  hint="Only this position shows the note. The answer and diagram follow the question." placeholder="What to adapt for this company"
                />
                <div>
                  <ConfirmButton
                    ask="Its answer stays in the question bank." disabled={!!busy}
                    onConfirm={() => act("unlink", async () => { set(await api("DELETE", `/api/rounds/${round.id}/questions/${encodeURIComponent(question.id)}`)); go(`${at}/${round.id}`); })}
                  >Take out of this round</ConfirmButton>
                </div>
              </QuestionWork>
            ) : (
              <Empty title="No questions in this round"><p>Pick one from the bank or write your own.</p></Empty>
            )}
          </div>
        </>
      ) : (
        <Empty title="No interview rounds"><p>Add the first round to start collecting questions.</p></Empty>
      )}

      {dialog === "add-round" && <RoundDialog title="Add round" onClose={() => setDialog(null)} onSave={async (name, stage) => {
        const next = await api<PositionDetail>("POST", `/api/positions/${position.id}/rounds`, { name, stage });
        set(next);
        go(`${at}/${next.rounds.at(-1)!.id}`);
      }} />}
      {dialog === "edit-round" && round && <RoundDialog title="Edit round" round={round} onClose={() => setDialog(null)} onSave={async (name, stage) => {
        set(await api("PATCH", `/api/rounds/${round.id}`, { name, stage }));
      }} />}
      {dialog === "add-question" && round && (
        <QuestionPicker
          round={round} role={position.role} onClose={() => setDialog(null)}
          onPick={async (id) => {
            set(await api("PUT", `/api/rounds/${round.id}/questions/${encodeURIComponent(id)}`));
            setDialog(null);
            go(`${at}/${round.id}/${encodeURIComponent(id)}`);
          }}
        />
      )}
    </section>
  );
}

function RoundDialog({ title, round, onSave, onClose }: { title: string; round?: Round; onSave: (name: string, stage: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(round?.name ?? "");
  const [stage, setStage] = useState<string>(round?.stage ?? "screen");
  const { busy, act } = useAction();
  return (
    <Dialog title={title} onClose={onClose}>
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("save", async () => { await onSave(name, stage); onClose(); }); }}>
        <Field label="Name">{(id) => <input id={id} value={name} required autoFocus placeholder="Architecture review" onChange={(event) => setName(event.target.value)} />}</Field>
        <Select label="Kind of interview" value={stage} onChange={setStage} options={Object.entries(STAGES)} />
        {!round && <p className="hint">The round starts with matching questions from the bank. You can change them.</p>}
        <div><Button tone="primary" type="submit" disabled={!!busy}>{title}</Button></div>
      </form>
    </Dialog>
  );
}

function QuestionPicker({ round, role, onPick, onClose }: { round: Round; role: string; onPick: (id: string) => Promise<void>; onClose: () => void }) {
  const [mode, setMode] = useState<"bank" | "new">("bank");
  const [stage, setStage] = useState<string>(round.stage);
  const [text, setText] = useState("");
  const questions = useApi<QuestionSummary[]>("/api/questions");
  const { busy, act } = useAction();
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const used = new Set(round.questions.map((q) => q.id));
  const shown = (questions.data ?? []).filter(
    (q) => !used.has(q.id) && !q.retired && (!stage || q.stages.includes(stage as Stage)) &&
      words.every((word) => `${q.prompt} ${q.topics.join(" ")}`.toLowerCase().includes(word)),
  );
  return (
    <Dialog title={`Add a question to ${round.name}`} onClose={onClose} wide>
      <Segmented label="Where the question comes from" value={mode} onChange={setMode} options={[["bank", "From the bank"], ["new", "Write your own"]]} />
      {mode === "new" ? (
        <QuestionForm stage={round.stage} role={role} onSaved={(question) => act("pick", () => onPick(question.id))} />
      ) : (
        <div className="stack">
          <div className="filters">
            <Field label="Search" className="grow">{(id) => <input id={id} type="search" value={text} autoFocus onChange={(event) => setText(event.target.value)} />}</Field>
            <Select label="Interview stage" value={stage} onChange={setStage} options={[["", "Any stage"], ...Object.entries(STAGES)] as [string, string][]} />
          </div>
          <ul className="pick-list">
            {shown.map((q) => (
              <li key={q.id}>
                <div><p>{q.prompt}</p><small className="muted">{[q.roles.join(", "), q.topics.join(", "), q.hasAnswer ? "answered" : ""].filter(Boolean).join(" · ")}</small></div>
                <Button small disabled={!!busy} onClick={() => act("pick", () => onPick(q.id))}>Add</Button>
              </li>
            ))}
            {questions.data && shown.length === 0 && <li className="muted">No other question fits. Write your own instead.</li>}
          </ul>
        </div>
      )}
    </Dialog>
  );
}
