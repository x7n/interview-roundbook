// Intent: the approved desktop plan requires one canonical writer across database replacement.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Workspace } from "../server/workspace.ts";
import { tempHome } from "./support.ts";

test("the canonical workspace guard survives database close and rejects an alias in another process", (t) => {
  const root = tempHome(t);
  const home = join(root, "home");
  const first = new Workspace(home, "default");
  t.after(() => first.close());
  const alias = join(root, "alias");
  symlinkSync(home, alias, "dir");
  const run = () => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { Workspace } from './server/workspace.ts';
    try { const workspace = new Workspace(process.env.TEST_HOME, 'default'); workspace.close(); }
    catch (error) { if (/already open/.test(error.message)) process.exit(23); throw error; }
  `], { cwd: process.cwd(), env: { ...process.env, TEST_HOME: alias }, encoding: "utf8" });
  first.db.close();
  const busy = run();
  assert.equal(busy.status, 23, busy.stderr);
  first.close();
  const released = run();
  assert.equal(released.status, 0, released.stderr);
});
