import { execFile } from "node:child_process";
import { accessSync, constants, mkdtempSync, rmSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { AgentSignIn } from "../shared/types.ts";
import { AppError } from "./errors.ts";
import { startCodexLogin, type CodexLoginSession } from "./codex-login.ts";

/** An agent CLI already installed on this computer, signed in by the person who installed it. */
export interface AgentProvider {
  readonly id: "codex";
  detect(): Promise<AgentSignIn>;
  /** One minimal request that proves the sign-in answers. Throws an AppError when it does not. */
  test(): Promise<void>;
}

/** Either variable would make Codex bill an API key instead of the ChatGPT subscription. */
const BILLING_KEYS = ["OPENAI_API_KEY", "CODEX_API_KEY"];

/** Apps opened from Finder or launchd get a short PATH that leaves out where CLIs are usually installed. */
const usualFolders = (): string[] => ["/opt/homebrew/bin", "/usr/local/bin", join(homedir(), ".local", "bin"), join(homedir(), ".npm-global", "bin"), join(homedir(), ".volta", "bin")];

/**
 * Codex through its own command line. Roundbook never opens Codex's files: the CLI reads its own sign-in,
 * and nothing it prints is kept, shown or logged, because it can include part of a key.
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
  async #run(command: string, args: string[], timeout: number): Promise<{ ok: boolean; output: string }> {
    const cwd = mkdtempSync(join(tmpdir(), "roundbook-codex-"));
    try {
      return await new Promise((resolve) => {
        // The npm install of Codex starts with `env node`, which needs the same folders on PATH.
        const env = { ...this.#env, PATH: this.#folders.join(delimiter) };
        const child = execFile(command, args, { cwd, env, timeout, killSignal: "SIGKILL" }, (error, stdout, stderr) => resolve({ ok: !error, output: stdout + stderr }));
        // `codex exec` waits for more input while this stays open.
        child.stdin?.end();
      });
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }

  async detect(): Promise<AgentSignIn> {
    const command = this.#find();
    if (!command) return "not-installed";
    const { ok, output } = await this.#run(command, ["login", "status"], 10_000);
    if (!ok) return "not-logged-in";
    // An API key sign-in also succeeds here, and would bill that key.
    return /logged in using chatgpt/i.test(output) ? "logged-in" : "other-sign-in";
  }

  startSignIn(deadlineMs?: number): CodexLoginSession {
    const command = this.#find();
    if (!command) throw new AppError(409, "Install the Codex CLI, then check again.");
    return startCodexLogin(command, { ...this.#env, PATH: this.#folders.join(delimiter) }, deadlineMs);
  }

  async test(): Promise<void> {
    const command = this.#find();
    const { ok } = command
      ? await this.#run(command, ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "Reply with the word OK."], 120_000)
      : { ok: false };
    if (!ok) throw new AppError(502, "Codex did not answer the test. Run codex in a terminal to see why, then try again.");
  }
}
