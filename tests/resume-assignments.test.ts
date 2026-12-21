// Intent: exercise the actual upload routes, including PDF text extraction and immutable versions.
import assert from "node:assert/strict";
import { test } from "node:test";
import { source, pdf } from "./fixtures/assignments.ts";
import { position, generalResume, startApp } from "./support.ts";
import { parseLines } from "../shared/lines.ts";
import { readJob } from "../shared/resumeJobs.ts";
import { readBasic } from "../shared/resumeBasic.ts";

function verify(body: string) {
  const lines = parseLines(body);
  const jobs = lines.flatMap((line, i) => (line.kind === "entry" ? [readJob(lines, i)] : []));
  const senior = "Senior Software Development Engineer";
  const mid = "Software Development Engineer II";
  assert.deepEqual(
    jobs.map((j) => [j.company, j.role, "team" in j ? j.team : "", j.location, j.start, j.end, j.achievements]),
    [
      ["Amazon", senior, "Payments Team", "Seattle, WA", "Jan 2023", "Present", "• Built settlement APIs.\n• Cut retries by 35%."],
      ["Amazon", senior, "Identity Team", "Seattle, WA", "2021", "Dec 2022", "• Moved authentication."],
      ["Amazon", mid, "Search Team", "Austin, TX", "2019", "2021", "• Indexed listings."],
      ["Amazon", mid, "Catalog Team", "Boston, MA", "2017", "2019", "• Validated feeds."],
      ["Amazon Web Services", "Cloud Engineer", "Compute Team", "Remote", "2015", "2017", "• Deployed clusters."],
    ],
  );
  assert.equal(readBasic(lines).email, "sam@example.org");
  assert.match(body, /Go, SQL/);
}
for (const ext of ["md", "pdf"])
  test(`nested employer, promotion and team boundaries survive ${ext} import, save and export`, async (t) => {
    const app = await startApp(t);
    const upload = async (file: Buffer, extension: string) => {
      const response = await app.raw("POST", "/api/resumes/import", {
        headers: { "x-file-name": "sample." + extension },
        body: new Uint8Array(file),
      });
      assert.equal(response.status, 200);
      return response.json();
    };
    const result = await upload(ext === "md" ? Buffer.from(source) : await pdf(source), ext);
    verify(result.text);
    const { versionId } = await app.api("POST", "/api/resumes", { name: "Platform", body: result.text, fileId: result.fileId });
    const saved = await app.api("GET", "/api/versions/" + versionId);
    verify(saved.body);
    verify((await upload(Buffer.from(saved.body), "markdown")).text);
    const exported = Buffer.from(await (await app.raw("GET", "/api/versions/" + versionId + "/pdf")).arrayBuffer());
    verify((await upload(exported, "pdf")).text);
  });

test("single-line roles inherit only explicit scope and a new employer resets it", async (t) => {
  const app = await startApp(t);
  const content = `# Alex Park
[Email](mailto:alex+jobs@example.org) | +49 30 555 1234 | Berlin, Germany

## Experience
Acorn Robotics Seattle, WA Jan 2018 - Present Senior Software Engineer Payments Team Jan 2022 - Present
- Built APIs.
Software Engineer II | Search Team | Jan 2018 - Dec 2021
- Indexed orders.
Software Engineer II at Acorn Robotics Europe | Berlin, Germany | 2016 - 2018
- Tested deployments.
## Skills
Rust`;
  const response = await app.raw("POST", "/api/resumes/import", { headers: { "x-file-name": "profile.markdown" }, body: content });
  const lines = parseLines((await response.json()).text);
  const jobs = lines.flatMap((line, i) => (line.kind === "entry" ? [readJob(lines, i)] : []));
  assert.deepEqual(
    jobs.map((j) => [j.company, j.role, j.team, j.location, j.start, j.end]),
    [
      ["Acorn Robotics", "Senior Software Engineer", "Payments Team", "Seattle, WA", "Jan 2022", "Present"],
      ["Acorn Robotics", "Software Engineer II", "Search Team", "Seattle, WA", "Jan 2018", "Dec 2021"],
      ["Acorn Robotics Europe", "Software Engineer II", undefined, "Berlin, Germany", "2016", "2018"],
    ],
  );
  const contact = readBasic(lines);
  assert.equal(contact.email, "alex+jobs@example.org");
  assert.equal(contact.phone, "+49 30 555 1234");
  assert.equal(contact.location, "Berlin, Germany");
  assert.equal(contact.headline, "");
});

test("deletion preserves submission history, siblings and version numbering", async t => {
  const app = await startApp(t);
  const job = await position(app, { company: "Sample", title: "Developer" });
  const first = await generalResume(app);
  const [resume] = await app.api("GET", "/api/resumes");
  const save = (parentId: string) => app.api("POST", "/api/resumes/" + resume.id + "/versions", { parentId, body: "# New" });
  const second = (await save(first)).versionId;
  const third = (await save(second)).versionId;
  await app.api("POST", "/api/positions/" + job.id + "/submissions", { resumeVersionId: first, submittedOn: "2026-12-10" });
  const detail = () => app.api("GET", "/api/positions/" + job.id);
  const before = (await detail()).submissions;
  assert.equal(before.length, 1);
  for (const id of [first, third]) {
    await app.api("DELETE", "/api/versions/" + id);
    assert.equal((await app.raw("GET", "/api/versions/" + id)).status, 404);
    assert.equal((await app.raw("DELETE", "/api/versions/" + id)).status, 404);
  }
  assert.deepEqual((await detail()).submissions, before);
  const saved = (await app.api("GET", "/api/resumes"))[0];
  assert.equal(saved.versions.length, 1);
  assert.equal(saved.versions[0].id, second);
  assert.equal(saved.versions[0].parent, null);
  assert.equal(saved.nextNumber, 4);
  const fourth = (await save(second)).versionId;
  assert.equal((await app.api("GET", "/api/versions/" + fourth)).label, "General v4");
});

