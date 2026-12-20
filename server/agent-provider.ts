import type { AgentSignIn } from "../shared/types.ts";

export type AgentProviderId = "codex";

export interface AgentSignInSession {
  readonly ready: Promise<string>;
  readonly completed: Promise<void>;
  cancel(): Promise<void>;
}

export interface AgentProvider {
  readonly id: AgentProviderId;
  detect(signal?: AbortSignal): Promise<AgentSignIn>;
  startSignIn(): AgentSignInSession;
  preview?(prompt: string, research: boolean): Promise<string>;
  test(signal?: AbortSignal): Promise<void>;
}
