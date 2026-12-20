import { forgetNotes } from "./QuestionWork.tsx";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AgentAttempt, AgentStatus, Prompt, Workspace } from "../../shared/types.ts";
import { api, settleSaves, useApi } from "./api.ts";
import { Button, ConfirmButton, Field, useAction, useNotify } from "./ui.tsx";

export function WorkspacePage({ info, reload }: { info: Workspace | null; reload: () => Promise<void> }) {
  const [restored, setRestored] = useState(0);
  if (!info) return null;
  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Workspace</h1>
          <p>Everything you write is in one private folder on this computer.</p>
        </div>
      </header>
      <div className="settings">
        <section className="panel stack">
          <h2>Where your work is</h2>
          <dl>
            <dt>Profile</dt><dd>{info.profile}</dd>
            <dt>Folder</dt><dd className="mono">{info.dataDir}</dd>
            <dt>Catalog</dt><dd>Version {info.catalogVersion} · {info.catalogCount} public questions</dd>
            <dt>Your questions</dt><dd>{info.privateQuestions}</dd>
          </dl>
          <p className="muted small">Another profile has its own folder and sees none of this. {window.roundbookPersonal ? "Quit and reopen Interview Roundbook to choose or create another profile." : <>Start one with <code>npm start -- --profile name</code>.</>}</p>
        </section>
        <Backup onRestored={async () => { forgetNotes(); await reload(); setRestored(restored + 1); }} />
        <ConnectAgent key={`agent-${restored}`} />
        <Prompts key={`prompts-${restored}`} />
      </div>
    </section>
  );
}

