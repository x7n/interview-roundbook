import { useState } from "react";
import "./research.css";
import { canonicalResearchUrl, researchCategory, type EvidenceKind, type ResearchItem, type ResearchSource, type SavedResearch } from "../../shared/research.ts";
import type { CompanyDetail, QuestionSummary, Stage } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { Button, ConfirmButton, Dialog, Field, Select, today, useAction } from "./ui.tsx";

const topics: [Stage, string][] = [["behavioral", "Behavioral"], ["system-design", "System Design"], ["coding", "Coding"]];
const sites = [
  ["Question web search", ""], ["Hello Interview", "hellointerview.com"], ["PracHub", "prachub.com"],
  ["ShowOffer", "showoffer.io"], ["LeetCode", "leetcode.com"],
] as const;
const blankSource = (): ResearchSource => ({ name: "", url: "", checkedOn: today(), interviewDate: "", postDate: "", employer: "", role: "", level: "", stage: "", theme: "" });
const blank = (): ResearchItem => ({ selected: false, kind: "value", evidence: "official-value", label: "", note: "", permission: "original", source: blankSource(), stage: "", questionId: "" });
const normalize = (s: string) => s.toLocaleLowerCase().replace(/[\p{P}\p{S}\s]+/gu, " ").trim();

function sameItem(a: ResearchItem, b: ResearchItem): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "reference") {
    try { return !!a.source.url && canonicalResearchUrl(a.source.url) === canonicalResearchUrl(b.source.url) && a.source.employer.trim().toLocaleLowerCase() === b.source.employer.trim().toLocaleLowerCase() && normalize(a.source.theme) === normalize(b.source.theme) && a.source.interviewDate === b.source.interviewDate && a.source.role === b.source.role && a.source.level === b.source.level && a.source.stage === b.source.stage; } catch { return false; }
  }
  return !!a.label && a.stage === b.stage && normalize(a.label) === normalize(b.label);
}

function similarItem(a: ResearchItem, b: ResearchItem): boolean {
  if (a.kind !== b.kind || a.stage !== b.stage || sameItem(a, b)) return false;
  const leftText = a.kind === "reference" ? a.source.theme : a.label;
  const rightText = b.kind === "reference" ? b.source.theme : b.label;
  if (!leftText || !rightText) return false;
  const left = new Set(normalize(leftText).split(" ").filter((word) => word.length > 2));
  const right = new Set(normalize(rightText).split(" ").filter((word) => word.length > 2));
  return left.size >= 3 && right.size >= 3 && [...left].filter((word) => right.has(word)).length / Math.max(left.size, right.size) >= 0.7;
}

const evidenceLabel: Record<EvidenceKind, string> = { "official-value": "Official value", "candidate-report": "Candidate report", lead: "Unverified lead", practice: "Practice", original: "Your question" };
const permissionLabel: Record<ResearchItem["permission"], string> = { "link-only": "Link only", original: "Your own words", licensed: "Permitted to retain" };

function PreviewLink({ label, url, query }: { label: string; url: string; query?: string }) {
  const [open, setOpen] = useState(false);
  let valid = false;
  try { const parsed = new URL(url); valid = ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password; } catch { /* Invalid addresses cannot be opened. */ }
  return <div className="stack">
    <Button small disabled={!valid} onClick={() => setOpen(!open)}>Preview {label}</Button>
    {open && <div className="empty research-preview"><p>Destination: {url}</p>{query && <p>Exact query: {query}</p>}<p>The destination receives this address and ordinary browser metadata. Roundbook sends no saved notes, answers or credentials.</p><a href={url} target="_blank" rel="noreferrer">Open {label} in browser</a></div>}
  </div>;
}

