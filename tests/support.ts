import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, listen, stopAgentConnection } from "../server/app.ts";
import { CodexCli } from "../server/codex.ts";
import type { AgentProvider } from "../server/agent-provider.ts";
import type { BrowserOpener } from "../server/agent-connection.ts";
import { PublicClient, type Response as PageResponse, type Transport } from "../server/discovery/client.ts";
import { Workspace } from "../server/workspace.ts";
import { GOAL_CLIENT, GOAL_CLIENT_HEADER } from "../shared/goal.ts";
import type { PositionDetail } from "../shared/types.ts";
import type { RawPosting } from "../server/discovery/sources.ts";
import {
  arbeitnowPage, ashbyJob, greenhouseDetail, greenhouseJob, greenhouseOther, himalayasPage, jobicyPage, leverJob,
} from "./fixtures/postings.ts";

export const RESUME = `# Maya Okafor
maya@example.com · Portland, OR

## Experience
### Senior Engineer, Northwind Checkout | 2022–2026
- Maintained checkout; built webhook retries and failure logs.
- Added validation checks to nightly data loads.

## Skills
TypeScript, PostgreSQL
`;

/** The part of a test that cleans up after it: a node:test context, or a browser test's own list. */
export interface Cleanup {
  after: (work: () => unknown) => void;
}

export function tempHome(t: Cleanup): string {
  const dir = mkdtempSync(join(tmpdir(), "roundbook-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const json = (value: unknown, status = 200): PageResponse => ({ status, contentType: "application/json", body: JSON.stringify(value) });

/** Public sites as recorded. `pages` overrides or adds addresses; every request is kept in `requests`. */
export function recordedWeb(pages: Record<string, PageResponse | (() => PageResponse)> = {}) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  const web: Record<string, PageResponse | (() => PageResponse)> = {
    "https://boards-api.greenhouse.io/v1/boards/alderlabs/jobs": json({ jobs: [greenhouseJob, greenhouseOther], meta: { total: 2 } }),
    "https://boards-api.greenhouse.io/v1/boards/alderlabs/jobs?content=true": json({ jobs: [greenhouseDetail, greenhouseOther], meta: { total: 2 } }),
    "https://boards-api.greenhouse.io/v1/boards/alderlabs/jobs/8955474002": json(greenhouseDetail),
    "https://api.lever.co/v0/postings/finchworks?mode=json": json([leverJob]),
    "https://api.ashbyhq.com/posting-api/job-board/reedhealth": json({ jobs: [ashbyJob], apiVersion: "1" }),
    "https://www.arbeitnow.com/api/job-board-api?page=1": json(arbeitnowPage([])),
    "https://www.arbeitnow.com/api/job-board-api?page=2": json(arbeitnowPage([])),
    "https://jobicy.com/api/v2/remote-jobs?count=100": json(jobicyPage),
    ...pages,
  };
  const transport: Transport = async (url, headers) => {
    requests.push({ url, headers });
    const page = web[url] ?? (url.startsWith("https://himalayas.app/jobs/api/search?") ? json(himalayasPage) : undefined);
    if (page) return typeof page === "function" ? page() : page;
    return { status: 404, body: "" };
  };
  return { transport, requests, set: (url: string, page: PageResponse) => { web[url] = page; }, json };
}

export interface App {
  base: string;
  server: Server;
  workspace: Workspace;
  api: <T = any>(method: string, path: string, body?: unknown) => Promise<T>;
  raw: (method: string, path: string, init?: RequestInit) => Promise<Response>;
  stop: () => Promise<void>;
}

export async function startApp(t: Cleanup, options: { home?: string; profile?: string; transport?: Transport; agent?: AgentProvider; openAuth?: BrowserOpener; desktopCredential?: string } = {}): Promise<App> {
  const workspace = new Workspace(options.home ?? tempHome(t), options.profile ?? "default");
  const server = createApp(workspace, new PublicClient(options.transport ?? recordedWeb().transport, 0), options.desktopCredential, options.agent ?? new CodexCli({}, []), options.openAuth);
  const base = `http://127.0.0.1:${await listen(server, 0)}`;
  const raw: App["raw"] = (method, path, init) => fetch(base + path, { method, ...init });
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    await stopAgentConnection(server);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    workspace.close();
  };
  t.after(stop);
  return {
    base, server, workspace, raw, stop,
    api: async (method, path, body) => {
      const response = await raw(method, path, { headers: { [GOAL_CLIENT_HEADER]: GOAL_CLIENT }, ...(body !== undefined && { body: JSON.stringify(body) }) });
      const answer = await response.json();
      if (!response.ok) throw Object.assign(new Error(answer.error), { status: response.status, confirm: answer.confirm });
      return answer;
    },
  };
}

/** Enables only named employer boards alongside the public indexes. */
export async function useBoards(app: App, ...addresses: string[]): Promise<void> {
  for (const source of await app.api<{ id: string; kind: string }[]>("GET", "/api/sources")) {
    if (source.kind !== "index") await app.api("PUT", `/api/sources/${encodeURIComponent(source.id)}`, { enabled: false });
  }
  for (const url of addresses) await app.api("POST", "/api/sources", { url });
}

export async function preview(app: App, sourceIds: string[], query: { role?: string; location?: string; keywords?: string }) {
  return app.api<{ sources: { id: string; name: string; state: string; postings: (RawPosting & { id: string })[] }[] }>("POST", "/api/search/preview", { ...query, sourceIds });
}

export async function saveManual(app: App, posting: { company: string; title: string; location?: string; description?: string; url?: string }) {
  const preview = await app.api<{ id: string }>("POST", "/api/search/manual-preview", { location: "Remote", description: "", ...posting });
  return app.api<{ id: string }>("POST", `/api/search/preview/${preview.id}/save`);
}

/** Pastes a posting and marks it Interested. */
export async function position(app: App, posting: { company: string; title: string; description?: string }): Promise<PositionDetail> {
  const { id } = await saveManual(app, posting);
  const { positions } = await app.api("POST", "/api/postings/triage", { ids: [id], triage: "interested" });
  return app.api("GET", `/api/positions/${positions[0]}`);
}

export async function generalResume(app: App, body = RESUME): Promise<string> {
  return (await app.api("POST", "/api/resumes", { name: "General", body, note: "" })).versionId;
}

export const SCENE = {
  type: "excalidraw",
  version: 2,
  source: "roundbook",
  elements: [{ id: "queue", type: "rectangle", x: 10, y: 20, width: 120, height: 60, text: "private-queue-box" }],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {},
};

export const LOCAL_MODEL = { name: "qwen3:8b", size: 5_225_388_164 };

/** Answers like Ollama's documented /api/tags and streaming /api/chat. */
export async function localRuntime(t: Cleanup, models: object[], answer: unknown) {
  const asked: { path: string; body: any }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    asked.push({ path: req.url!, body: body && JSON.parse(body) });
    if (req.url === "/api/tags") return res.end(JSON.stringify({ models }));
    const text = JSON.stringify(answer);
    const half = Math.floor(text.length / 2);
    for (const content of [text.slice(0, half), text.slice(half)]) res.write(`${JSON.stringify({ message: { role: "assistant", content }, done: false })}\n`);
    res.end(`${JSON.stringify({ message: { role: "assistant", content: "" }, done: true })}\n`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  return { port: (server.address() as { port: number }).port, asked, chats: () => asked.filter((a) => a.path === "/api/chat") };
}
