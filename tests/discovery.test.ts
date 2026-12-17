// Intent: search public job sources on demand, within their access rules,
// sending nothing private; keep the source and last check, remove duplicates,
// and tell closed postings from unverified ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { allowsPath, httpsTransport, isPublicAddress, parseRobots, PublicClient } from "../server/discovery/client.ts";
import { boardFromUrl, canonicalUrl, fromAshby, fromLever } from "../server/discovery/sources.ts";
import { employerRounds, htmlToText } from "../server/discovery/text.ts";
import { ashbyJob, jobPage, leverJob } from "./fixtures/postings.ts";
import { generalResume, position, preview, recordedWeb, startApp, useBoards } from "./support.ts";

const ALDER = "https://job-boards.greenhouse.io/alderlabs";
const ALDER_API = "https://boards-api.greenhouse.io/v1/boards/alderlabs/jobs";

test("explicit previews find matching openings on separate feeds and employer boards without saving them", async (t) => {
  const app = await startApp(t);
  await useBoards(app, ALDER, "https://jobs.lever.co/finchworks", "https://jobs.ashbyhq.com/reedhealth");
  const boards = await preview(app, ["greenhouse:alderlabs", "lever:finchworks", "ashby:reedhealth"], { role: "Backend Engineer" });
  const feeds = await preview(app, ["himalayas", "arbeitnow", "jobicy"], { role: "Backend Engineer" });
  assert.ok([...boards.sources, ...feeds.sources].every((source) => source.state === "done"));
  const found = [...boards.sources, ...feeds.sources].flatMap((source) => source.postings);
  assert.deepEqual(found.map((p) => [p.company, p.title]).sort(), [
    ["Alder Labs", "Senior Backend Engineer"],
    ["Finchworks", "Back-end Developer"],
    ["Vale Studio", "Senior Back-end Developer"],
  ]);
  assert.ok(found.every((p) => p.url?.startsWith("https://")));
  assert.deepEqual(await app.api("GET", "/api/postings"), []);
  const west = await preview(app, ["greenhouse:alderlabs", "lever:finchworks", "ashby:reedhealth"], { role: "Backend Engineer", location: "Seattle", keywords: "PostgreSQL" });
  assert.deepEqual(west.sources.filter((source) => source.postings.length > 0).map((source) => source.name), ["Finchworks"]);
});

test("nothing private leaves during discovery", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await generalResume(app, "# Maya Okafor\n\nsecret-resume-line");
  await app.api("PUT", "/api/questions/screen-owned-project/answer", { body: "secret-answer" });
  await position(app, { company: "Private Target Inc", title: "Platform Engineer" });
  await useBoards(app, ALDER);
  const run = await preview(app, ["greenhouse:alderlabs"], { role: "Backend Engineer", location: "Remote", keywords: "retries" });
  await preview(app, ["himalayas", "arbeitnow", "jobicy"], { role: "Backend Engineer", location: "Remote", keywords: "retries" });
  assert.deepEqual(run.sources.flatMap((source) => source.postings.map((p) => p.company)), ["Alder Labs"]);
  for (const { url, headers } of web.requests) {
    assert.deepEqual(headers, { "user-agent": "InterviewRoundbook/0.1", accept: "application/json, text/html;q=0.9, text/plain;q=0.8" });
    assert.doesNotMatch(decodeURIComponent(url), /secret|maya|private target/i);
  }
  const withQuery = web.requests.filter((request) => /backend|retries/i.test(decodeURIComponent(request.url)));
  assert.deepEqual(withQuery.map((request) => new URL(request.url).host), ["himalayas.app"]);
});