export function SavedCompanyResearch({ companyId }: { companyId: string }) {
  const path = `/api/companies/${companyId}/research`;
  const saved = useApi<SavedResearch[]>(path);
  const { busy, act } = useAction();
  if (!saved.data?.length) return null;
  return <section className="stack"><h2>Saved company research</h2><ul className="plain">{saved.data.map((item) => <li key={item.id} className="stack">
    <strong>{item.kind === "reference" ? item.source.name : item.label || "Linked question"}</strong>
    <span className="muted">{evidenceLabel[item.evidence]} · {permissionLabel[item.permission]}{item.source.url && ` · checked ${item.source.checkedOn || "date unknown"}`}{item.source.interviewDate && ` · interview ${item.source.interviewDate}`}{item.source.postDate && ` · posted ${item.source.postDate}`}{item.source.role && ` · ${item.source.role}`}{item.source.level && ` · ${item.source.level}`}{item.source.stage && ` · ${item.source.stage}`}{item.source.employer && ` · ${item.source.employer}`}{item.source.theme && ` · theme: ${item.source.theme}`}</span>
    {item.note && <p>{item.note}</p>}{item.source.url && <PreviewLink label={`source ${item.source.name}`} url={item.source.url} />}
    <ConfirmButton disabled={!!busy} ask="Remove this research record? Linked questions, answers and company preparation stay." onConfirm={() => act("remove", async () => saved.set(await api<SavedResearch[]>("DELETE", `${path}/${encodeURIComponent(item.id)}`)))}>Remove {item.label || item.source.theme || item.source.name}</ConfirmButton>
  </li>)}</ul></section>;
}

