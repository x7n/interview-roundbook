// Intent: the browser-only CI gate explicitly classifies every unit and API test without running native tests.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

test("the browser gate classifies every test exactly once", () => {
  const manifest = JSON.parse(readFileSync(new URL("./browser-test-manifest.json", import.meta.url), "utf8")) as { browser: string[]; native: string[] };
  const classified = [...manifest.browser, ...manifest.native];
  assert.equal(new Set(classified).size, classified.length);
  assert.deepEqual(classified.sort(), readdirSync(new URL(".", import.meta.url)).filter((file) => file.endsWith(".test.ts")).sort());
  assert.ok(manifest.browser.includes("browser-manifest.test.ts"));
});
