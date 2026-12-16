// Intent: the approved desktop plan requires one canonical writer across database replacement.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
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
  mkdirSync(join(alias, "profiles"), { recursive: true });
  symlinkSync(first.dir, join(alias, "profiles", "default"), "dir");
  const run = () => spawnSync(process.execPath, ["--input-type=module", "-e", `
    import { Workspace } from './server/workspace.ts';
    try { const workspace = new Workspace(process.env.TEST_HOME, 'default'); workspace.close(); }
    catch (error) { if (/already open/.test(error.message)) process.exit(23); throw error; }
  `], { cwd: process.cwd(), env: { ...process.env, TEST_HOME: alias }, encoding: "utf8" });
  assert.throws(() => new Workspace(home, "default"), /already open/);
  const invalid = join(root, "invalid.roundbook-backup");
  writeFileSync(invalid, "not a backup");
  assert.throws(() => first.restore(invalid), /not a Roundbook backup/);
  assert.equal(run().status, 23);
  first.db.close();
  const busy = run();
  assert.equal(busy.status, 23, busy.stderr);
  first.close();
  const released = run();
  assert.equal(released.status, 0, released.stderr);
});

test("a damaged guard is not reported as another open workspace", (t) => {
  const home = tempHome(t);
  const profiles = join(home, "profiles");
  mkdirSync(profiles, { recursive: true });
  writeFileSync(join(profiles, ".default.roundbook-writer-lock"), "not a SQLite database");
  assert.throws(() => new Workspace(home, "default"), (error: Error) => !/already open/.test(error.message));
});