export function CompanyResearch({ company, open, onClose, onDiscard, onSaved }: { company: CompanyDetail; open: boolean; onClose: () => void; onDiscard: () => void; onSaved: () => Promise<void> }) {
  const [values, setValues] = useState(true);
  const [selectedStages, setStages] = useState<Stage[]>(["behavioral", "system-design"]);
  const [role, setRole] = useState("");
  const [months, setMonths] = useState("6");
  const [lookup, setLookup] = useState(false);
  const [draft, setDraft] = useState<ResearchItem>(blank);
  const [rows, setRows] = useState<ResearchItem[]>([]);
  const [bankFilter, setBankFilter] = useState("");
  const bank = useApi<QuestionSummary[]>(open ? "/api/questions" : null);
  const { busy, act } = useAction();
  const update = (change: Partial<ResearchItem>) => setDraft((old) => ({ ...old, ...change }));
  const source = (change: Partial<ResearchSource>) => setDraft((old) => ({ ...old, source: { ...old.source, ...change } }));
  const chooseKind = (kind: string) => {
    const next = blank();
    if (kind === "reference") Object.assign(next, { kind, evidence: "lead", permission: "link-only" });
    if (kind === "question") Object.assign(next, { kind, evidence: "original", permission: "original", stage: "behavioral" });
    setDraft(next);
  };
  const questionQuery = [company.name, ...selectedStages.map((s) => topics.find(([key]) => key === s)![1] + " interview questions"), role].filter(Boolean).join(" ");
  const valuesQuery = [company.name, "official company core values", role].filter(Boolean).join(" ");
  const count = rows.filter((item) => item.selected).length;
  const groups: { category: string; clusters: { item: ResearchItem; index: number }[][] }[] = [];
  rows.forEach((item, index) => {
    const outside = item.kind !== "value" && (item.stage ? !selectedStages.includes(item.stage) : selectedStages.length === 0);
    const name = outside ? "Outside selected topics" : researchCategory(item, company.name, role, Number(months), today());
    let group = groups.find((candidate) => candidate.category === name);
    if (!group) { group = { category: name, clusters: [] }; groups.push(group); }
    const cluster = group.clusters.find((candidate) => sameItem(candidate[0]!.item, item));
    if (cluster) cluster.push({ item, index });
    else group.clusters.push([{ item, index }]);
  });
  const order = ["Official value", "Recent candidate-reported", "Older candidate-reported", "Interview date crosses cutoff", "Interview date unknown", "Other role or level", "Role or level unknown", "Unverified lead", "General practice", "Outside selected topics"];
  groups.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  const candidates = (bank.data ?? []).filter((q) => !q.retired && q.stages.some((s) => selectedStages.includes(s)) && normalize(q.prompt).includes(normalize(bankFilter))).slice(0, 30);
  const add = () => { setRows((old) => [...old, { ...draft, selected: false }]); setDraft(blank()); };
  const canAdd = draft.kind === "reference" ? !!draft.source.name && !!draft.source.url : draft.kind === "value" ? !!draft.label && !!draft.source.name && !!draft.source.url : !!draft.label && !!draft.stage;
  if (!open) return null;
  return <Dialog title={`Research ${company.name}`} wide onClose={onClose}>
    <p>Nothing is searched or sent when this panel opens. Check sources yourself; no publisher pages are extracted.</p>
    <fieldset className="research-topics"><legend>What to find</legend>
      <label><input type="checkbox" checked={values} onChange={(e) => setValues(e.target.checked)} /> Core values · official employer pages only</label>
      {topics.map(([key, label]) => <label key={key}><input type="checkbox" checked={selectedStages.includes(key)} onChange={(e) => { const checked = e.target.checked; setStages((old) => checked ? [...old, key] : old.filter((s) => s !== key)); if (!checked) setRows((old) => old.map((item) => item.stage === key || (item.kind !== "value" && !item.stage && selectedStages.length === 1) ? { ...item, selected: false } : item)); }} /> {label}</label>)}
    </fieldset>
    <div className="filters"><Field label="Role or level (optional)">{(id) => <input id={id} value={role} onChange={(e) => setRole(e.target.value)} />}</Field><Select label="Recent interview window" value={months} onChange={setMonths} options={[["3", "3 months"], ["6", "6 months"], ["12", "12 months"]]} /></div>
    <div className="row"><Button disabled={!values && !selectedStages.length} onClick={() => setLookup(!lookup)}>Find source links</Button><Button onClick={() => document.getElementById("local-research")?.scrollIntoView()}>Use local sources</Button></div>
    {lookup && <section className="stack"><h3>Preview searches</h3><p>Searches include only the company, selected topics and any role or level entered above. Search results are leads until checked.</p>{values && <PreviewLink label="official values search" url={`https://www.google.com/search?${new URLSearchParams({ q: valuesQuery })}`} query={valuesQuery} />}{selectedStages.length > 0 && sites.map(([name, domain]) => {
      const query = [questionQuery, domain && `site:${domain}`].filter(Boolean).join(" ");
      return <PreviewLink key={name} label={name} url={`https://www.google.com/search?${new URLSearchParams({ q: query })}`} query={query} />;
    })}</section>}
    <section className="stack" id="local-research"><h3>Add an item to review</h3><p>Use official value labels and your own notes, links to restricted material, or questions you wrote or may retain. Exclude confidential or NDA content, candidate handles and private or token-bearing links.</p>
      <Select label="Item type" value={draft.kind} onChange={chooseKind} options={[["value", "Official value"], ["reference", "Reference link only"], ["question", "Original or licensed question"]]} />
      {draft.kind !== "reference" && <Field label={draft.kind === "value" ? "Value label" : "Question or theme"}>{(id) => <input id={id} value={draft.label} onChange={(e) => update({ label: e.target.value })} />}</Field>}
      {draft.kind !== "reference" && <Field label="Your note (optional)">{(id) => <textarea id={id} value={draft.note} onChange={(e) => update({ note: e.target.value })} />}</Field>}
      {draft.kind === "question" && <><Select label="Question stage" value={draft.stage} onChange={(v) => update({ stage: v as Stage })} options={topics} /><Select label="Permission" value={draft.permission} onChange={(v) => update({ permission: v as "original" | "licensed", evidence: v === "original" ? "original" : "practice" })} options={[["original", "I wrote this"], ["licensed", "I can retain this"]]} /></>}
      {draft.kind === "reference" && <Select label="Topic" value={draft.stage} onChange={(v) => update({ stage: v as Stage | "" })} options={[["", "Not specified"], ...topics]} />}
      {draft.kind === "reference" && <Select label="Evidence" value={draft.evidence} onChange={(v) => update({ evidence: v as EvidenceKind })} options={[["lead", "Unverified lead"], ["candidate-report", "Candidate report"], ["practice", "General practice"]]} />}
      {draft.kind !== "question" && <><Field label="Source name">{(id) => <input id={id} value={draft.source.name} onChange={(e) => source({ name: e.target.value })} />}</Field><Field label="Source URL">{(id) => <input id={id} type="url" value={draft.source.url} onChange={(e) => source({ url: e.target.value })} />}</Field><Field label="Date checked">{(id) => <input id={id} type="date" value={draft.source.checkedOn} onChange={(e) => source({ checkedOn: e.target.value })} />}</Field></>}
      {draft.kind === "reference" && <><Field label="Reported theme in your own words">{(id) => <input id={id} value={draft.source.theme} onChange={(e) => source({ theme: e.target.value })} />}</Field><Field label="Employer explicitly named">{(id) => <input id={id} value={draft.source.employer} onChange={(e) => source({ employer: e.target.value })} />}</Field><Field label="Interview date">{(id) => <input id={id} placeholder="YYYY-MM-DD, YYYY-MM or start..end" value={draft.source.interviewDate} onChange={(e) => source({ interviewDate: e.target.value })} />}</Field><Field label="Publication date">{(id) => <input id={id} placeholder="YYYY-MM-DD or YYYY-MM" value={draft.source.postDate} onChange={(e) => source({ postDate: e.target.value })} />}</Field><Field label="Reported role">{(id) => <input id={id} value={draft.source.role} onChange={(e) => source({ role: e.target.value })} />}</Field><Field label="Reported level">{(id) => <input id={id} value={draft.source.level} onChange={(e) => source({ level: e.target.value })} />}</Field><Field label="Reported stage">{(id) => <input id={id} value={draft.source.stage} onChange={(e) => source({ stage: e.target.value })} />}</Field></>}
      <Button disabled={!canAdd} onClick={add}>Add to review</Button>
    </section>
    <section className="stack"><h3>Choose existing practice</h3><p>Catalog and bank entries are practice, not evidence of an interview at {company.name}.</p><Field label="Find a bank question">{(id) => <input id={id} value={bankFilter} onChange={(e) => setBankFilter(e.target.value)} />}</Field>{candidates.length === 0 && <p>No matching practice questions. Change the selected stages or search to broaden the list.</p>}<ul className="plain">{candidates.map((q) => <li key={q.id}><Button small onClick={() => setRows((old) => [...old, { ...blank(), kind: "question", evidence: "practice", permission: q.origin === "private" ? "original" : "licensed", label: q.prompt, questionId: q.id, stage: q.stages.find((s) => selectedStages.includes(s)) ?? "" }])}>Add to review: {q.prompt}</Button></li>)}</ul></section>
    <section className="stack"><h3>Review before saving</h3><p>Every item starts unchecked. New questions wait under Not in a round yet; restricted items save a link only.</p>{!rows.some((item) => item.kind === "value") && <p>No official values have been added to this review.</p>}{!rows.some((item) => researchCategory(item, company.name, role, Number(months), today()) === "Recent candidate-reported" && (!item.stage || selectedStages.includes(item.stage))) && <p>No matching recent candidate reports are in this review.</p>}
      {groups.map((group) => <div className="stack" key={group.category}>
        <h4>{group.category}</h4>
        {group.category === "Outside selected topics" && <p>Select this topic above to include these items.</p>}
        {group.clusters.map((cluster) => <div className="stack" key={cluster[0]!.index}>
        {cluster.length > 1 && <p>Grouped duplicates: these match exactly. Review each evidence link; reposts are not independent reports.</p>}
        <ul className="plain">{cluster.map(({ item, index }) => <li key={index} className="stack">
          <label><input type="checkbox" disabled={group.category === "Outside selected topics"} checked={item.selected} onChange={(e) => setRows((old) => old.map((row, i) => i === index ? { ...row, selected: e.target.checked } : row))} /> {item.label || item.source.theme || item.source.name}</label>
          <span className="muted">{item.kind === "reference" ? "Link only" : item.questionId ? "Link existing question" : item.kind === "question" ? "New private question" : "Add sourced value"}{item.source.interviewDate && ` · interview ${item.source.interviewDate}`}{item.source.postDate && ` · posted ${item.source.postDate}`}{item.source.name && ` · ${item.source.name}`}{item.source.role && ` · ${item.source.role}`}{item.source.level && ` · ${item.source.level}`}{item.source.stage && ` · ${item.source.stage}`}{item.kind === "reference" && !item.stage && " · topic not specified"}{item.source.url && item.source.checkedOn && ` · checked ${item.source.checkedOn}`} · {permissionLabel[item.permission]}</span>
          {item.note && <p>{item.note}</p>}
          {item.source.url && <span>{item.source.url}</span>}
          {rows.some((other, i) => i !== index && similarItem(item, other)) && <p>Similar wording or themes appear elsewhere. Compare the sources and choose; these were not merged.</p>}
          <Button small onClick={() => setRows((old) => old.filter((_, i) => i !== index))}>Remove from review</Button>
        </li>)}</ul>
        </div>)}
      </div>)}
      <Button tone="primary" disabled={!count || !!busy} onClick={() => act("import", async () => { await api("POST", `/api/companies/${company.id}/research`, { items: rows }); await onSaved(); onClose(); })}>Import {count} selected</Button><Button onClick={() => { onDiscard(); onClose(); }}>Cancel</Button>
    </section>
  </Dialog>;
}
