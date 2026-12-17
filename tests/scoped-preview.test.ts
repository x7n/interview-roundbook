// Intent: INR-40 requires explicit source scope and no saved openings or applications from a preview.
import assert from "node:assert/strict";
import { test } from "node:test";
import { greenhouseDetail, greenhouseJob, greenhouseOther, jobPage, leverJob } from "./fixtures/postings.ts";
import { position, recordedWeb, startApp } from "./support.ts";

const stripe = "https://boards-api.greenhouse.io/v1/boards/stripe/jobs";

test("a scoped preview requests only its chosen board and writes no saved work", async (t) => {
  const web = recordedWeb({
    [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) },
    [`${stripe}/8955474002`]: { status: 200, contentType: "application/json", body: JSON.stringify(greenhouseDetail) },
  });
  const app = await startApp(t, { transport: web.transport });
  const beforePostings = await app.api("GET", "/api/postings");
  const beforePositions = await app.api("GET", "/api/applications");
  const list = await app.api<any[]>("GET", "/api/search/companies");
  await app.api("PUT", "/api/search/companies", { companies: list.filter((item) => item.sourceId !== "greenhouse:stripe") });
  const preview = await app.api("POST", "/api/search/preview", { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer", location: "", keywords: "" });
  assert.deepEqual(preview.sources.map((source: any) => [source.id, source.state, source.postings.length]), [["greenhouse:stripe", "done", 1]]);
  assert.deepEqual(web.requests.filter((request) => !request.url.endsWith("/robots.txt")).map((request) => request.url), [stripe]);
  assert.deepEqual(await app.api("GET", "/api/postings"), beforePostings);
  assert.deepEqual(await app.api("GET", "/api/applications"), beforePositions);
  assert.equal((await app.api<any[]>("GET", "/api/search/companies")).some((item) => item.sourceId === "greenhouse:stripe"), false);
  const saved = await app.api("POST", `/api/search/preview/${preview.sources[0].postings[0].id}/save`);
  assert.equal(saved.triage, "reviewing");
  assert.equal((await app.api<any[]>("GET", "/api/postings")).length, 1);
  const applications = await app.api<any>("GET", "/api/applications");
  assert.deepEqual(applications.applied, []);
  assert.deepEqual(applications.notApplied.map((item: any) => item.kind), ["posting"]);
  const tracked = await app.api<{ positions: string[] }>("POST", "/api/postings/triage", { ids: [saved.id], triage: "interested" });
  const position = await app.api<any>("GET", `/api/positions/${tracked.positions[0]}`);
  assert.equal(position.status, "Interested");
});

test("search preview preserves saved openings and application history", async (t) => {
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) } });
  const app = await startApp(t, { transport: web.transport });
  const existing = await position(app, { company: "Harbor Data", title: "Platform Engineer", description: "Keep the platform running." });
  const postings = await app.api("GET", "/api/postings");
  const application = await app.api("GET", `/api/positions/${existing.id}`);
  await app.api("POST", "/api/search/preview", { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer" });
  assert.deepEqual(await app.api("GET", "/api/postings"), postings);
  assert.deepEqual(await app.api("GET", `/api/positions/${existing.id}`), application);
});

test("a repeated preview reports cached data and a fresh check reports failure without changing saved work", async (t) => {
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) } });
  const app = await startApp(t, { transport: web.transport });
  const request = { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer" };
  const first = await app.api<any>("POST", "/api/search/preview", request);
  assert.equal(first.sources[0].state, "done");
  web.set(stripe, { status: 503, body: "" });
  const cached = await app.api<any>("POST", "/api/search/preview", request);
  assert.equal(cached.sources[0].cached, true);
  assert.equal(cached.sources[0].checkedAt, first.sources[0].checkedAt);
  assert.equal(web.requests.filter((request) => request.url === stripe).length, 1);
  const second = await app.api<any>("POST", "/api/search/preview", { ...request, fresh: true });
  assert.equal(second.sources[0].state, "failed");
  assert.equal(web.requests.filter((request) => request.url === stripe).length, 2);
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
});

test("list search keeps each company's Goal role while other companies use selected roles", async (t) => {
  const web = recordedWeb({
    [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob, greenhouseOther] }) },
    "https://api.lever.co/v0/postings/palantir?mode=json": { status: 200, contentType: "application/json", body: JSON.stringify([leverJob]) },
  });
  const app = await startApp(t, { transport: web.transport });
  const result = await app.api<any>("POST", "/api/search/preview", {
    sourceIds: ["greenhouse:stripe", "lever:palantir"], roles: ["Backend Engineer"],
    sourceRoles: { "greenhouse:stripe": ["Account Executive"] },
  });
  assert.deepEqual(result.sources.map((source: any) => source.postings.map((posting: any) => posting.title)), [["Account Executive"], ["Back-end Developer"]]);
  assert.deepEqual((await app.api<any>("GET", "/api/workspace")).lastSearch.roles, ["Backend Engineer"]);
  const excluded = await app.api<any>("POST", "/api/search/preview", { sourceIds: ["greenhouse:stripe"], roles: ["Backend Engineer"], sourceRoles: { "greenhouse:stripe": [] } });
  assert.deepEqual(excluded.sources[0].postings, []);
});

