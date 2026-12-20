import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AppError } from "./errors.ts";
import type { AgentSignInSession } from "./agent-provider.ts";

const failed = () => new AppError(502, "Codex could not start browser sign-in. Update the Codex CLI if needed, then try connecting again.");
const interrupted = () => new AppError(502, "Codex sign-in stopped before it finished. Try connecting again.");
const cancelled = () => new AppError(409, "Codex sign-in was cancelled.");

/** Owns one App Server process; the caller owns opening the returned URL. */
export function startCodexLogin(command: string, env: NodeJS.ProcessEnv, deadlineMs = 5 * 60_000): AgentSignInSession {
  const cwd = mkdtempSync(join(tmpdir(), "roundbook-codex-login-"));
  const child = spawn(command, ["app-server"], { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
  let buffer = "";
  child.stdout.setEncoding("utf8");
  let state: "initialize" | "start" | "waiting" | "finished" = "initialize";
  let loginId: string | undefined;
  let closed = false;
  let terminate: NodeJS.Timeout | undefined;
  let resolveReady!: (value: string) => void;
  let rejectReady!: (error: Error) => void;
  let resolveCompletion!: () => void;
  let rejectCompletion!: (error: Error) => void;
  const ready = new Promise<string>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  const completed = new Promise<void>((resolve, reject) => { resolveCompletion = resolve; rejectCompletion = reject; });
  // Consumers may attach to completion only after the browser has opened.
  void ready.catch(() => {});
  void completed.catch(() => {});
  let resolveClosed!: () => void;
  const closedPromise = new Promise<void>((resolve) => { resolveClosed = resolve; });
  const waitClosed = async () => {
    if (closed) return;
    let timeout: NodeJS.Timeout | undefined;
    await Promise.race([closedPromise, new Promise<void>((resolve) => { timeout = setTimeout(resolve, 1_000); })]);
    clearTimeout(timeout);
  };
  const timer = setTimeout(() => stop(new AppError(408, "Codex sign-in timed out. Try again.")), deadlineMs);
  timer.unref();
  const stop = (error: Error) => {
    if (state === "finished") return;
    state = "finished";
    rejectReady(error);
    rejectCompletion(error);
    clearTimeout(timer);
    if (loginId) {
      send({ id: 3, method: "account/login/cancel", params: { loginId } });
      terminate = setTimeout(() => child.kill("SIGKILL"), 500);
      terminate.unref();
    } else child.kill("SIGKILL");
  };
  const send = (message: object) => {
    if (!child.stdin.destroyed) child.stdin.write(JSON.stringify(message) + "\n");
  };
  child.on("error", () => stop(state === "waiting" ? interrupted() : failed()));
  child.stdin.on("error", () => stop(state === "waiting" ? interrupted() : failed()));
  child.on("close", () => {
    closed = true;
    if (state !== "finished") stop(state === "waiting" ? interrupted() : failed());
    clearTimeout(timer);
    clearTimeout(terminate);
    rmSync(cwd, { recursive: true, force: true });
    resolveClosed();
  });
  const onLine = (line: string) => {
    if (state === "finished") return;
    if (line.length > 1024 * 1024) { stop(failed()); return; }
    let message: any;
    try { message = JSON.parse(line); } catch { stop(failed()); return; }
    if (state === "initialize" && message?.id === 1) {
      if (message.error || !message.result) { stop(failed()); return; }
      state = "start";
      send({ method: "initialized", params: {} });
      send({ id: 2, method: "account/login/start", params: { type: "chatgpt" } });
    } else if (state === "start" && message?.id === 2) {
      const result = message.result;
      if (message.error || result?.type !== "chatgpt" || typeof result.loginId !== "string" || !result.loginId || typeof result.authUrl !== "string") { stop(failed()); return; }
      loginId = result.loginId;
      try {
        const url = new URL(result.authUrl);
        if (url.origin !== "https://auth.openai.com" || url.pathname !== "/oauth/authorize" || url.username || url.password || url.hash) throw new Error();
      } catch { stop(failed()); return; }
      state = "waiting";
      resolveReady(result.authUrl);
    } else if (state === "waiting" && message?.method === "account/login/completed" && message.params?.loginId === loginId) {
      state = "finished";
      if (message.params.success === true) resolveCompletion();
      else rejectCompletion(new AppError(502, "Codex sign-in did not finish. Try again."));
      clearTimeout(timer);
      child.kill("SIGKILL");
    }
  };
  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let end: number;
    while ((end = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      onLine(line);
    }
    if (buffer.length > 1024 * 1024) stop(failed());
  });
  send({ id: 1, method: "initialize", params: { clientInfo: { name: "roundbook", version: "1" } } });
  return {
    ready,
    completed,
    async cancel() {
      stop(cancelled());
      await waitClosed();
    },
  };
}
