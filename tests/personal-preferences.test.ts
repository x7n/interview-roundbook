// Intent: INR-47 keeps desktop preferences across restarts without sharing browser storage or saving the session credential.
import assert from "node:assert/strict";
import { readFileSync, statSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const { readFolded, writeFolded } = require("../desktop/preferences.cjs") as { readFolded: (path: string) => boolean; writeFolded: (path: string, value: boolean) => void };

test("desktop preference persists as a private boolean without a session credential", (t) => {
  const home = tempHome(t);
  assert.equal(readFolded(home), false);
  writeFolded(home, true);
  assert.equal(readFolded(home), true);
  assert.equal(readFileSync(join(home, "preferences.json"), "utf8"), '{"goalSetupFolded":true}');
  assert.equal(statSync(join(home, "preferences.json")).mode & 0o777, 0o600);
  writeFolded(home, false);
  assert.equal(readFolded(home), false);
});

test("desktop preferences refuse a redirected file", (t) => {
  const home = tempHome(t);
  const target = join(home, "other.json");
  writeFolded(home, true);
  const { renameSync } = require("node:fs") as typeof import("node:fs");
  renameSync(join(home, "preferences.json"), target);
  symlinkSync(target, join(home, "preferences.json"));
  assert.throws(() => readFolded(home), /not private/);
});
