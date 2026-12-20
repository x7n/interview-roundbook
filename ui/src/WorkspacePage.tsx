import { forgetNotes } from "./QuestionWork.tsx";
import { useState, type ReactNode } from "react";
import type { AgentStatus, AiStatus, Prompt, Workspace } from "../../shared/types.ts";
import { api, settleSaves, useApi } from "./api.ts";
import { Button, ConfirmButton, Field, Select, useAction, useNotify } from "./ui.tsx";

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
        <LocalModel key={`model-${restored}`} />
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
  "not-logged-in": { tag: "Not logged in", next: <>Run <code>codex login</code> in a terminal, sign in with ChatGPT, then check again.</> },
  "other-sign-in": { tag: "Not logged in with ChatGPT", next: <>Codex is using another sign-in, such as an API key. To switch, run <code>codex logout</code> and then <code>codex login</code> in a terminal, and sign in with ChatGPT.</> },
};

function ConnectAgent() {
  const agent = useApi<AgentStatus>("/api/agent");
  const { busy, act } = useAction();
  const status = agent.data;
  const connected = status?.added && status.signIn === "logged-in";
  return (
    <section className="panel stack" aria-labelledby="connect-agent">
      <h2 id="connect-agent">Connect agent</h2>
      <p>Optional. Use the Codex CLI on this computer with your ChatGPT subscription. Roundbook never reads or stores its sign-in.</p>
      <h3>Codex</h3>
      {agent.error && <p role="alert">{agent.error}</p>}
      {!status ? !agent.error && <p className="muted">Checking Codex…</p> : (
        <>
          <p className="row">
            <span className={`tag ${connected ? "tag-lit" : ""}`}>{status.signIn !== "logged-in" ? GUIDANCE[status.signIn].tag : connected ? "Connected" : "Not connected"}</span>
          </p>
          {status.signIn !== "logged-in" && <p>{GUIDANCE[status.signIn].next}</p>}
          {status.signIn === "logged-in" && !status.added && <p className="muted small">Connecting sends one short test message through your plan, with none of your work in it.</p>}
          <div className="row">
            {status.signIn === "logged-in" && !status.added && (
              <Button tone="primary" disabled={!!busy} onClick={() => act("connect", async () => agent.set(await api("POST", "/api/agent")))}>{busy === "connect" ? "Testing…" : "Connect Codex"}</Button>
            )}
            {!connected && <Button disabled={!!busy} onClick={() => act("check", agent.reload)}>Check again</Button>}
            {status.added && <Button disabled={!!busy} onClick={() => act("disconnect", async () => agent.set(await api("DELETE", "/api/agent")))}>Disconnect</Button>}
          </div>
          {status.added && <p className="muted small">Disconnect removes Codex from this workspace only. You stay logged in to the Codex CLI.</p>}
        </>
      )}
    </section>
  );
}

const SIZE = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

function LocalModel() {
  const ai = useApi<AiStatus>("/api/ai");
  const [port, setPort] = useState<string | null>(null);
  const { busy, act } = useAction();
  const status = ai.data;
  if (!status) return <section className="panel" />;
  const save = (change: { port?: string; model?: string }) => act("save", async () => ai.set(await api("PUT", "/api/ai", { port: Number(change.port ?? status.port), model: change.model ?? "" })));
  return (
    <section className="panel stack">
      <h2>Local model</h2>
      <p>Optional. It scores a match and suggests résumé edits. Requests go only to this computer.</p>
      <p className="row">
        <span className={`tag ${status.state === "ready" ? "tag-lit" : ""}`}>{{ ready: "Ready", "no-model": "No model downloaded", "not-running": "Not running" }[status.state]}</span>
        {status.state === "ready" && <span>{status.model}</span>}
      </p>
      {status.state !== "ready" && (
        <ol className="setup">
          <li>Install Ollama from <a href="https://ollama.com/download" target="_blank" rel="noreferrer">ollama.com</a>.</li>
          <li>Turn off its cloud features in Ollama's settings.</li>
          <li>Download the recommended model, about 5.2 GB: <code>ollama pull {status.recommended}</code></li>
        </ol>
      )}
      {status.models.length > 0 && <Select label="Model" value={status.model ?? ""} onChange={(model) => save({ model })} options={status.models.map((model) => [model.name, `${model.name} · ${SIZE(model.size)}`] as [string, string])} />}
      {status.hosted.length > 0 && <p className="muted small">Not offered, because Ollama would send your text to its hosted service: {status.hosted.join(", ")}.</p>}
      <form className="save-bar" onSubmit={(event) => { event.preventDefault(); void save({ port: port ?? String(status.port) }); }}>
        <Field label="Port on this computer">{(id) => <input id={id} inputMode="numeric" value={port ?? status.port} onChange={(event) => setPort(event.target.value)} />}</Field>
        <Button type="submit" disabled={!!busy}>{port !== null && port !== String(status.port) ? "Save port" : "Check again"}</Button>
      </form>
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
