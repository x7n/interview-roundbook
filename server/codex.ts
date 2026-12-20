import { execFile } from "node:child_process";
import { accessSync, constants, mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { AgentSignIn } from "../shared/types.ts";
import { AppError } from "./errors.ts";
import { startCodexLogin } from "./codex-login.ts";
import type { AgentProvider, AgentSignInSession } from "./agent-provider.ts";

/** Either variable would make Codex bill an API key instead of the ChatGPT subscription. */
const BILLING_KEYS = ["OPENAI_API_KEY", "CODEX_API_KEY"];

/** Apps opened from Finder or launchd get a short PATH that leaves out where CLIs are usually installed. */
const usualFolders = (): string[] => ["/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".local", "bin"), join(homedir(), ".npm-global", "bin"), join(homedir(), ".volta", "bin")];

/**
 * Codex through its own command line. Roundbook never opens Codex's files: the CLI reads its own sign-in,
 * and only the final response to an explicit preview is displayed. CLI diagnostics remain private.
 */
export class CodexCli implements AgentProvider {
  readonly id = "codex";
  readonly #env: NodeJS.ProcessEnv;
  readonly #folders: string[];

  constructor(env: NodeJS.ProcessEnv = process.env, folders = usualFolders()) {
    this.#env = Object.fromEntries(Object.entries(env).filter(([name]) => !BILLING_KEYS.includes(name.toUpperCase())));
    this.#folders = [...(env.PATH ?? "").split(delimiter), ...folders].filter(Boolean);
  }

  #find(): string | undefined {
    return this.#folders.map((folder) => join(folder, "codex")).find((path) => {
      try {
        accessSync(path, constants.X_OK);
        return statSync(path).isFile();
      } catch {
        return false;
      }
    });
  }

  /** Runs in an empty folder, so no project's files or instructions reach Codex. */
  async #run(command: string, args: string[], timeout: number, signal?: AbortSignal, prompt?: string): Promise<{ ok: boolean; output: string }> {
    const cwd = mkdtempSync(join(tmpdir(), "roundbook-codex-"));
    try {
      return await new Promise((resolve) => {
        // The npm install of Codex starts with `env node`, which needs the same folders on PATH.
        const env = { ...this.#env, PATH: this.#folders.join(delimiter) };
        const child = execFile(command, args, { cwd, env, timeout, killSignal: "SIGKILL", signal }, (error, stdout, stderr) => resolve({ ok: !error, output: prompt ? stdout : stdout + stderr }));
        // `codex exec` waits for more input while this stays open.
        child.stdin?.on("error", () => {}).end(prompt);
      });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  async detect(signal?: AbortSignal): Promise<AgentSignIn> {
    const command = this.#find();
    if (!command) return "not-installed";
    const { ok, output } = await this.#run(command, ["login", "status"], 10_000, signal);
    if (!ok) return "not-logged-in";
    // An API key sign-in also succeeds here, and would bill that key.
    return /logged in using chatgpt/i.test(output) ? "logged-in" : "other-sign-in";
  }

  startSignIn(deadlineMs?: number): AgentSignInSession {
    const command = this.#find();
    if (!command) throw new AppError(409, "Install the Codex CLI, then check again.");
    return startCodexLogin(command, { ...this.#env, PATH: this.#folders.join(delimiter) }, deadlineMs);
  }

  async preview(prompt: string, research: boolean): Promise<string> {
    const command = this.#find();
    if (!command || await this.detect() !== "logged-in") throw new AppError(409, "Connect Codex in Workspace first.");
    const result = await this.#run(command, [
      ...(research ? ["--search"] : []), "exec", "--skip-git-repo-check", "--ephemeral",
      "--ignore-user-config", "--sandbox", "read-only", "-c", "features.shell_tool=false",
      ...(research ? [] : ["-c", 'web_search="disabled"']), "-",
    ], 180_000, undefined, prompt);
    if (!result.ok || !result.output.trim()) throw new AppError(502, "Codex could not produce a preview. Check the connection and retry.");
    return result.output.trim();
  }

  async test(signal?: AbortSignal): Promise<void> {
    const command = this.#find();
    const { ok } = command
      ? await this.#run(command, ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "Reply with the word OK."], 120_000, signal)
      : { ok: false };
    if (!ok) throw new AppError(502, "Codex is signed in, but it did not answer the test. Retry the connection.");
  }
}
