// Intent: INR-47 requires an owner-only personal app root that cannot alias protected workspaces.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const { PERSONAL_FLAVOR, personalHome, personalElectronData } = require("../desktop/personal-home.cjs") as {
  PERSONAL_FLAVOR: { directory: string; marker: string; bundleId: string };
  personalHome: (appData: string, options: { bundlePath: string; env: NodeJS.ProcessEnv }) => string;
  personalElectronData: (home: string) => string;
};
const openPersonal = (parent: string, env: NodeJS.ProcessEnv = {}) => personalHome(parent, { bundlePath: join(parent, "Roundbook.app"), env });

test("personal root is private, marked and reusable", (t) => {
  const parent = realpathSync(tempHome(t));
  const home = openPersonal(parent);
  assert.equal(home, join(parent, "Interview Roundbook Personal"));
  assert.equal(PERSONAL_FLAVOR.bundleId, "com.interviewroundbook.personal");
  assert.equal(statSync(home).mode & 0o777, 0o700);
  assert.equal(statSync(join(home, PERSONAL_FLAVOR.marker)).mode & 0o777, 0o600);
  assert.equal(openPersonal(parent), home);
});

test("personal root refuses aliases, protected overlaps and unsafe existing directories", (t) => {
  const parent = realpathSync(tempHome(t));
  const alias = join(parent, "alias");
  symlinkSync(parent, alias);
  assert.throws(() => openPersonal(alias), /alias/);
  assert.throws(() => openPersonal(parent, { ROUNDBOOK_HOME: join(alias, PERSONAL_FLAVOR.directory, "profiles") }), /overlaps/);
  assert.throws(() => personalHome(parent, { bundlePath: join(parent, PERSONAL_FLAVOR.directory, "app"), env: {} }), /overlaps/);
  assert.throws(() => personalHome(parent, { bundlePath: parent, env: {} }), /overlaps/);
  const home = join(parent, PERSONAL_FLAVOR.directory);
  mkdirSync(home, { mode: 0o700 });
  assert.throws(() => openPersonal(parent), /personal workspace marker is missing/);
  writeFileSync(join(home, PERSONAL_FLAVOR.marker), "roundbook-personal-v1\n", { mode: 0o600 });
  chmodSync(home, 0o755);
  assert.throws(() => openPersonal(parent), /owner-only/);
  chmodSync(home, 0o700);
  chmodSync(join(home, PERSONAL_FLAVOR.marker), 0o644);
  assert.throws(() => openPersonal(parent), /marker/);
  rmSync(home, { recursive: true });
  symlinkSync(parent, home);
  assert.throws(() => openPersonal(parent), /owner-only/);
});

test("Electron data cannot be redirected outside the personal root", (t) => {
  const parent = realpathSync(tempHome(t));
  const home = openPersonal(parent);
  const data = join(home, "electron-data");
  symlinkSync(parent, data);
  assert.throws(() => personalElectronData(home), /owner-only/);
  unlinkSync(data);
  assert.equal(personalElectronData(home), data);
  assert.equal(statSync(data).mode & 0o777, 0o700);
});

test("personal root refuses an access control list", { skip: process.platform !== "darwin" }, (t) => {
  const parent = realpathSync(tempHome(t));
  const home = openPersonal(parent);
  execFileSync("chmod", ["+a", "everyone allow read", home]);
  assert.throws(() => openPersonal(parent), /access control list/);
});
