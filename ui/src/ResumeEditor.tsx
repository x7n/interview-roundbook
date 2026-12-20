import { useEffect, useState } from "react";
import type { AiStatus, Prompt, SuggestedEdit } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { Button, Dialog, Empty, Field, ResumeSheet, Select, useAction, useNotify } from "./ui.tsx";

/** Unsaved text survives moving between screens, until it is saved as a version or discarded. */
const drafts = new Map<string, string>();

/** The draft as it stands now, whichever screen holds it. */
export const peekDraft = (key: string): string | undefined => drafts.get(key);

/** Every screen showing a draft redraws when any of them changes it, so a late answer reaches the editor that is open now. */
const watchers = new Set<() => void>();

export function useDraft(key: string, saved: string) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const watcher = () => redraw((n) => n + 1);
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  }, []);
  const value = drafts.get(key) ?? saved;
  const set = (next: string) => {
    if (next === saved) drafts.delete(key);
    else drafts.set(key, next);
    watchers.forEach((watcher) => watcher());
  };
  const dirty = value !== saved;
  useEffect(() => {
    if (!dirty) return;
    const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", leaving);
    return () => window.removeEventListener("beforeunload", leaving);
  }, [dirty]);
  return { value, set, dirty, clear: () => set(saved) };
}

export function ResumeEditor({ draftKey, saved, saveLabel, notePlaceholder, positionId, alwaysSavable, onSave }: {
  draftKey: string; saved: string; saveLabel: string; notePlaceholder: string; positionId?: string;
  /** A tailored version may repeat the general text unchanged, as a deliberate choice. */
  alwaysSavable?: boolean;
  onSave: (body: string, note: string) => Promise<void>;
}) {
  const draft = useDraft(draftKey, saved);
  const [note, setNote] = useState("");
  const [assist, setAssist] = useState(false);
  const { busy, act } = useAction();
  const save = () =>
    act("save", async () => {
      await onSave(draft.value, note);
      draft.clear();
    });
  return (
    <div className="editor">
      <div className="editor-text">
        <div className="row between">
          <p className="hint"># name, ## section, ### title | dates, - bullet, **bold**</p>
          <Button small onClick={() => setAssist(true)}>Suggest edits with the local model</Button>
        </div>
        <Field label="Résumé text">{(id) => <textarea id={id} className="mono" spellCheck readOnly={busy === "save"} value={draft.value} onChange={(event) => draft.set(event.target.value)} />}</Field>
        <div className="save-bar">
          <Field label="What changed" className="grow">{(id) => <input id={id} value={note} placeholder={notePlaceholder} onChange={(event) => setNote(event.target.value)} />}</Field>
          <Button tone="primary" disabled={!!busy || (!draft.dirty && !alwaysSavable)} onClick={save}>{busy === "save" ? "Saving…" : saveLabel}</Button>
          {draft.dirty && <Button tone="quiet" onClick={draft.clear}>Discard edits</Button>}
        </div>
      </div>
      <ResumeSheet body={draft.value} />
      {assist && <Assistant resume={draft.value} positionId={positionId} onAccept={(edit) => draft.set(draft.value.replace(edit.find, () => edit.replace))} onClose={() => setAssist(false)} />}
    </div>
  );
}

