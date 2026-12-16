// Intent: the approved desktop pilot restricts its loopback API to its window's session.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp, listen } from "../server/app.ts";
import { Workspace } from "../server/workspace.ts";
import { tempHome } from "./support.ts";

test("desktop session credential protects reads and writes without changing browser mode", async (t) => {
  const workspace = new Workspace(tempHome(t), "default");
  const server = createApp(workspace, undefined, "fixture-session-credential");
  const base = `http://127.0.0.1:${await listen(server, 0)}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    workspace.close();
  });
  const path = "/api/questions/design-webhook-delivery/answer";
  const put = (credential?: string) => fetch(base + path, {
    method: "PUT", headers: { "content-type": "application/json", ...(credential ? { "x-roundbook-desktop-session": credential } : {}) },
    body: JSON.stringify({ body: "A private fixture answer" }),
  });
  assert.equal((await fetch(base + "/api/workspace")).status, 403);
  assert.equal((await put()).status, 403);
  assert.equal((await put("wrong-credential")).status, 403);
  assert.equal((await put("fixture-session-credential")).status, 200);
  const answer = await fetch(base + "/api/questions/design-webhook-delivery", { headers: { "x-roundbook-desktop-session": "fixture-session-credential" } });
  assert.equal((await answer.json()).answer, "A private fixture answer");
});