test("deleting independent copies preserves the shared original until its last reference", async t => {
  const app = await startApp(t);
  const upload = await app.raw("POST", "/api/resumes/import", {
    headers: { "x-file-name": "sample.md" }, body: new TextEncoder().encode(source),
  });
  const { fileId, text } = await upload.json();
  const save = async (name: string) => (await app.api("POST", "/api/resumes", {
    name, role: "Backend", fileId, body: text,
  })).versionId;
  const original = await save("Original");
  const sibling = await save("Sibling");
  const [first] = await app.api("GET", "/api/resumes");
  await app.api("DELETE", "/api/versions/" + original);
  assert.equal((await app.raw("PATCH", "/api/resumes/" + first.id, {
    headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Stale" }),
  })).status, 404);
  assert.equal(await (await app.raw("GET", "/api/files/" + fileId)).text(), source);
  verify((await app.api("GET", "/api/versions/" + sibling)).body);
  await app.api("DELETE", "/api/versions/" + sibling);
  assert.equal((await app.raw("GET", "/api/files/" + fileId)).status, 404);
  assert.deepEqual(await app.api("GET", "/api/resumes"), []);
});

test("monthly assignments retain their location and team after Markdown and PDF export",async t=>{
  const app=await startApp(t);
  const upload=async(data:Buffer,ext:string)=>{
    const response=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"example."+ext},body:new Uint8Array(data)});
    assert.equal(response.status,200);
    return (await response.json()).text as string;
  };
  const input="# Alex Example\n## Experience\n### Acorn\n**Customer Trust**\n**Engineering Manager**\n__2022.7–Present (UK)__\n- **Built** a distributed system.";
  const check=(body:string)=>{
    assert.match(body,/### Engineering Manager, Acorn \| Team: Customer Trust \| UK \| 2022.7–Present/);
    assert.match(body,/distributed system/);
  };
  const body=await upload(Buffer.from(input),"md");
  check(body);
  check(await upload(Buffer.from(body),"md"));
  const {versionId}=await app.api("POST","/api/resumes",{name:"Example",body});
  const exported=await app.raw("GET","/api/versions/"+versionId+"/pdf");
  check(await upload(Buffer.from(await exported.arrayBuffer()),"pdf"));
});

import { multi, assignments } from "./fixtures/employers.ts";
for (const ext of ["md","pdf"]) test("every employer retains its own details through "+ext+" import and export",async t=>{
  const app=await startApp(t);
  async function upload(file:Buffer,type:string){
    const response=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"sample."+type},body:new Uint8Array(file)});
    assert.equal(response.status,200);
    return (await response.json()).text as string;
  }
  const body=ext==="md"?await upload(Buffer.from(multi),"md"):await upload(await pdf(multi.replace(/[*_]/g,"")),"pdf");
  function check(text:string,exported=false){
    const lines=parseLines(text);
    const jobs=lines.flatMap((l,i)=>l.kind==="entry"?[readJob(lines,i)]:[]);
    assert.deepEqual(jobs.map(j=>[j.company,j.team,j.role,j.start,j.end,j.location,j.achievements.match(/[A-D]\d{3}/g)?.join()]),assignments,text);
    assert.match(text,exported ? /## Technical Skills\s+- TypeScript, SQL/ : /## Skills\s+TypeScript, SQL/);
  }
  check(body);
  check(await upload(Buffer.from(body),"md"));
  const id=await generalResume(app,body);
  const exported=await app.raw("GET","/api/versions/"+id+"/pdf");
  check(await upload(Buffer.from(await exported.arrayBuffer()),"pdf"),true);
});

test("a new employer without a team cannot inherit the previous company, even at the section boundary", async t=>{
  const app=await startApp(t);
  const input=multi.replace("### Experience","### Work Experience")
    .replace("**Data Systems**\n**_Data Scientist_**","Data Scientist")
    .replace("_2014.1–2017.1 (Toronto, Canada)_","**Jan 2014–Jan 2017 (Toronto, Canada)**");
  for(const ext of ["md","pdf"]){
    const result=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"work."+ext},body:ext==="md"?input:new Uint8Array(await pdf(input.replace(/[*_]/g,"")))});
    const lines=parseLines((await result.json()).text);
    const jobs=lines.flatMap((line,i)=>line.kind==="entry"?[readJob(lines,i)]:[]);
    assert.equal(jobs.length,4,JSON.stringify(jobs));
    assert.deepEqual(jobs.at(-1),{company:"Cedar Research",role:"Data Scientist",start:"Jan 2014",end:"Jan 2017",location:"Toronto, Canada",achievements:"• Improved forecasts D404."});
  }
});

test("unheaded technical lists and labeled categories stay separate from education",async t=>{
 const app=await startApp(t);
 for(const list of ["Python, Go, SQL","- Python\n- Go\n- SQL","Programming languages: Python, Go, SQL"]){
  const input="# Taylor\n## Education\nDegree pending\n"+list+"\nCertifications: Cloud associate";
  for(const ext of ["md","pdf"]){
    const result=await app.raw("POST","/api/resumes/import",{headers:{"x-file-name":"profile."+ext},body:ext==="md"?input:new Uint8Array(await pdf(input))});
    const {text}=await result.json();
    assert.match(text,/Degree pending\s+## Technical Skills\s+[^#]*Python[^#]*Go[^#]*SQL\s+## Certifications\s+Cloud associate/);
  }
 }
});