export function Assistant({ resume, positionId, onAccept, onClose }: {
  resume: string; positionId: string | undefined; onAccept: (edit: SuggestedEdit) => void; onClose: () => void;
}) {
  const [result, setResult] = useState<{ model: string; edits: SuggestedEdit[]; dropped: number } | null>(null);
  const [decided, setDecided] = useState<Record<number, "accepted" | "skipped">>({});
  const instruction = useInstruction("edit");
  const ai = useApi<AiStatus>("/api/ai");
  const { busy, act } = useAction();
  return (
    <Dialog title="Suggest edits" onClose={onClose} wide>
      <div className="stack">
        {instruction.fields}
        <LocalModelNeeded status={ai.data} />
        <div className="row">
          <Button
            tone="primary" disabled={!!busy || ai.data?.state !== "ready" || !instruction.text.trim()}
            onClick={() => act("ask", async () => {
              setResult(await api("POST", "/api/ai/edits", { resume, instruction: instruction.text, positionId }));
              setDecided({});
            })}
          >{busy ? "Reading on this computer…" : "Suggest edits"}</Button>
          {busy && <span className="muted small">A local model can take a few minutes.</span>}
        </div>
        {result && result.edits.length === 0 && <Empty title="No usable edits"><p>The model suggested nothing that matches a passage in your résumé. Try a narrower instruction.</p></Empty>}
        {result && result.edits.length > 0 && (
          <ul className="edits" aria-label="Suggested edits">
            {result.edits.map((edit, index) => {
              // Accepting one edit can change the passage another one quotes.
              const gone = !decided[index] && !resume.includes(edit.find);
              return (
                <li key={index}>
                  <p className="edit-before">{edit.find}</p>
                  <p className="edit-after">{edit.replace || "(removed)"}</p>
                  <p className="muted small">{edit.reason}</p>
                  {edit.unsupported.length > 0 && <p className="warning">Not in your résumé: {edit.unsupported.join(", ")}. Accept only if it is true.</p>}
                  <div className="row">
                    {decided[index] ? <span className="muted">{decided[index] === "accepted" ? "✓ Accepted" : "Skipped"}</span> : gone ? <span className="muted">An accepted edit already changed this passage.</span> : (
                      <>
                        <Button small onClick={() => { onAccept(edit); setDecided({ ...decided, [index]: "accepted" }); }}>Accept</Button>
                        <Button small tone="quiet" onClick={() => setDecided({ ...decided, [index]: "skipped" })}>Skip</Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {result && result.dropped > 0 && <p className="muted small">Left out {result.dropped} that did not quote your résumé exactly.</p>}
      </div>
    </Dialog>
  );
}

/** A saved prompt to start from, editable before it is used, and savable for next time. */
export function useInstruction(kind: Prompt["kind"]) {
  const prompts = useApi<Prompt[]>("/api/prompts");
  const choices = (prompts.data ?? []).filter((prompt) => prompt.kind === kind);
  const [chosen, setChosen] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const [name, setName] = useState("");
  const { busy, act } = useAction();
  const notify = useNotify();
  const start = choices.find((prompt) => prompt.id === chosen) ?? choices[0];
  const text = typed ?? start?.body ?? "";
  const changed = text.trim() !== "" && !choices.some((prompt) => prompt.body === text.trim());
  const fields = (
    <>
      {choices.length > 0 && (
        <Select label="Saved prompt" value={start?.id ?? ""} onChange={(id) => { setChosen(id); setTyped(null); }} options={choices.map((prompt) => [prompt.id, prompt.name] as [string, string])} />
      )}
      <Field label={kind === "edit" ? "What the edits should do" : "How to judge"}>{(id) => <textarea id={id} rows={4} value={text} onChange={(event) => setTyped(event.target.value)} />}</Field>
      {changed && (
        <div className="save-bar">
          <Field label="Save this prompt as" className="grow">{(id) => <input id={id} value={name} onChange={(event) => setName(event.target.value)} />}</Field>
          <Button small disabled={!!busy || !name.trim()} onClick={() => act("prompt", async () => {
            const { id } = await api("POST", "/api/prompts", { kind, name, body: text });
            await prompts.reload();
            setChosen(id);
            setTyped(null);
            setName("");
            notify("Prompt saved.");
          })}>Save prompt</Button>
        </div>
      )}
    </>
  );
  return { text, fields };
}

export function LocalModelNeeded({ status }: { status: AiStatus | null }) {
  if (!status) return null;
  if (status.state === "ready") return <p className="muted small">Runs on this computer with {status.model}. Nothing is sent anywhere else.</p>;
  return (
    <p className="note">
      <b>Local model required.</b> {status.state === "not-running" ? "Install or start Ollama on this computer, then reopen this tool." : <>Download a local model, for example with <code>ollama pull {status.recommended}</code>, then reopen this tool.</>} Everything else works without one.
    </p>
  );
}
