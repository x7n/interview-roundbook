// Intent: one private backup holds everything, restoring it brings it all
// back, and choosing the wrong file loses nothing.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { BoardRow, PositionDetail } from "../shared/types.ts";
import { generalResume, position, SCENE, startApp, tempHome, type App } from "./support.ts";

const QUESTION = "design-webhook-delivery";
const backup = async (app: App) => Buffer.from(await (await app.raw("GET", "/api/backup")).arrayBuffer());
/** Files beside the database itself and the journal SQLite keeps while it is open. */
const strays = (app: App) => readdirSync(app.workspace.dir).filter((name) => !/^roundbook\.db(-journal)?$/.test(name));
const restore = (app: App, body: Buffer) => app.raw("POST", "/api/restore", { body: new Uint8Array(body) });

test("a backup restored into an empty workspace brings back every kind of private work", async (t) => {
  const source = await startApp(t);
  const version = await generalResume(source);
  const job = await position(source, { company: "Alder Labs", title: "Backend Engineer" });
  await source.api("PUT", `/api/questions/${QUESTION}/answer`, { body: "Queue, worker, dead letters" });
  await source.api("PUT", `/api/questions/${QUESTION}/diagram`, SCENE);
  await source.api("PUT", `/api/positions/${job.id}/notes/${QUESTION}`, { body: "One region" });
  const functional = JSON.stringify([{ id: "a", text: "Customers register a URL", done: true }]);
  await source.api("PUT", `/api/questions/${QUESTION}/design/functional`, { body: functional });
  await source.api("PUT", `/api/questions/${QUESTION}/design/deep-dives`, { body: "One queue for each customer." });
  const flow = { ...SCENE, elements: [{ ...SCENE.elements[0]!, id: "flow-box" }] };
  await source.api("PUT", `/api/questions/${QUESTION}/flow-diagram`, flow);
  await source.api("POST", "/api/questions", { prompt: "My own question", stages: ["screen"] });
  await source.api("POST", `/api/positions/${job.id}/submissions`, { resumeVersionId: version, submittedOn: "2026-12-10", note: "" });
  const before = await source.api<PositionDetail>("GET", `/api/positions/${job.id}`);
  const sent = await (await source.raw("GET", `/api/files/${before.submissions[0]!.fileId}`)).arrayBuffer();
  const { design } = await source.api("GET", `/api/questions/${QUESTION}`);
  const saved = await backup(source);
  assert.deepEqual(strays(source), []);

  const target = await startApp(t);
  assert.equal((await restore(target, saved)).status, 200);
  assert.deepEqual(await target.api("GET", `/api/positions/${job.id}`), before);
  assert.equal((await target.api("GET", `/api/questions/${QUESTION}`)).answer, "Queue, worker, dead letters");
  assert.deepEqual(await target.api("GET", `/api/questions/${QUESTION}/diagram`), SCENE);
  assert.equal(design.functional, functional);
  assert.deepEqual((await target.api("GET", `/api/questions/${QUESTION}`)).design, design);
  assert.deepEqual(await target.api("GET", `/api/questions/${QUESTION}/flow-diagram`), flow);
  assert.ok((await target.api("GET", "/api/questions")).some((q: { prompt: string }) => q.prompt === "My own question"));
  const restored = await (await target.raw("GET", `/api/files/${before.submissions[0]!.fileId}`)).arrayBuffer();
  assert.deepEqual(Buffer.from(restored), Buffer.from(sent));
  // The restored workspace keeps working, not just reading.
  await target.api("PUT", `/api/questions/${QUESTION}/answer`, { body: "Edited after restoring" });
});

test("the work replaced by a restore is kept beside it and can itself be restored", async (t) => {
  const app = await startApp(t);
  const empty = await backup(app);
  await position(app, { company: "Finch Works", title: "Backend Engineer" });
  const { keptAs } = await (await restore(app, empty)).json();
  assert.deepEqual(await app.api("GET", "/api/board"), []);
  await restore(app, readFileSync(join(app.workspace.dir, keptAs)));
  assert.deepEqual((await app.api<BoardRow[]>("GET", "/api/board")).map((row) => row.company), ["Finch Works"]);
});

test("a file that is not a sound Roundbook backup is refused and current work stays", async (t) => {
  const app = await startApp(t);
  await position(app, { company: "Finch Works", title: "Backend Engineer" });
  const good = await backup(app);
  const damaged = Buffer.from(good);
  damaged.fill(0x5a, 4096 * 3, 4096 * 6);
  const other = join(tempHome(t), "other.db");
  const db = new DatabaseSync(other);
  db.exec("CREATE TABLE notes (body TEXT)");
  db.close();
  const newer = join(tempHome(t), "newer.db");
  writeFileSync(newer, good);
  const future = new DatabaseSync(newer);
  future.exec("PRAGMA user_version = 99");
  future.close();
  for (const [file, message] of [
    [Buffer.from("not a database at all"), /not a Roundbook backup/],
    [readFileSync(other), /not a Roundbook backup/],
    [good.subarray(0, Math.floor(good.length / 2)), /not a Roundbook backup|damaged/],
    [damaged, /not a Roundbook backup|damaged/],
    [readFileSync(newer), /newer version/],
  ] as const) {
    const response = await restore(app, file);
    assert.equal(response.status, 422);
    assert.match((await response.json()).error, message);
  }
  assert.deepEqual((await app.api<BoardRow[]>("GET", "/api/board")).map((row) => row.company), ["Finch Works"]);
  assert.deepEqual(strays(app), []);
});
