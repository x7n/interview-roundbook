// Intent: INR-47 requires a separate personal bundle without changing the fixture target or invoking signing.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const personal = require("../forge.personal.config.cjs");
const fixture = require("../forge.config.cjs");
const { releaseIdentity } = require("../desktop/release-identity.cjs") as { releaseIdentity: (metadata: { version: string; roundbookSource?: { commit: string } }) => string };

test("personal packaging tags only the copied manifest and leaves fixture identity separate", (t) => {
  const root = tempHome(t);
  const manifest = join(root, "package.json");
  copyFileSync("package.json", manifest);
  personal.packagerConfig.afterCopy[0]({ buildPath: root });
  const copied = JSON.parse(readFileSync(manifest, "utf8"));
  const original = JSON.parse(readFileSync("package.json", "utf8"));
  assert.equal(copied.roundbookFlavor, "personal");
  assert.equal(original.roundbookFlavor, undefined);
  assert.equal(copied.version, original.version);
  assert.equal(copied.roundbookSource.commit, execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim());
  assert.equal(copied.roundbookSource.dirty, execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim().length > 0);
  assert.equal(personal.packagerConfig.buildVersion, releaseIdentity(copied));
  assert.equal(releaseIdentity(original), original.version);
  assert.notEqual(releaseIdentity(copied), releaseIdentity({ ...copied, roundbookSource: { commit: execFileSync("git", ["rev-parse", "HEAD^"], { encoding: "utf8" }).trim() } }));
  assert.equal(personal.packagerConfig.ignore, fixture.packagerConfig.ignore);
  assert.equal(personal.packagerConfig.appBundleId, "com.interviewroundbook.personal");
  assert.notEqual(personal.packagerConfig.name, fixture.packagerConfig.name);
  assert.equal(personal.packagerConfig.osxSign, false);
  assert.equal(personal.packagerConfig.asarIntegrityDigest, false);
});
