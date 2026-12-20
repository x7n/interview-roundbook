import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CodexCli } from "../server/codex.ts";
import { tempHome, type Cleanup } from "./support.ts";

/** What `codex login status` prints for each kind of sign-in; the key is invented. */
export const SIGN_IN = {
  chatgpt: { exit: 0, text: "Logged in using ChatGPT\n" },
  apiKey: { exit: 0, text: "Logged in using an API key - sk-proj-***FAKE0\n" },
  none: { exit: 1, text: "Not logged in\n" },
};

export interface Ran {
  args: string[];
  cwd: string;
  files: string[];
  env: Record<string, string>;
}

const SCRIPT = `
const { appendFileSync, readFileSync, readdirSync, watch, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(join(__dirname, "ran.jsonl"), JSON.stringify({ args, cwd: process.cwd(), files: readdirSync("."), env: process.env }) + "\\n");
const state = JSON.parse(readFileSync(join(__dirname, "state.json"), "utf8"));
if (args[0] === "login") {
  process.stderr.write(state.signIn.text);
  process.exit(state.signIn.exit);
}
if (args[0] === "app-server") {
  if (state.loginMode === "stall") {
    watch(__dirname, (_event, name) => { if (name === "release-stall") process.exit(0); });
    writeFileSync(join(__dirname, "stall-ready"), "ready");
  }
  const readline = require("node:readline");
  const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);
    appendFileSync(join(__dirname, "protocol.jsonl"), JSON.stringify(message) + "\\n");
    if (message.method === "initialize") {
      if (state.loginMode === "unsupported") send({ id: message.id, error: { code: -32601, message: "unsupported" } });
      else if (state.loginMode !== "stall") send({ id: message.id, result: { userAgent: "codex-fixture" } });
    } else if (message.method === "account/login/start") {
      send({ id: message.id, result: { type: "chatgpt", loginId: "fixture-login", authUrl: state.authUrl } });
      if (state.loginMode === "success") {
        state.signIn = { exit: 0, text: "Logged in using ChatGPT\\n" };
        writeFileSync(join(__dirname, "state.json"), JSON.stringify(state));
        send({ method: "account/login/completed", params: { loginId: "fixture-login", success: true } });
      }
      if (state.loginMode === "exit-wait") process.stdout.write("", () => process.exit(1));
      if (state.loginMode === "mismatch") {
        send({ method: "account/login/completed", params: { loginId: "older-login", success: true } });
        send({ method: "account/login/completed", params: { loginId: "fixture-login", success: false, error: "private provider output" } });
      }
    } else if (message.method === "account/login/cancel" && state.loginMode !== "ignore-cancel") {
      send({ method: "account/login/completed", params: { loginId: "fixture-login", success: true } });
      send({ id: message.id, result: { status: "canceled" } });
      process.exit(0);
    }
  });
} else {
// Like the real CLI, exec reads piped input to its end before answering.
let input = "";
process.stdin.setEncoding("utf8").on("data", chunk => input += chunk).on("end", () => {
  if (args.at(-1) === "-") {
    process.stderr.write("private diagnostics");
    process.stdout.write(input);
  }
  if (state.holdExec) setInterval(() => {}, 60_000); else process.exit(state.exec); });
}
`;

/** A stand-in `codex` executable in its own folder, and the adapter that looks only there. */
export function fakeCodex(t: Cleanup, env: NodeJS.ProcessEnv = {}) {
  const dir = tempHome(t);
  const state = { signIn: SIGN_IN.chatgpt, exec: 0, holdExec: false, loginMode: "wait", authUrl: "https://auth.openai.com/oauth/authorize?client_id=fixture" };
  const save = () => writeFileSync(join(dir, "state.json"), JSON.stringify(state));
  save();
  writeFileSync(join(dir, "codex.cjs"), SCRIPT);
  writeFileSync(join(dir, "codex"), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "codex.cjs")}" "$@"\n`);
  chmodSync(join(dir, "codex"), 0o755);
  const log = join(dir, "ran.jsonl");
  return {
    dir,
    agent: new CodexCli({ ...env, PATH: dir }, []),
    set: (change: Partial<typeof state>) => { Object.assign(state, change); save(); },
    stallReady: () => existsSync(join(dir, "stall-ready")),
    releaseStall: () => writeFileSync(join(dir, "release-stall"), "release"),
    ran: (): Ran[] => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Ran) : []),
    protocol: (): any[] => {
      const path = join(dir, "protocol.jsonl");
      return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
    },
  };
}
