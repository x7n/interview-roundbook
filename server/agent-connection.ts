import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { AgentAttempt } from "../shared/types.ts";
import type { AgentProvider, AgentSignInSession } from "./agent-provider.ts";
import { setMeta } from "./db.ts";
import { AppError } from "./errors.ts";

export type BrowserOpener = (url: string, signal?: AbortSignal) => Promise<void>;

type Pending = {
  id: string;
  db: DatabaseSync;
  valid: boolean;
  abort: AbortController;
  session?: AgentSignInSession;
  done?: Promise<void>;
};

export class AgentConnection {
  readonly #providers: Map<AgentProvider["id"], AgentProvider>;
  readonly #database: () => DatabaseSync;
  readonly #open: BrowserOpener;
  #active?: Pending;
  #latest?: AgentAttempt;

  constructor(providers: AgentProvider[], database: () => DatabaseSync, open: BrowserOpener) {
    this.#providers = new Map(providers.map((provider) => [provider.id, provider]));
    this.#database = database;
    this.#open = open;
  }

  latest(): AgentAttempt | null {
    return this.#latest ? { ...this.#latest } : null;
  }

  forget(): void {
    if (!this.#active) this.#latest = undefined;
  }

  current(id: string): AgentAttempt {
    if (this.#latest?.id !== id) throw new AppError(404, "This connection attempt is no longer available.");
    return { ...this.#latest };
  }

  start(switchSignIn = false, existingOnly = false): AgentAttempt {
    if (this.#active) throw new AppError(409, "A Codex connection attempt is already in progress.");
    const provider = this.#providers.get("codex");
    if (!provider) throw new AppError(503, "Codex is not available.");
    const attempt: Pending = { id: randomUUID(), db: this.#database(), valid: true, abort: new AbortController() };
    this.#active = attempt;
    this.#latest = { id: attempt.id, state: "checking" };
    attempt.done = this.#run(attempt, provider, switchSignIn, existingOnly);
    return { ...this.#latest };
  }

  async connectExisting(): Promise<void> {
    const started = this.start(false, true);
    const attempt = this.#active!;
    await attempt.done;
    const result = this.current(started.id);
    if (result.state !== "connected") throw new AppError(409, result.error ?? "Codex connection was cancelled.");
  }

  async cancel(id?: string): Promise<void> {
    const attempt = this.#active;
    if (!attempt || (id !== undefined && attempt.id !== id)) return;
    const state = this.#latest?.state;
    attempt.valid = false;
    attempt.abort.abort();
    this.#latest = { id: attempt.id, state: "cancelled" };
    await attempt.session?.cancel();
    if ((state === "checking" || state === "testing") && attempt.done) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([attempt.done, new Promise<void>((resolve) => { timer = setTimeout(resolve, 1_000); })]);
      clearTimeout(timer);
    }
    if (this.#active === attempt) this.#active = undefined;
  }

  #current(attempt: Pending): boolean {
    return attempt.valid && this.#active === attempt && this.#database() === attempt.db;
  }

  async #run(attempt: Pending, provider: AgentProvider, switchSignIn: boolean, existingOnly: boolean): Promise<void> {
    let outcome: AgentAttempt | undefined;
    try {
      const signIn = await provider.detect(attempt.abort.signal);
      if (!this.#current(attempt)) return;
      if (signIn !== "logged-in") {
        if (existingOnly) throw new AppError(409, "Codex is not signed in with ChatGPT. Nothing was sent.");
        if (signIn === "not-installed") throw new AppError(409, "Install the Codex CLI, then check again.");
        if (signIn === "other-sign-in" && !switchSignIn) throw new AppError(409, "Choose Sign in with ChatGPT instead to change the CLI sign-in.");
        attempt.session = provider.startSignIn();
        const url = await attempt.session.ready;
        if (!this.#current(attempt)) return;
        this.#latest = { id: attempt.id, state: "waiting" };
        try { await this.#open(url, attempt.abort.signal); }
        catch { throw new AppError(502, "The browser could not open. Try connecting again."); }
        if (!this.#current(attempt)) return;
        await attempt.session.completed;
        if (!this.#current(attempt)) return;
      }
      if (await provider.detect(attempt.abort.signal) !== "logged-in") throw new AppError(409, "Codex is not signed in with ChatGPT. Nothing was sent.");
      if (!this.#current(attempt)) return;
      this.#latest = { id: attempt.id, state: "testing" };
      await provider.test(attempt.abort.signal);
      if (!this.#current(attempt)) return;
      setMeta(attempt.db, "agent_provider", provider.id);
      outcome = { id: attempt.id, state: "connected" };
    } catch (error) {
      if (this.#current(attempt)) {
        outcome = { id: attempt.id, state: "failed", error: error instanceof AppError ? error.message : "Codex could not complete the connection. Try again." };
      }
    } finally {
      await attempt.session?.cancel();
      if (this.#active === attempt && attempt.valid) {
        if (outcome) this.#latest = outcome;
        this.#active = undefined;
      }
    }
  }
}
