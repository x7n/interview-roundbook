import { useState } from "react";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import { ANY_ROLE, STAGES, type QuestionDetail, type Stage } from "../../shared/types.ts";
import { api } from "./api.ts";
import { Button, Field, Select, useAction } from "./ui.tsx";

const STAGE_OPTIONS = Object.entries(STAGES) as [Stage, string][];

export function QuestionForm({ existing, stage = "behavioral", role = ANY_ROLE, onSaved }: {
  existing?: QuestionDetail; stage?: Stage; role?: string; onSaved: (question: QuestionDetail) => void;
}) {
  const [prompt, setPrompt] = useState(existing?.prompt ?? "");
  const [chosenStage, setStage] = useState<string>(existing?.stages[0] ?? stage);
  const [chosenRole, setRole] = useState(existing?.roles[0] ?? role);
  const [topics, setTopics] = useState(existing?.topics.join(", ") ?? "");
  const { busy, act } = useAction();
  const roles = [...new Set([ANY_ROLE, chosenRole, ...ROLE_FAMILIES])];
  const save = () =>
    act("save", async () => {
      const input = { prompt, stages: [chosenStage], roles: [chosenRole], topics: topics.split(",") };
      onSaved(existing ? await api("PUT", `/api/questions/${existing.id}`, input) : await api("POST", "/api/questions", input));
    });
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <Field label="Question">{(id) => <textarea id={id} rows={3} value={prompt} required autoFocus onChange={(event) => setPrompt(event.target.value)} />}</Field>
      <div className="grid-2">
        <Select label="Interview stage" value={chosenStage} onChange={setStage} options={STAGE_OPTIONS} />
        <Select label="Role" value={chosenRole} onChange={setRole} options={roles} />
      </div>
      <Field label="Topics" hint="Separate topics with commas.">{(id) => <input id={id} value={topics} onChange={(event) => setTopics(event.target.value)} />}</Field>
      <div className="row">
        <Button tone="primary" type="submit" disabled={!!busy}>{existing ? "Save question" : "Add question"}</Button>
        <span className="muted small">Questions you add stay on this computer and are never published.</span>
      </div>
    </form>
  );
}