test("a preview that still lists a saved posting leaves it intact before an explicit check closes it", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await useBoards(app, ALDER);
  const found = await preview(app, ["greenhouse:alderlabs"], { role: "Backend Engineer" });
  const first = await app.api("POST", `/api/search/preview/${found.sources[0]!.postings[0]!.id}/save`);
  const { positions } = await app.api("POST", "/api/postings/triage", { ids: [first.id], triage: "interested" });
  const before = await app.api("GET", `/api/postings/${first.id}`);
  await preview(app, ["greenhouse:alderlabs"], { role: "Backend Engineer" });
  assert.deepEqual(await app.api("GET", `/api/postings/${first.id}`), before);
  web.set(`${ALDER_API}/8955474002`, { status: 404, body: "" });
  const closed = await app.api("POST", `/api/postings/${first.id}/check`);
  assert.equal(closed.availability, "closed");
  const kept = await app.api("GET", `/api/positions/${positions[0]}`);
  assert.match(kept.description, /reliable delivery between services/);
  assert.equal(kept.status, "Interested");
});

test("a source that fails leaves its postings unverified, not closed", async (t) => {
  const web = recordedWeb();
  const app = await startApp(t, { transport: web.transport });
  await useBoards(app, ALDER);
  const found = await preview(app, ["greenhouse:alderlabs"], { role: "Backend Engineer" });
  const { id } = await app.api("POST", `/api/search/preview/${found.sources[0]!.postings[0]!.id}/save`);
  web.set(`${ALDER_API}/8955474002`, { status: 503, body: "" });
  assert.equal((await app.api("POST", `/api/postings/${id}/check`)).availability, "unverified");
  web.set(`${ALDER_API}/8955474002`, { status: 404, body: "" });
  assert.equal((await app.api("POST", `/api/postings/${id}/check`)).availability, "closed");
});

test("a single posting can be added by address or pasted, and only once", async (t) => {
  const url = "https://careers.harbordata.example/jobs/platform?utm_source=mail";
  const web = recordedWeb({ [url.replace("?utm_source=mail", "")]: { status: 200, contentType: "text/html", body: jobPage("Platform Engineer") } });
  const app = await startApp(t, { transport: web.transport });
  const read = async (address: string) => app.api("POST", "/api/search/manual-preview", { url: address });
  const save = async (id: string) => app.api("POST", `/api/search/preview/${id}/save`);
  const added = await save((await read(url)).id);
  assert.deepEqual([added.company, added.title, added.location, added.triage], ["Harbor Data", "Platform Engineer", "Boston, MA, US", "reviewing"]);
  assert.equal(added.description, "Keep the platform running.\n\n- Five years with Linux");
  assert.equal((await save((await read(url)).id)).id, added.id);
  const pasted = await app.api("POST", "/api/search/manual-preview", { company: "Harbor Data", title: "Platform", url, location: "", description: "" });
  await assert.rejects(save(pasted.id), { status: 409 });
  await assert.rejects(read("http://careers.example/1"), /HTTPS address/);
  await assert.rejects(app.api("POST", "/api/postings/url", { url }), { status: 404 });
  await assert.rejects(app.api("POST", "/api/postings/paste", {}), { status: 404 });
});

test("robots rules decide what is read: longest match wins and the delay is honored", () => {
  // The rules Himalayas, Lever and Jobicy published on 2026-12-14, shortened.
  const himalayas = parseRobots("User-Agent: *\nAllow: /\nDisallow: /apply\nDisallow: /jobs?q=\nDisallow: /jobs*&page=\n");
  assert.equal(allowsPath(himalayas, "/jobs/api/search?q=backend"), true);
  assert.equal(allowsPath(himalayas, "/jobs/api/search?q=backend&page=2"), false);
  assert.equal(allowsPath(himalayas, "/jobs?q=backend"), false);
  assert.equal(parseRobots("User-agent: *\nAllow: /\nCrawl-delay: 3").gapMs, 3000);
  assert.equal(allowsPath(parseRobots("User-agent: *\nDisallow: /feed$"), "/feeds"), true);
  const named = parseRobots("User-agent: *\nAllow: /\n\nUser-agent: InterviewRoundbook\nDisallow: /\n");
  assert.equal(allowsPath(named, "/anything"), false);
});

