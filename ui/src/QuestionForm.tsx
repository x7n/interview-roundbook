import { useRef, useState } from "react";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import { BEHAVIORAL_CATEGORIES, ANY_ROLE, QUESTION_TYPES, STAGES, type QuestionDetail, type QuestionType, type Stage } from "../../shared/types.ts";
import { api } from "./api.ts";
import { CompanyPicker, resolvePicked, type Picked } from "./CompanyPicker.tsx";
import { Button, Field, Select } from "./ui.tsx";

const STAGE_OPTIONS = Object.entries(STAGES) as [Stage, string][];

export function QuestionForm({ existing, stage = "behavioral", role = ANY_ROLE, linkCompanies, bankType, onSaved }: {
  existing?: QuestionDetail; stage?: Stage | ""; role?: string; bankType?: QuestionType | ""; /** Offer to link the new question to companies. */ linkCompanies?: boolean;
  onSaved: (question: QuestionDetail) => void | Promise<void>;
}) {
  const [prompt, setPrompt] = useState(existing?.prompt ?? "");
  const [chosenStage, setStage] = useState<string>(existing?.stages[0] ?? stage);
  const [chosenType, setType] = useState<string>(existing?.type ?? bankType ?? "");
  const behavioral = (existing || bankType !== undefined ? chosenType : chosenStage) === "behavioral";
  const [category, setCategory] = useState<string>(existing?.category ?? "");
  const [chosenRole, setRole] = useState(existing?.roles[0] ?? role);
  const [topics, setTopics] = useState(existing?.topics.join(", ") ?? "");
  const [companies, setCompanies] = useState<Picked[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // A question saved before a later step failed is kept, so pressing Add again finishes the work instead of adding a second question.
  const saved = useRef<QuestionDetail | null>(null);
  const [lock, setLock] = useState(false);
  const linked = useRef(new Set<string>());
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const roles = [...new Set([ANY_ROLE, chosenRole, ...ROLE_FAMILIES])];
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (bankType !== undefined && (!chosenType || !chosenStage)) throw new Error(!chosenType ? "Choose a question type." : "Choose an interview stage.");
      const input = { prompt, ...(behavioral && category !== (existing?.category ?? "") ? {category: category || null} : {}), stages: existing?.stages[0] === chosenStage ? existing.stages : [chosenStage],
        roles: existing?.roles[0] === chosenRole ? existing.roles : [chosenRole],
        topics: existing?.topics.join(", ") === topics ? existing.topics : topics.split(","), ...(bankType === undefined ? {} : { type: chosenType }) };
      if (existing) saved.current = await api<QuestionDetail>("PUT", `/api/questions/${existing.id}`, input);
      else if (!saved.current) {
        saved.current = await api<QuestionDetail>("POST", "/api/questions", input);
        // From here the words, stage, role and topics are the saved ones; a retry finishes the links and nothing else.
        setLock(true);
      }
      if (linkCompanies && !existing) {
        const resolved = await resolvePicked(companies);
        // Names created above now have ids, so a retry links the same companies instead of creating them again.
        setCompanies(companies.map((c, i) => ({ id: resolved[i]!, name: c.name })));
        for (const companyId of resolved) {
          if (linked.current.has(companyId)) continue;
          await api("PUT", `/api/companies/${companyId}/questions/${encodeURIComponent(saved.current.id)}`);
          linked.current.add(companyId);
          setLinkedIds([...linked.current]);
        }
      }
      await onSaved(saved.current);
    } catch (failure) {
      setError(`${(failure as Error).message}${saved.current && !existing ? " The question is saved as written; press Add question again to link the rest." : ""}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={(event) => { event.preventDefault(); void save(); }}>
      <fieldset className="stack bare" disabled={busy}>
      <Field label="Question">{(id) => <textarea id={id} rows={3} value={prompt} required autoFocus disabled={lock} onChange={(event) => setPrompt(event.target.value)} />}</Field>
      {bankType !== undefined && <Select label="Question type" value={chosenType} onChange={setType} options={[["", "Choose a type"], ...Object.entries(QUESTION_TYPES).filter(([key]) => key !== "unclassified")] as [string, string][]} disabled={lock} />}
      {behavioral && <Select label="Primary category" value={category} onChange={setCategory} options={[["","Uncategorized"], ...BEHAVIORAL_CATEGORIES]} disabled={lock} />}
      <div className="grid-2">
        <Select label="Interview stage" value={chosenStage} onChange={setStage} options={bankType !== undefined ? [["", "Choose a stage"], ...STAGE_OPTIONS] : STAGE_OPTIONS} disabled={lock} />
        <Select label="Role" value={chosenRole} onChange={setRole} options={roles} disabled={lock} />
      </div>
      {linkCompanies && !existing && <CompanyPicker value={companies} onChange={setCompanies} label="Companies that ask it" locked={linkedIds} disabled={busy} />}
      <Field label="Topics" hint="Separate topics with commas.">{(id) => <input id={id} value={topics} disabled={lock} onChange={(event) => setTopics(event.target.value)} />}</Field>
      </fieldset>
      {error && <p className="failed" role="alert">{error}</p>}
      <div className="row">
        <Button tone="primary" type="submit" disabled={busy}>{existing ? "Save question" : "Add question"}</Button>
        <span className="muted small">Questions you add stay on this computer and are never published.</span>
      </div>
    </form>
  );
}
