// Intent: the personal Mac release must retain its version-matched third-party notices.
import assert from "node:assert/strict";
import { copyFileSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import { tempHome } from "./support.ts";

const require = createRequire(import.meta.url);
const { verifyNoticeFiles } = require("../scripts/personal-notices.mjs") as {
  verifyNoticeFiles(directory: string, expected: Map<string, string>): void;
};
const policy = require("../release/notices/sources.json");

test("notice verification rejects missing and substituted files for the reviewed Excalidraw version", (t) => {
  const directory = tempHome(t);
  const [{ file, sha256 }] = policy.packages["@excalidraw/excalidraw@0.18.1"].notices;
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
