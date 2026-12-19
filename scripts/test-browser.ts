import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("../tests/browser-test-manifest.json", import.meta.url), "utf8")) as { browser: string[] };
const result = spawnSync(process.execPath, ["--test", ...manifest.browser.map((file) => `tests/${file}`)], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