test("a page the site closes to crawlers is never requested", async () => {
  const web = recordedWeb({
    "https://closed.example/robots.txt": { status: 200, body: "User-agent: *\nDisallow: /" },
    "https://failing.example/robots.txt": { status: 500, body: "" },
    "https://hop.example/job": { status: 302, location: "https://closed.example/job", body: "" },
  });
  const client = new PublicClient(web.transport, 0);
  for (const url of ["https://closed.example/job", "https://failing.example/job", "https://hop.example/job"]) {
    await assert.rejects(client.get(url), /not to open this page/);
  }
  const opened = web.requests.map((request) => request.url).filter((url) => !url.endsWith("/robots.txt"));
  assert.deepEqual(opened, ["https://hop.example/job"]);
});

test("requests to one site are spaced out", async () => {
  const starts: number[] = [];
  const client = new PublicClient(async () => (starts.push(performance.now()), { status: 200, body: "" }), 40);
  await Promise.all([client.get("https://jobs.example/1"), client.get("https://jobs.example/2")]);
  assert.equal(starts.length, 3);
  // Timers may fire a fraction of a millisecond early.
  for (const index of [1, 2]) assert.ok(starts[index]! - starts[index - 1]! >= 38);
});

test("addresses on this computer or its network are refused", async () => {
  for (const address of ["127.0.0.1", "10.0.0.8", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["93.184.215.14", "2606:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
  for (const url of ["https://127.0.0.1/", "https://localhost/", "https://[::1]/"]) await assert.rejects(httpsTransport(url, {}), /public web addresses/);
});

test("rounds listed by the employer are read, and loose mentions are not", () => {
  assert.deepEqual(employerRounds(fromAshby("ashby:reedhealth", "Reed Health", ashbyJob).description), [
    "Intro Call", "Data Modeling Exercise", "Technical Deep Dive", "Team Interview",
  ]);
  // The ways real postings mention a process without listing its rounds.
  for (const text of [
    "Our hiring process is accessible to everyone.\n\nBenefits\n- Paid leave\n- Equipment budget",
    "What you will do\n- Coordinate interview processes\n- Schedule interviews",
    "Hiring process: read how we hire on our site\n\n- How we work: designing remote work\n- Why we do trials",
  ]) assert.deepEqual(employerRounds(text), []);
});

test("posting text keeps its lists and drops its markup", () => {
  assert.equal(htmlToText("&lt;p&gt;Fish &amp;amp; chips&lt;/p&gt;&lt;ul&gt;&lt;li&gt;&lt;p&gt;One&lt;/p&gt;&lt;/li&gt;&lt;li&gt;Two&lt;/li&gt;&lt;/ul&gt;"), "Fish & chips\n\n- One\n\n- Two");
  assert.equal(htmlToText("<script>alert(1)</script><p>Safe &lt;b&gt; text</p>"), "Safe <b> text");
  assert.equal(
    fromLever("lever:finchworks", "Finch Works", leverJob).description,
    "Finch Works plans delivery routes.\n\nYou will join a team of five.\n\nSkill set:\n- 3+ years of backend experience\n- Comfortable with PostgreSQL\n\nWe reply to every application.",
  );
});

test("careers addresses are recognized and campaign links collapse to one address", () => {
  assert.deepEqual(boardFromUrl("https://boards.greenhouse.io/alderlabs/jobs/42"), { kind: "greenhouse", token: "alderlabs", jobId: "42" });
  assert.deepEqual(boardFromUrl("https://jobs.ashbyhq.com/Reed%20Health"), { kind: "ashby", token: "Reed Health", jobId: null });
  assert.equal(boardFromUrl("https://greenhouse.io.evil.example/alderlabs"), null);
  assert.equal(boardFromUrl("https://jobs.ashbyhq.com/%zz"), null);
  assert.equal(canonicalUrl("https://jobs.example/a/?utm_campaign=x&id=7&gh_src=1#apply"), "https://jobs.example/a?id=7");
});