test("saving verified duplicate previews preserves their original links and rejects ambiguous matches", async (t) => {
  const alternate = { ...greenhouseJob, id: 8955474003, absolute_url: "https://job-boards.greenhouse.io/alderlabs/jobs/8955474003" };
  const different = { ...greenhouseJob, id: 8955474004, requisition_id: "7469", absolute_url: "https://job-boards.greenhouse.io/alderlabs/jobs/8955474004" };
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob, alternate, different] }) } });
  const app = await startApp(t, { transport: web.transport });
  const result = await app.api<any>("POST", "/api/search/preview", { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer" });
  const [first, second, third] = result.sources[0].postings;
  await assert.rejects(app.api("POST", `/api/search/preview/${first.id}/save-group`, { alternateIds: [third.id] }), { status: 400 });
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
  const saved = await app.api<any>("POST", `/api/search/preview/${first.id}/save-group`, { alternateIds: [second.id] });
  assert.deepEqual(saved.sourceReferences.map((ref: any) => ref.url), ["https://job-boards.greenhouse.io/alderlabs/jobs/8955474002", "https://job-boards.greenhouse.io/alderlabs/jobs/8955474003"]);
  const detail = await app.api<any>("GET", `/api/postings/${saved.id}`);
  assert.deepEqual(detail.sourceReferences, saved.sourceReferences);
});

test("discovery sends only role and keywords to the chosen feed", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  const preview = await app.api("POST", "/api/search/preview", { sourceIds: ["himalayas"], role: "Backend Engineer", location: "Seattle", keywords: "retries" });
  assert.equal(preview.sources[0].state, "done");
  assert.deepEqual(web.requests.filter((request) => !request.url.endsWith("/robots.txt")).map((request) => decodeURIComponent(request.url)), ["https://himalayas.app/jobs/api/search?q=Backend Engineer retries"]);
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
});

test("an employer-confirmed closed posting cannot start a new application", async (t) => {
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [{ ...greenhouseJob, absolute_url: "https://job-boards.greenhouse.io/stripe/jobs/8955474002" }] }) } });
  const app = await startApp(t, { transport: web.transport });
  const preview = await app.api<any>("POST", "/api/search/preview", { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer" });
  const saved = await app.api<any>("POST", `/api/search/preview/${preview.sources[0].postings[0].id}/save`);
  await assert.rejects(app.api("POST", "/api/postings/triage", { ids: [saved.id], triage: "interested" }), { status: 409 });
  assert.equal((await app.api<any>("GET", `/api/postings/${saved.id}`)).availability, "closed");
  const before = await app.api<any>("GET", `/api/postings/${saved.id}`);
  const pasted = await app.api<any>("POST", "/api/search/manual-preview", { company: "Stripe", title: "New title", location: "Remote", url: before.url, description: "Replacement" });
  await assert.rejects(app.api("POST", `/api/search/preview/${pasted.id}/save`), { status: 409 });
  await app.api("POST", `/api/search/preview/${preview.sources[0].postings[0].id}/save`);
  assert.deepEqual(await app.api<any>("GET", `/api/postings/${saved.id}`), before);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
});

test("a public posting URL is previewed without saving it", async (t) => {
  const url = "https://careers.harbordata.example/jobs/platform";
  const web = recordedWeb({ [url]: { status: 200, contentType: "text/html", body: jobPage("Platform Engineer") } });
  const app = await startApp(t, { transport: web.transport });
  const preview = await app.api<any>("POST", "/api/search/manual-preview", { url });
  assert.deepEqual([preview.company, preview.title, preview.url], ["Harbor Data", "Platform Engineer", url]);
  assert.deepEqual(web.requests.filter((request) => !request.url.endsWith("/robots.txt")).map((request) => request.url), [url]);
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  await assert.rejects(app.api("POST", "/api/search/manual-preview", { url: "https://user:password@careers.harbordata.example/jobs/platform" }), { status: 400 });
  const saved = await app.api<any>("POST", `/api/search/preview/${preview.id}/save`);
  app.workspace.db.prepare("UPDATE postings SET last_checked_at = ? WHERE id = ?").run("2026-12-08T00:00:00.000Z", saved.id);
  web.set(url, { status: 404, body: "" });
  const checked = await app.api<any>("POST", `/api/postings/${saved.id}/check`);
  assert.equal(checked.availability, "unverified");
  assert.equal(checked.lastCheckedAt, "2026-12-08T00:00:00.000Z");
});