function Backup({ onRestored }: { onRestored: () => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  return (
    <section className="panel stack">
      <h2>Backup</h2>
      <p>One file holds your résumés, sent PDFs, positions, answers, diagrams, scores and prompts. It is not encrypted, so keep it somewhere private.</p>
      <div><a className="btn btn-primary" href="/api/backup">Download a backup</a></div>
      <h3>Restore</h3>
      <p className="muted">This replaces everything in this profile. Your current work is saved first, and the result names the saved copy.</p>
      <Field label="Backup file">{(id) => <input id={id} type="file" accept=".roundbook-backup" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />}</Field>
      {file && (
        <div>
          <ConfirmButton
            ask={`Replace this profile with ${file.name}?`} disabled={!!busy}
            onConfirm={() => act("restore", async () => {
              await settleSaves();
              const { keptAs } = await api("POST", "/api/restore", file);
              await onRestored();
              setFile(null);
              notify(`Restored. Your earlier work is kept as ${keptAs}.`);
            })}
          >Restore</ConfirmButton>
        </div>
      )}
    </section>
  );
}

const GUIDANCE: Record<Exclude<AgentStatus["signIn"], "logged-in">, { tag: string; next: ReactNode }> = {
  "not-installed": { tag: "Not installed", next: <>Install the <a href="https://developers.openai.com/codex/cli" target="_blank" rel="noreferrer">Codex CLI</a>, then check again.</> },
  "not-logged-in": { tag: "Not logged in", next: <>Connect Codex opens OpenAI sign-in in your default browser.</> },
  "other-sign-in": { tag: "Not logged in with ChatGPT", next: <>Codex is using another sign-in. Choosing ChatGPT instead can change the CLI sign-in outside Roundbook.</> },
};

function ConnectAgent() {
  const agent = useApi<AgentStatus>("/api/agent");
  const attempts = useApi<{ attempt: AgentAttempt | null }>("/api/agent/attempt");
  const { busy, act } = useAction();
  const [watchError, setWatchError] = useState("");
  const revision = useRef(0);
  const status = agent.data;
  const attempt = attempts.data?.attempt;
  const active = attempt && ["checking", "waiting", "testing"].includes(attempt.state);
  const connected = status?.added && status.signIn === "logged-in";

  useEffect(() => {
    if (!active || !attempt) return;
    let alive = true;
    let timer: number;
    const poll = async () => {
      const ticket = revision.current;
      try {
        const next = await api<AgentAttempt>("GET", `/api/agent/attempt/${attempt.id}`);
        if (!alive) return;
        if (ticket !== revision.current) { timer = window.setTimeout(poll, 400); return; }
        setWatchError("");
        if (["connected", "failed", "cancelled"].includes(next.state)) {
          await agent.reload();
          if (alive && ticket === revision.current) attempts.set({ attempt: next });
          else if (alive) timer = window.setTimeout(poll, 400);
          return;
        }
        attempts.set({ attempt: next });
      } catch (error) {
        if (alive && ticket === revision.current) setWatchError((error as Error).message);
      }
      if (alive) timer = window.setTimeout(poll, 400);
    };
    timer = window.setTimeout(poll, 400);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [attempt?.id, attempt?.state, active, agent.reload, attempts.set]);

  return (
    <section className="panel stack" aria-labelledby="connect-agent">
      <h2 id="connect-agent">Connect agent</h2>
      <p>Optional. Use the Codex CLI on this computer with your ChatGPT subscription. Roundbook never reads or stores its sign-in.</p>
      <h3>Codex</h3>
      {agent.error && <p role="alert">{agent.error}</p>}
      {attempts.error && <p role="alert">{attempts.error}</p>}
      {watchError && <p role="alert">{watchError}</p>}
      {!status ? !agent.error && <p className="muted">Checking Codex…</p> : (
        <>
          <p className="row">
            <span className={`tag ${connected ? "tag-lit" : ""}`}>{status.signIn !== "logged-in" ? GUIDANCE[status.signIn].tag : connected ? "Connected" : "Not connected"}</span>
          </p>
          {!active && status.signIn !== "logged-in" && <p>{GUIDANCE[status.signIn].next}</p>}
          {!active && !connected && status.signIn !== "not-installed" && <p className="muted small">Connecting sends one short test message through your plan, with none of your work in it.</p>}
          {attempt?.state === "checking" && <p role="status">Checking Codex…</p>}
          {attempt?.state === "waiting" && <p role="status">Finish signing in in your browser.</p>}
          {attempt?.state === "testing" && <p role="status">Testing the connection…</p>}
          {attempt?.state === "failed" && <p role="alert">{attempt.error}</p>}
          {attempt?.state === "cancelled" && <p>No new connection was added. Codex may still be signed in if sign-in finished.</p>}
          <div className="row">
            {active ? <Button disabled={!!busy} onClick={() => act("cancel", async () => {
              revision.current += 1;
              const next = await api<AgentAttempt>("DELETE", `/api/agent/attempt/${attempt.id}`);
              revision.current += 1;
              await agent.reload();
              attempts.set({ attempt: next });
            })}>Cancel</Button> : !connected && status.signIn !== "not-installed" && (
              <Button tone="primary" disabled={!!busy || !attempts.ready} onClick={() => act("connect", async () => {
                revision.current += 1;
                const next = await api<AgentAttempt>("POST", "/api/agent/attempt", { switchSignIn: status.signIn === "other-sign-in" });
                revision.current += 1;
                attempts.set({ attempt: next });
              })}>{status.signIn === "other-sign-in" ? "Sign in with ChatGPT instead" : attempt?.state === "failed" && status.signIn === "logged-in" ? "Retry connection" : "Connect Codex"}</Button>
            )}
            {!connected && !active && <Button disabled={!!busy} onClick={() => act("check", async () => { await agent.reload(); await attempts.reload(); })}>Check again</Button>}
            {status.added && <Button disabled={!!busy} onClick={() => act("disconnect", async () => {
              revision.current += 1;
              const next = await api<AgentStatus>("DELETE", "/api/agent");
              revision.current += 1;
              agent.set(next);
              attempts.set({ attempt: null });
            })}>Disconnect</Button>}
          </div>
          {status.added && <p className="muted small">Disconnect removes Codex from this workspace only. You stay logged in to the Codex CLI.</p>}
        </>
      )}
    </section>
  );
}

function Prompts() {
  const prompts = useApi<Prompt[]>("/api/prompts");
  const { act } = useAction();
  return (
    <section className="panel stack">
      <h2>Saved prompts</h2>
      <p className="muted">Use these when you score a match or ask for edits. Save new ones from those screens.</p>
      <ul className="prompt-list">
        {(prompts.data ?? []).map((prompt) => (
          <li key={prompt.id}>
            <details>
              <summary>{prompt.name} <small className="muted">{prompt.kind === "match" ? "Match" : "Edits"}</small></summary>
              <p>{prompt.body}</p>
              <ConfirmButton ask="Delete this prompt?" onConfirm={() => act("delete", async () => { await api("DELETE", `/api/prompts/${prompt.id}`); await prompts.reload(); })}>Delete</ConfirmButton>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
