// Intent: INR-47 preserves fixture and CLI workspace overrides alongside the separate personal flavor.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const { fixtureHome } = require("../desktop/fixture-home.cjs") as { fixtureHome: (appData: string, env: NodeJS.ProcessEnv) => string };
const { personalHome } = require("../desktop/personal-home.cjs") as { personalHome: (appData: string, options: { bundlePath: string; env: NodeJS.ProcessEnv }) => string };

test("fixture override remains separate from the personal root", (t) => {
  const root = realpathSync(tempHome(t));
  const fixture = join(root, "fixture-data");
  const env = { ROUNDBOOK_DESKTOP_FIXTURE_HOME: fixture, ROUNDBOOK_HOME: join(root, "browser-data") };
  assert.equal(fixtureHome(root, env), fixture);
  assert.equal(readFileSync(join(fixture, ".roundbook-desktop-fixture"), "utf8"), "roundbook-fixture-only\n");
  const personal = personalHome(root, { bundlePath: join(root, "Roundbook.app"), env });
  assert.notEqual(personal, fixture);
  assert.notEqual(personal, env.ROUNDBOOK_HOME);
  assert.equal(existsSync(join(personal, ".roundbook-desktop-fixture")), false);
});

test("CLI help retains the browser workspace override", (t) => {
  const root = realpathSync(tempHome(t));
  const browser = join(root, "browser-data");
  const output = execFileSync(process.execPath, ["server/main.ts", "--help"], { encoding: "utf8", env: { ...process.env, ROUNDBOOK_HOME: browser } });
  assert.ok(output.includes(`Private work is kept in ${browser}`));
  assert.equal(existsSync(browser), false);
});
