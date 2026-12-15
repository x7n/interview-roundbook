// Intent: the owner's rule that the question bank is shared while answers,
// drawings and résumés stay private to each person.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Workspace } from "../server/workspace.ts";
import { generalResume, position, SCENE, startApp, tempHome } from "./support.ts";

const QUESTION = "design-webhook-delivery";

test("two profiles read the same public question and never each other's work", async (t) => {
  const home = tempHome(t);
  const maya = await startApp(t, { home, profile: "maya" });
  const theo = await startApp(t, { home, profile: "theo" });

  await maya.api("PUT", `/api/questions/${QUESTION}/answer`, { body: "maya-secret-answer" });
  await maya.api("PUT", `/api/questions/${QUESTION}/diagram`, SCENE);
  await generalResume(maya, "# Maya\n\nmaya-secret-resume");
  const job = await position(maya, { company: "Alder Labs", title: "Backend Engineer" });
  await maya.api("PUT", `/api/positions/${job.id}/notes/${QUESTION}`, { body: "maya-secret-note" });
  await maya.api("POST", "/api/questions", { prompt: "maya-secret-question", stages: ["screen"] });

  const seen = await theo.api("GET", `/api/questions/${QUESTION}`);
  assert.equal(seen.prompt, "Design a webhook delivery service.");
  assert.equal(seen.prompt, (await maya.api("GET", `/api/questions/${QUESTION}`)).prompt);
  assert.equal(seen.answer, "");
  assert.deepEqual(seen.usedIn, []);
  assert.equal(await theo.api("GET", `/api/questions/${QUESTION}/diagram`), null);
  assert.deepEqual(await theo.api("GET", "/api/resumes"), []);
  assert.deepEqual(await theo.api("GET", "/api/board"), []);
  assert.equal((await theo.api("GET", "/api/questions")).filter((q: { origin: string }) => q.origin === "private").length, 0);

  const mayaFile = readFileSync(maya.workspace.path, "latin1");
  const theoFile = readFileSync(theo.workspace.path, "latin1");
  for (const secret of ["maya-secret-answer", "maya-secret-resume", "maya-secret-note", "maya-secret-question", "private-queue-box"]) {
    assert.ok(mayaFile.includes(secret), `${secret} is saved in its owner's file`);
    assert.ok(!theoFile.includes(secret), `${secret} must not reach another profile`);
  }
});

test("a workspace file is readable by its owner only and opens in one place at a time", (t) => {
  const home = tempHome(t);
  const first = new Workspace(home, "maya");
  t.after(() => first.close());
  assert.equal(statSync(first.path).mode & 0o077, 0);
  assert.equal(statSync(first.dir).mode & 0o077, 0);
  assert.throws(() => new Workspace(home, "maya"), /already open/);
});

test("private work is refused a place inside the public source folder", () => {
  const source = fileURLToPath(new URL("..", import.meta.url));
  assert.throws(() => new Workspace(join(source, "data"), "maya"), /could be committed/);
  assert.throws(() => new Workspace(source, "maya"), /could be committed/);
});

test("a profile name cannot reach another profile's folder", (t) => {
  const home = tempHome(t);
  mkdirSync(join(home, "profiles", "theo"), { recursive: true });
  for (const name of ["../theo", "a/../theo", "", "."]) assert.throws(() => new Workspace(home, name), /Profile names/);
  rmSync(join(home, "profiles"), { recursive: true });
});
