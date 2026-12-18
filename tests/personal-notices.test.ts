// Intent: the personal Mac release must retain its version-matched third-party notices.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const { verifyNoticeFiles } = require("../scripts/personal-notices.mjs") as {
  verifyNoticeFiles(directory: string, expected: Map<string, string>): void;
};
type Notice = { file: string; sha256: string };
const policy = require("../release/notices/sources.json") as {
  electron: { version: string };
  excalidraw: { integrity: string; fonts: Record<string, { notices?: Notice[] }> };
  packages: Record<string, { integrity: string; notices?: Notice[] }>;
};
const lock = require("../package-lock.json").packages as Record<string, { name?: string; version?: string; integrity?: string }>;

test("release notice sources match the locked versions and retained notice bytes", () => {
  assert.equal(policy.electron.version, lock["node_modules/electron"]?.version, "Electron credits version");
  assert.equal(policy.excalidraw.integrity, lock["node_modules/@excalidraw/excalidraw"]?.integrity, "Excalidraw font source integrity");
  const integrities = new Map<string, Set<string>>();
  for (const [location, entry] of Object.entries(lock)) {
    if (!location || !entry.version || !entry.integrity) continue;
    const name = entry.name ?? location.split("node_modules/").at(-1);
    const key = `${name}@${entry.version}`;
    if (!integrities.has(key)) integrities.set(key, new Set());
    integrities.get(key)!.add(entry.integrity);
  }
  for (const [key, review] of Object.entries(policy.packages)) {
    assert.deepEqual(integrities.get(key), new Set([review.integrity]), `Reviewed tarball for ${key}`);
  }
  for (const [component, review] of [...Object.entries(policy.packages), ...Object.entries(policy.excalidraw.fonts)]) {
    for (const { file, sha256 } of review.notices ?? []) {
      const bytes = readFileSync(join("release/notices", file));
      assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, `Retained notice for ${component}: ${file}`);
    }
  }
});

test("notice verification rejects missing and substituted files for the reviewed Excalidraw version", (t) => {
  const directory = tempHome(t);
  const notice = policy.packages[`@excalidraw/excalidraw@${lock["node_modules/@excalidraw/excalidraw"]?.version}`]?.notices?.[0];
  assert.ok(notice);
  const { file, sha256 } = notice;
  const expected = new Map<string, string>([[file, sha256]]);
  const destination = join(directory, file);
  const saved = join(directory, "Radix-MIT.txt");
  copyFileSync(join("release/notices", file), destination);
  assert.doesNotThrow(() => verifyNoticeFiles(directory, expected));
  renameSync(destination, saved);
  assert.throws(() => verifyNoticeFiles(directory, expected), /missing, extra, or altered/);
  copyFileSync("release/notices/Radix-MIT.txt", saved);
  renameSync(saved, destination);
  assert.throws(() => verifyNoticeFiles(directory, expected), /missing, extra, or altered/);
});