test("pasted text stays temporary and unverified until saved", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  const preview = await app.api<any>("POST", "/api/search/manual-preview", { company: "Harbor Data", title: "Platform Engineer", location: "Remote", description: "Keep the platform running." });
  assert.equal(preview.checkedAt, null);
  assert.equal(preview.remote, true);
  assert.deepEqual(web.requests, []);
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
  const saved = await app.api<any>("POST", `/api/search/preview/${preview.id}/save`);
  assert.equal(saved.availability, "unverified");
  assert.deepEqual(await app.api("GET", "/api/companies"), []);
});

test("preview refuses missing, unknown, duplicate and mixed scopes before any request", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  for (const sourceIds of [undefined, [], ["unknown"], ["greenhouse:stripe", "greenhouse:stripe"], ["greenhouse:stripe", "himalayas"]]) {
    await assert.rejects(app.api("POST", "/api/search/preview", { sourceIds, role: "Backend Engineer" }), { status: 400 });
  }
  await assert.rejects(app.api("POST", "/api/search", { role: "Backend Engineer" }), { status: 404 });
  assert.deepEqual(web.requests, []);
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
});

test("a fresh complete employer board closes only its saved missing openings", async (t) => {
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob, greenhouseOther] }) } });
  const app = await startApp(t, { transport: web.transport });
  const request = { sourceIds: ["greenhouse:stripe"], role: "" };
  const found = await app.api<any>("POST", "/api/search/preview", request);
  const first = await app.api<any>("POST", `/api/search/preview/${found.sources[0].postings[0].id}/save`);
  const second = await app.api<any>("POST", `/api/search/preview/${found.sources[0].postings[1].id}/save`);
  const unrelated = await position(app, { company: "Harbor Data", title: "Platform Engineer" });
  const before = await app.api<any>("GET", `/api/positions/${unrelated.id}`);
  web.set(stripe, { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseOther] }) });
  await app.api("POST", "/api/search/preview", request);
  assert.equal((await app.api<any>("GET", `/api/postings/${first.id}`)).availability, "open");
  await app.api("POST", "/api/search/preview", { ...request, role: "Backend Engineer", fresh: true });
  assert.equal((await app.api<any>("GET", `/api/postings/${first.id}`)).availability, "closed");
  assert.equal((await app.api<any>("GET", `/api/postings/${second.id}`)).availability, "open");
  assert.deepEqual(await app.api<any>("GET", `/api/positions/${unrelated.id}`), before);
  assert.equal((await app.api<any[]>("GET", "/api/postings")).length, 3);
  web.set(stripe, { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob, greenhouseOther] }) });
  await app.api("POST", "/api/search/preview", { ...request, fresh: true });
  assert.equal((await app.api<any>("GET", `/api/postings/${first.id}`)).availability, "open");
});

test("a failed employer-board search marks its saved openings unverified without closing them", async (t) => {
  const web = recordedWeb({ [stripe]: { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) } });
  const app = await startApp(t, { transport: web.transport });
  const request = { sourceIds: ["greenhouse:stripe"], role: "Backend Engineer" };
  const found = await app.api<any>("POST", "/api/search/preview", request);
  const saved = await app.api<any>("POST", `/api/search/preview/${found.sources[0].postings[0].id}/save`);
  web.set(stripe, { status: 503, body: "" });
  const failed = await app.api<any>("POST", "/api/search/preview", { ...request, fresh: true });
  assert.equal(failed.sources[0].state, "failed");
  assert.equal((await app.api<any>("GET", `/api/postings/${saved.id}`)).availability, "unverified");
  assert.equal((await app.api<any[]>("GET", "/api/postings")).length, 1);
  web.set(stripe, { status: 200, contentType: "application/json", body: JSON.stringify({ jobs: [greenhouseJob] }) });
  await app.api("POST", "/api/search/preview", request);
  assert.equal((await app.api<any>("GET", `/api/postings/${saved.id}`)).availability, "unverified");
  const recovered = await app.api<any>("POST", "/api/search/preview", { ...request, fresh: true });
  const reopened = await app.api<any>("GET", `/api/postings/${saved.id}`);
  assert.equal(reopened.availability, "open");
  assert.equal(reopened.lastCheckedAt, recovered.sources[0].checkedAt);
});
