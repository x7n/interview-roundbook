// Intent: private work is served to this computer's own Roundbook page only.
import assert from "node:assert/strict";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { test } from "node:test";
import { startApp } from "./support.ts";

function ask(base: string, headers: Record<string, string>, method = "GET", path = "/api/board", host?: string): Promise<number | string> {
  return new Promise((resolve) => {
    const url = new URL(base);
    const req = request({ host: host ?? url.hostname, port: url.port, path, method, headers: { host: url.host, ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    req.on("error", (error: NodeJS.ErrnoException) => resolve(error.code!));
    req.end();
  });
}

test("requests from another site or under another name are refused", async (t) => {
  const { base } = await startApp(t);
  assert.equal(await ask(base, {}), 200);
  assert.equal(await ask(base, { origin: base, "sec-fetch-site": "same-origin" }), 200);
  assert.equal(await ask(base, { host: `roundbook.evil.example:${new URL(base).port}` }), 403);
  assert.equal(await ask(base, { origin: "https://evil.example" }, "POST", "/api/search"), 403);
  assert.equal(await ask(base, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" }), 403);
  assert.equal(await ask(base, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" }, "GET", "/api/backup"), 403);
});

test("the server cannot be reached from the network", async (t) => {
  const { base } = await startApp(t);
  const outside = Object.values(networkInterfaces()).flat().find((address) => address?.family === "IPv4" && !address.internal);
  if (!outside) return t.skip("this computer has no network address");
  assert.equal(await ask(base, {}, "GET", "/api/board", outside.address), "ECONNREFUSED");
});

test("the page may load nothing from outside", async (t) => {
  const { base } = await startApp(t);
  const policy = (await fetch(`${base}/api/workspace`)).headers.get("content-security-policy")!;
  assert.doesNotMatch(policy, /https?:|\*/);
  assert.match(policy, /default-src 'self'/);
});
