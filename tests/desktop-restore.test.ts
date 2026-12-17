// Intent: the approved desktop plan verifies restore in staging and holds one writer across activation.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openProfile } from "../desktop/profile.ts";
import { createEmptyProfile } from "../desktop/stage.ts";
import { createApp, drainBeforeRestore, listen, type AppWorkspace } from "../server/app.ts";
import { PublicClient } from "../server/discovery/client.ts";
import { recordedWeb, tempHome } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const saved = (db: DatabaseSync) => (db.prepare("SELECT body FROM answers WHERE question_id = ?").get(QUESTION) as { body: string }).body;
const answer = (db: DatabaseSync, text: string) => db.prepare("INSERT INTO answers (question_id, body, updated_at) VALUES (?, ?, '2026-12-15')").run(QUESTION, text);

test("restore does not start until an in-flight save has drained", async () => {
  let release!: () => void;
  const save = new Promise<void>((resolve) => { release = resolve; });
  const events: string[] = [];
  const restored = drainBeforeRestore(
    () => { events.push("save pending"); return save; },
    async () => { events.push("searches settled"); },
    async () => { events.push("restore started"); },
  );
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ["save pending"]);
  release();
  await restored;
  assert.deepEqual(events, ["save pending", "searches settled", "restore started"]);
});

test("restore does not start until background searches have settled", async () => {
  let release!: () => void;
  const search = new Promise<void>((resolve) => { release = resolve; });
  const events: string[] = [];
  const restored = drainBeforeRestore(
    async () => { events.push("requests drained"); },
    () => { events.push("search pending"); return search; },
    async () => { events.push("restore started"); },
  );
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(events, ["requests drained", "search pending"]);
  release();
  await restored;
  assert.deepEqual(events, ["requests drained", "search pending", "restore started"]);
});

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
  const attempts = join(home, "restore-attempts.log");
  const stop = join(home, "restore-stop");
  const module = new URL("../server/writer-lock.ts", import.meta.url).href;
  const script = `
    import { appendFileSync, existsSync } from 'node:fs';
    import { join } from 'node:path';
    import { lockWorkspace } from ${JSON.stringify(module)};
    const [home, attempts, stop] = process.argv.slice(1);
    process.stdout.write('ready\\n');
    const attempt = () => {
      if (existsSync(stop)) return;
      try { const guard = lockWorkspace(join(home, 'profiles', 'target'), 'target'); guard.close(); appendFileSync(attempts, 'opened\\n'); }
      catch (error) { appendFileSync(attempts, /already open/.test(error.message) ? 'refused\\n' : 'unexpected\\n'); }
      process.stdout.write('.');
      setImmediate(attempt);
    };
    attempt();
  `;
  const competitor = spawn(process.execPath, ["--input-type=module", "-e", script, home, attempts, stop], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => { if (competitor.exitCode === null) competitor.kill(); });
  await new Promise<void>((resolve, reject) => { competitor.once("error", reject); competitor.stdout.once("data", () => resolve()); });
  competitor.stdout.on("data", () => {});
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
    restore: async (path) => {
      enter();
      await blocked;
      appendFileSync(attempts, "begin\n");
      const result = await target.workspace.restore(path);
      appendFileSync(attempts, "end\n");
      return result;
    },
  };
  const server = createApp(wrapped, undefined, "fixture-session");
  const base = `http://127.0.0.1:${await listen(server, 0)}`;
  t.after(async () => { release(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); target.close(); });
  const headers = { "x-roundbook-desktop-session": "fixture-session" };
  const restoring = fetch(base + "/api/restore", { method: "POST", headers, body: new Uint8Array(bytes) });
  await entered;
  assert.equal((await fetch(base + "/api/workspace", { headers })).status, 409);
  assert.throws(() => openProfile(home, "target"), /already open/);
  release();
  const response = await restoring;
  assert.equal(response.status, 200);
  await new Promise<void>((resolve) => competitor.stdout.once("data", () => resolve()));
  const exited = new Promise<void>((resolve) => competitor.once("exit", () => resolve()));
  writeFileSync(stop, "stop");
  await exited;
  const records = readFileSync(attempts, "utf8").trim().split("\n");
  const begin = records.indexOf("begin");
  const end = records.indexOf("end");
  assert.ok(begin >= 0 && end > begin);
  assert.ok(records.slice(begin + 1, end).includes("refused"));
  assert.equal(records.includes("opened"), false);
  assert.equal(records.includes("unexpected"), false);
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
