// Intent: the approved desktop plan verifies restore in staging and holds one writer across activation.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openProfile } from "../desktop/profile.ts";
import { createEmptyProfile } from "../desktop/stage.ts";
import { createApp, listen, type AppWorkspace } from "../server/app.ts";
import { PublicClient } from "../server/discovery/client.ts";
import { recordedWeb, tempHome } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const saved = (db: DatabaseSync) => (db.prepare("SELECT body FROM answers WHERE question_id = ?").get(QUESTION) as { body: string }).body;
const answer = (db: DatabaseSync, text: string) => db.prepare("INSERT INTO answers (question_id, body, updated_at) VALUES (?, ?, '2026-12-15')").run(QUESTION, text);

test("restore drains other requests, stages the backup and retains the replaced work", async (t) => {
  const home = join(tempHome(t), "desktop");
  await createEmptyProfile(home, "source");
  const source = openProfile(home, "source");
  answer(source.workspace.db, "Answer from the backup");
  const backup = source.workspace.backup();
  const bytes = readFileSync(backup);
  rmSync(backup);
  source.close();
  await createEmptyProfile(home, "target");
  const target = openProfile(home, "target");
  answer(target.workspace.db, "Answer before restore");
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const wrapped: AppWorkspace = {
    get profile() { return target.workspace.profile; },
    get dir() { return target.workspace.dir; },
    get db() { return target.workspace.db; },
    info: () => target.workspace.info(),
    backup: (name) => target.workspace.backup(name),
    restore: async (path) => { enter(); await blocked; return target.workspace.restore(path); },
  };
  const server = createApp(wrapped, undefined, "fixture-session");
  const base = `http://127.0.0.1:${await listen(server, 0)}`;
  t.after(async () => { release(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); target.close(); });
  const headers = { "x-roundbook-desktop-session": "fixture-session" };
  const restoring = fetch(base + "/api/restore", { method: "POST", headers, body: new Uint8Array(bytes) });
  await entered;
  assert.equal((await fetch(base + "/api/workspace", { headers })).status, 409);
  assert.throws(() => openProfile(home, "target"), /already open/);
  const module = new URL("../desktop/profile.ts", import.meta.url).href;
  const script = `import { openProfile } from ${JSON.stringify(module)}; try { const opened = openProfile(process.argv[1], 'target'); opened.close(); } catch (error) { console.error(error.message); process.exit(2); }`;
  const competing = spawnSync(process.execPath, ["--input-type=module", "-e", script, home], { encoding: "utf8" });
  assert.equal(competing.status, 2);
  assert.match(competing.stderr, /already open/);
  release();
  const response = await restoring;
  assert.equal(response.status, 200);
  const { keptAs } = await response.json() as { keptAs: string };
  assert.equal(saved(target.workspace.db), "Answer from the backup");
  assert.equal(readdirSync(join(home, "profiles", "target", "snapshots")).some((name) => name.startsWith("restore-input-")), false);
  const retained = new DatabaseSync(keptAs, { readOnly: true });
  assert.equal(saved(retained), "Answer before restore");
  retained.close();
  assert.equal((await fetch(base + "/api/workspace", { headers })).status, 200);
});

test("restore waits for a request already saving before it snapshots the replaced workspace", async (t) => {
  const home = join(tempHome(t), "desktop");
  await createEmptyProfile(home, "source");
  const source = openProfile(home, "source");
  const backup = source.workspace.backup();
  const bytes = readFileSync(backup);
  rmSync(backup);
  source.close();
  await createEmptyProfile(home, "target");
  const target = openProfile(home, "target");
  const server = createApp(target.workspace, undefined, "fixture-session");
  const port = await listen(server, 0);
  t.after(async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); target.close(); });
  const headers = { "x-roundbook-desktop-session": "fixture-session" };
  const arrived = new Promise<void>((resolve) => server.on("request", (req) => { if (req.url === "/api/questions") resolve(); }));
  const save = request({ host: "127.0.0.1", port, path: "/api/questions", method: "POST", headers: { ...headers, "content-type": "application/json" } });
  const saved = new Promise<number>((resolve, reject) => { save.on("response", (res) => { res.resume(); res.on("end", () => resolve(res.statusCode!)); }); save.on("error", reject); });
  save.write('{"prompt":"Saved before restore",');
  await arrived;
  const restoreArrived = new Promise<void>((resolve) => server.on("request", (req) => { if (req.url === "/api/restore") resolve(); }));
  const base = `http://127.0.0.1:${port}`;
  const restoring = fetch(base + "/api/restore", { method: "POST", headers, body: new Uint8Array(bytes) });
  await restoreArrived;
  assert.equal((await fetch(base + "/api/workspace", { headers })).status, 409);
  save.end('"stages":["screen"]}');
  assert.equal(await saved, 200);
  const response = await restoring;
  assert.equal(response.status, 200);
  const { keptAs } = await response.json() as { keptAs: string };
  const retained = new DatabaseSync(keptAs, { readOnly: true });
  assert.equal((retained.prepare("SELECT count(*) AS n FROM questions WHERE prompt = 'Saved before restore'").get() as { n: number }).n, 1);
  retained.close();
});

test("restore waits for a background search before taking its recovery snapshot", async (t) => {
  const home = join(tempHome(t), "desktop");
  await createEmptyProfile(home, "source");
  const source = openProfile(home, "source");
  const backup = source.workspace.backup();
  const bytes = readFileSync(backup);
  rmSync(backup);
  source.close();
  await createEmptyProfile(home, "target");
  const target = openProfile(home, "target");
  let release!: () => void;
  let hit!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const requested = new Promise<void>((resolve) => { hit = resolve; });
  const recorded = recordedWeb();
  const client = new PublicClient(async (url, headers) => { hit(); await blocked; return recorded.transport(url, headers); }, 0);
  const server = createApp(target.workspace, client, "fixture-session");
  const base = `http://127.0.0.1:${await listen(server, 0)}`;
  t.after(async () => { release(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); target.close(); });
  const headers = { "x-roundbook-desktop-session": "fixture-session", "content-type": "application/json" };
  const search = await fetch(base + "/api/search", { method: "POST", headers, body: JSON.stringify({ role: "Backend Engineer" }) });
  assert.equal(search.status, 200);
  await requested;
  const restoreArrived = new Promise<void>((resolve) => server.on("request", (req) => { if (req.url === "/api/restore") resolve(); }));
  let completed = false;
  const restoring = fetch(base + "/api/restore", { method: "POST", headers, body: new Uint8Array(bytes) }).then((response) => { completed = true; return response; });
  await restoreArrived;
  assert.equal((await fetch(base + "/api/workspace", { headers })).status, 409);
  assert.equal(completed, false);
  release();
  const response = await restoring;
  assert.equal(response.status, 200);
  const { keptAs } = await response.json() as { keptAs: string };
  const retained = new DatabaseSync(keptAs, { readOnly: true });
  assert.ok((retained.prepare("SELECT count(*) AS n FROM postings").get() as { n: number }).n > 0);
  retained.close();
});
