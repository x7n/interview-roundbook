// Intent: INR-40 seeds an independent search list once and preserves removals and saved work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { recordedWeb, startApp } from "./support.ts";

test("search list seeds enabled boards once and keeps removal across reopening", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await app.api("POST", "/api/sources", { url: "https://job-boards.greenhouse.io/alderlabs" });
  await app.api("POST", "/api/sources", { url: "https://jobs.lever.co/finchworks" });
  await app.api("PUT", "/api/sources/lever%3Afinchworks", { enabled: false });
  await app.api("PUT", "/api/sources/greenhouse%3Astripe", { enabled: false });
  const companiesBefore = await app.api("GET", "/api/companies");
  await assert.rejects(app.api("PUT", "/api/search/companies", { companies: [{ id: "manual", name: "Harbor Data", sourceId: null, careersUrl: "https://user:password@careers.harbordata.example" }] }), { status: 400 });
  const list = await app.api<any[]>("GET", "/api/search/companies");
  assert.equal(list.length, 30);
  assert.equal(list.some((entry) => entry.sourceId === "greenhouse:stripe" || entry.sourceId === "lever:finchworks"), false);
  assert.equal(list.some((entry) => entry.sourceId === "greenhouse:alderlabs"), true);
  const removed = list[0];
  await app.api("PUT", "/api/search/companies", { companies: list.slice(1) });
  await app.api("PUT", "/api/sources/greenhouse%3Astripe", { enabled: true });
  const { dir, profile } = app.workspace;
  await app.stop();
  const reopened = await startApp(t, { home: dir.replace(/\/profiles\/.*$/, ""), profile });
  const after = await reopened.api<any[]>("GET", "/api/search/companies");
  assert.equal(after.length, 29);
  assert.equal(after.some((entry) => entry.id === removed.id || entry.sourceId === "greenhouse:stripe"), false);
  assert.deepEqual(await reopened.api("GET", "/api/companies"), companiesBefore);
  await reopened.api("PUT", "/api/search/companies", { companies: [...after, removed, { id: "manual-harbor", name: "Harbor Data", sourceId: null, careersUrl: "https://careers.harbordata.example" }] });
  assert.equal((await reopened.api<any[]>("GET", "/api/search/companies")).length, 31);
  assert.deepEqual(await reopened.api("GET", "/api/companies"), companiesBefore);
});
