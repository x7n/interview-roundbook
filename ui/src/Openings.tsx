import { availableNames, canonical } from "./companySuggestions.ts";
import { useEffect, useMemo, useRef, useState } from "react";
import { boardFromUrl } from "../../shared/boards.ts";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import type { PostingDetail, PostingSummary, SearchQuery, Source, Triage, Workspace } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { ago, AvailabilityTag, Button, ConfirmButton, day, Dialog, Empty, Failed, Field, Segmented, Select, useAction, useNotify } from "./ui.tsx";

type Show = "reviewing" | "all" | "dismissed";
const PAGE = 60;

type SearchCompany = { id: string; name: string; sourceId: string | null; careersUrl: string };
type PreviewPosting = { id: string; source: string; requisitionId?: string; company: string; title: string; location: string; url: string | null; description: string; remote: boolean; postedAt: string | null };
type Preview = { sources: { id: string; name: string; state: string; message: string; checkedAt: string | null; cached?: boolean; read: number; postings: PreviewPosting[] }[] };

export function Openings({ go }: { go: (path: string) => void }) {
  const hash = window.location.hash;
  const entry = useRef("#/openings");
  if (hash === "#/openings" || hash === "#/openings/" || hash.startsWith("#/openings/target?")) entry.current = hash.startsWith("#/openings/target?") ? hash : "#/openings";
  const focus = hash.startsWith("#/openings/target?") ? "" : decodeURIComponent(hash.split("/")[2] ?? "");
  return <OpeningsScreen key={entry.current} entry={entry.current} focus={focus} go={go} />;
}

function OpeningsScreen({ entry, focus, go }: { entry: string; focus: string; go: (path: string) => void }) {
  const target = entry.startsWith("#/openings/target?") ? new URLSearchParams(entry.slice(entry.indexOf("?") + 1)) : null;
  const workspace = useApi<Workspace>("/api/workspace");
  const goal = useApi<{ goal: { targets: { company: string; role: string }[] } | null }>("/api/goal");
  const postings = useApi<PostingSummary[]>("/api/postings");
  const savedCompanies = useApi<{ name: string }[]>("/api/companies");
  const sources = useApi<Source[]>("/api/sources");
  const companies = useApi<SearchCompany[]>("/api/search/companies");
  const [query, setQuery] = useState<SearchQuery | null>(null);
  const [scope, setScope] = useState<"company" | "list">(target?.get("company") ? "company" : "list");
  const [company, setCompany] = useState(target?.get("company") ?? "");
  const [mode, setMode] = useState("any");
  const [roleOverride, setRoleOverride] = useState(false);
  const [anyRole, setAnyRole] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<string[] | null>(target?.get("role") ? [target.get("role")!] : null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [lastRequest, setLastRequest] = useState<{ query: SearchQuery; roles: string[]; sourceRoles: Record<string, string[]> } | null>(null);
  const [dialog, setDialog] = useState<"sources" | "add" | "companies" | null>(null);
  const { busy, act } = useAction();
  const notify = useNotify();
  const form = query ?? { ...(workspace.data?.lastSearch ?? { role: "", location: "", keywords: "" }), role: target?.get("role") || goal.data?.goal?.targets.find((t) => scope === "list" || t.company.toLowerCase() === company.toLowerCase())?.role || workspace.data?.lastSearch?.role || "" };
  const change = (part: Partial<SearchQuery>) => setQuery({ ...form, ...part });
  const goalRoles = [...new Set((goal.data?.goal?.targets ?? []).filter((target) => scope === "list" || target.company.toLowerCase() === company.trim().toLowerCase()).map((target) => target.role))];
  const suggestedRoles = goalRoles.length ? goalRoles : (workspace.data?.lastSearch?.roles ?? []);
  const selectedGoalRoles = selectedRoles ?? suggestedRoles;
  const connected = sources.data?.filter((s) => s.kind !== "index") ?? [];
  const entries = companies.data ?? [];
  const one = entries.find((c) => c.name.toLowerCase() === company.trim().toLowerCase());
  const selectedSource = one ? one.sourceId : connected.find((s) => s.enabled && s.name.toLowerCase() === company.trim().toLowerCase())?.id;
  const oneSource = connected.some((source) => source.id === selectedSource) ? selectedSource : null;
  const sourceIds = scope === "company" ? (oneSource ? [oneSource] : []) : [...new Set(entries.flatMap((entry) => entry.sourceId && connected.some((source) => source.id === entry.sourceId) ? [entry.sourceId] : []))];
  const manual = scope === "company" ? (!selectedSource ? 1 : 0) : entries.filter((entry) => !entry.sourceId).length;
  const unavailable = scope === "company" ? (selectedSource && !oneSource ? 1 : 0) : entries.filter((entry) => entry.sourceId && !connected.some((source) => source.id === entry.sourceId)).length;
  const needsRole = !anyRole && !form.role && !form.keywords && (roleOverride || !selectedGoalRoles.length);
  const needsBoard = !sourceIds.length;
  const loaded = !!sources.data && !!companies.data && !!goal.data && !!workspace.data;
  const whySearchOff = loaded ? [
    needsRole && "Enter a role or keyword, or tick Any role.",
    needsBoard && (scope === "company" ? "This company has no connected employer board. Change Company, or connect its board under Sources or My company list." : "No company in your list has a connected employer board. Connect one under Sources or My company list."),
  ].filter((reason): reason is string => !!reason) : [];
  const groups = new Map<string, { posting: PreviewPosting; state: string; references: { id: string; previewId: string; name: string; url: string | null; checkedAt: string | null; state: string }[] }>();
  const aliases = new Map<string, string>();
  for (const source of preview?.sources ?? []) for (const posting of source.postings) {
    if (mode === "remote" && !posting.remote) continue;
    const keys = [posting.url && `url:${posting.url}`, posting.requisitionId && `req:${posting.source}:${posting.company.trim().toLowerCase()}:${posting.requisitionId}`].filter((key): key is string => !!key);
    const matches = [...new Set(keys.flatMap((alias) => aliases.has(alias) ? [aliases.get(alias)!] : []))];
    const key = matches[0] ?? posting.id;
    for (const other of matches.slice(1)) {
      const first = groups.get(key)!;
      const joined = groups.get(other)!;
      first.references.push(...joined.references);
      if (first.state !== "done" && joined.state === "done") { first.posting = joined.posting; first.state = joined.state; }
      groups.delete(other);
      for (const [alias, group] of aliases) if (group === other) aliases.set(alias, key);
    }
    for (const alias of keys) aliases.set(alias, key);
    const found = groups.get(key);
    if (found) {
      found.references.push({ id: source.id, previewId: posting.id, name: source.name, url: posting.url, checkedAt: source.checkedAt, state: source.state });
      const prefer = source.state === "done" && (found.state !== "done" || (sources.data?.find((s) => s.id === found.posting.source)?.kind === "index" && sources.data?.find((s) => s.id === posting.source)?.kind !== "index"));
      if (prefer) { found.posting = posting; found.state = source.state; }
    } else groups.set(key, { posting, state: source.state, references: [{ id: source.id, previewId: posting.id, name: source.name, url: posting.url, checkedAt: source.checkedAt, state: source.state }] });
  }
  const run = (ids: string[], discovery = false, recheck = false) => act("search", async () => {
    const targets = goal.data?.goal?.targets ?? [];
    const roles = !discovery && !roleOverride && suggestedRoles.length ? selectedGoalRoles : (form.role ? [form.role] : []);
    const sourceRoles: Record<string, string[]> = {};
    if (!discovery && scope === "list" && !roleOverride && roles.length) for (const entry of entries) {
      const targetRoles = targets.filter((target) => target.company.toLowerCase() === entry.name.toLowerCase()).map((target) => target.role);
      if (entry.sourceId && ids.includes(entry.sourceId) && targetRoles.length) sourceRoles[entry.sourceId] = [...new Set([...(sourceRoles[entry.sourceId] ?? []), ...targetRoles.filter((role) => roles.includes(role))])];
    }
    const previous = recheck ? lastRequest : null;
    const request = previous ?? { query: form, roles, sourceRoles };
    const scopedRoles = Object.fromEntries(Object.entries(request.sourceRoles).filter(([id]) => ids.includes(id)));
    const next = await api<Preview>("POST", "/api/search/preview", { ...request.query, roles: request.roles, sourceRoles: scopedRoles, sourceIds: ids, fresh: recheck });
    await postings.reload();
    if (!recheck) setLastRequest(request);
    setPicked(new Set());
    setVisibleCount(PAGE);
    setPreview((previous) => {
      if (!recheck || !previous) return next;
      return { sources: previous.sources.map((old) => {
        const current = next.sources.find((source) => source.id === old.id);
        if (!current) return old;
        return current.state === "done" ? current : { ...current, checkedAt: old.checkedAt, postings: old.postings };
      }) };
    });
  });
  const save = (posting: PreviewPosting, interested: boolean) => act(posting.id, async () => {
    const group = [...groups.values()].find((item) => item.posting.id === posting.id);
    const alternateIds = group?.references.filter((ref) => ref.previewId !== posting.id).map((ref) => ref.previewId) ?? [];
    const saved = await api<PostingDetail>("POST", `/api/search/preview/${posting.id}/save-group`, { alternateIds });
    if (interested) {
      try {
        const result = await api<{ positions: string[] }>("POST", "/api/postings/triage", { ids: [saved.id], triage: "interested" });
        await postings.reload();
        go(`/board/${result.positions[0]}`);
      } catch (error) {
        await postings.reload();
        throw new Error(`Saved for later, but not tracked: ${(error as Error).message}`);
      }
    } else { await postings.reload(); notify("Saved for later."); }
  });
  const saveSelected = (interested: boolean) => act("selected", async () => {
    const selected = [...groups.values()].filter((group) => picked.has(group.posting.id) && group.references.some((reference) => reference.state === "done"));
    const positions: string[] = [];
    const failures: string[] = [];
    let completed = 0;
    for (const group of selected) {
      let saved = false;
      try {
        const posting = await api<PostingDetail>("POST", `/api/search/preview/${group.posting.id}/save-group`, { alternateIds: group.references.filter((ref) => ref.previewId !== group.posting.id).map((ref) => ref.previewId) });
        saved = true;
        if (interested) positions.push(...(await api<{ positions: string[] }>("POST", "/api/postings/triage", { ids: [posting.id], triage: "interested" })).positions);
        completed += 1;
      } catch (error) { failures.push(`${group.posting.title}${saved && interested ? " was saved but not tracked" : ""}: ${(error as Error).message}`); }
    }
    await postings.reload(); setPicked(new Set());
    if (failures.length) notify(`${completed} completed. ${failures.join(" ")}`, "error");
    else if (interested && positions.length) go(`/board/${positions[0]}`);
    else notify(`Saved ${completed} openings for later.`);
  });
  return (
    <section className="page">
      <header className="page-head"><div><h1>Find openings</h1><p>Search company boards or request separate feed discovery. Employer filters stay on this computer.</p></div>
        <div className="row"><Button onClick={() => setDialog("add")}>Add an opening</Button><Button onClick={() => setDialog("companies")}>My company list · {entries.length}</Button><Button onClick={() => setDialog("sources")}>Sources</Button></div>
      </header>
      {sources.error && <Failed message={sources.error} />}
      {companies.error && <Failed message={companies.error} />}
      <Segmented label="Search scope" value={scope} onChange={(next) => { setScope(next); setSelectedRoles(null); setRoleOverride(false); }} options={[["company", "One company"], ["list", "My company list"]]} />
      {scope === "company" && <Field label="Company">{(id) => <input id={id} value={company} onChange={(event) => { const name = event.target.value; setCompany(name); setSelectedRoles(null); setRoleOverride(false); setQuery({ ...form, role: goal.data?.goal?.targets.find((target) => target.company.toLowerCase() === name.trim().toLowerCase())?.role ?? workspace.data?.lastSearch?.role ?? "" }); }} list="search-companies" />}</Field>}
      {scope === "company" && !oneSource && one?.careersUrl && <p>Manual only · <a href={one.careersUrl} target="_blank" rel="noreferrer">Open careers page</a></p>}
      <datalist id="search-companies">{[...new Set([...entries.map((c) => c.name), ...connected.map((s) => s.name)])].map((name) => <option key={name} value={name} />)}</datalist>
      <form className="search-bar" role="search" onSubmit={(event) => { event.preventDefault(); void run(sourceIds); }}>
        <Field label="Role">{(id) => <><input id={id} list="role-names" disabled={anyRole} value={form.role} onChange={(event) => { setRoleOverride(true); change({ role: event.target.value }); }} /><datalist id="role-names">{ROLE_FAMILIES.map((role) => <option key={role} value={role} />)}</datalist></>}</Field>
        <Field label="Location">{(id) => <input id={id} value={form.location} onChange={(event) => change({ location: event.target.value })} />}</Field>
        <Field label="Keywords">{(id) => <input id={id} value={form.keywords} onChange={(event) => change({ keywords: event.target.value })} />}</Field>
        <Select label="Work mode" value={mode} onChange={setMode} options={[["any", "Any"], ["remote", "Remote"]]} />
        <Button tone="primary" type="submit" disabled={!!busy || needsBoard || needsRole} aria-describedby={whySearchOff.length ? "search-why" : undefined}>{busy === "search" ? "Searching…" : "Search"}</Button>
      </form>
      {whySearchOff.length > 0 && <div id="search-why" className="hint" role="status"><p>Search is off:</p><ul>{whySearchOff.map((reason) => <li key={reason}>{reason}</li>)}</ul></div>}
      <label className="check"><input type="checkbox" checked={anyRole} onChange={(event) => { setAnyRole(event.target.checked); if (event.target.checked) { setRoleOverride(true); setQuery({ ...form, role: "" }); } }} /> Any role</label>
      {suggestedRoles.length > 0 && <fieldset disabled={anyRole}><legend>{goalRoles.length ? "Goal roles" : "Last search roles"} for this search</legend>{suggestedRoles.map((role) => <label className="check" key={role}><input type="checkbox" checked={!roleOverride && selectedGoalRoles.includes(role)} onChange={(event) => { const next = event.target.checked ? [...(roleOverride ? [] : selectedGoalRoles), role] : selectedGoalRoles.filter((item) => item !== role); setSelectedRoles(next); setRoleOverride(false); setQuery({ ...form, role: next[0] ?? "" }); }} /> {role}</label>)}<p className="hint">Selected Goal roles keep their company pairs. Choose Any role to search without a role, or edit Role to override every company.</p></fieldset>}
      <p className="muted">This search checks {sourceIds.length} connected employer {sourceIds.length === 1 ? "board" : "boards"}; {manual} manual-only; {unavailable} unavailable. Sites receive their address and your connection, not your interests. A fresh complete board can close missing saved openings; a failed board marks them unverified.</p>
      {sourceIds.length > 0 && <details><summary>Employer boards this search checks</summary><ul>{sourceIds.map((id) => { const source = connected.find((item) => item.id === id); return source && <li key={id}><a href={source.home} target="_blank" rel="noreferrer">{source.name}</a></li>; })}</ul></details>}
      {scope === "list" && entries.some((entry) => !entry.sourceId || !connected.some((source) => source.id === entry.sourceId)) && <details><summary>Manual-only and unavailable companies</summary><ul>{entries.filter((entry) => !entry.sourceId || !connected.some((source) => source.id === entry.sourceId)).map((entry) => <li key={entry.id}>{entry.name} · {entry.sourceId ? "Board unavailable" : "Manual only"}{entry.careersUrl && <> · <a href={entry.careersUrl} target="_blank" rel="noreferrer">Careers</a></>}</li>)}</ul></details>}
      <p><Button disabled={!!busy || (!anyRole && !form.role && !form.keywords) || !sources.data?.some((s) => s.kind === "index" && s.enabled)} onClick={() => void run((sources.data ?? []).filter((s) => s.kind === "index" && s.enabled).map((s) => s.id), true)}>Discover beyond my list</Button> <span className="muted">Separate, incomplete feed search: {(sources.data ?? []).filter((s) => s.kind === "index" && s.enabled).map((s) => s.name).join(", ")}. Himalayas receives role and keywords.</span></p>
      {busy === "search" && <p role="status">Checking the requested sources. Employer sites may take time to answer.</p>}
      {preview && <section><h2>Search results</h2>{picked.size > 0 && <div className="row"><span>{picked.size} selected</span><Button disabled={!!busy} onClick={() => void saveSelected(false)}>Save selected for later</Button><Button disabled={!!busy} onClick={() => void saveSelected(true)}>Mark selected Interested</Button></div>}<details open><summary>Source coverage</summary>{preview.sources.map((source) => <p key={source.id}>{source.name} · {source.state === "done" ? `${source.read} checked${source.cached ? " · cached" : ""}${source.checkedAt ? ` · ${ago(source.checkedAt)}` : ""}` : `unverified: ${source.message}`}</p>)}</details>
        <p className="muted">{groups.size} {groups.size === 1 ? "opening" : "openings"}</p>
        <ul>{[...groups.values()].slice(0, visibleCount).map(({ posting, references }) => {
          const saved = postings.data?.find((item) => posting.url && item.url === posting.url);
          const known = savedCompanies.data?.some((item) => item.name.toLowerCase() === posting.company.toLowerCase());
          return <li key={posting.id}><label className="check"><input type="checkbox" aria-label={`Select ${posting.title}, ${posting.company}`} checked={picked.has(posting.id)} disabled={!!saved?.positionId || references.every((reference) => reference.state !== "done")} onChange={(event) => { const next = new Set(picked); if (event.target.checked) next.add(posting.id); else next.delete(posting.id); setPicked(next); }} /></label>{" "}<strong>{posting.title}</strong> · {posting.company} · {posting.location}{posting.url && <> · <a href={posting.url} target="_blank" rel="noreferrer">Original posting</a></>}
          <p className="muted">{references.map((reference, index) => { const home = reference.url ?? sources.data?.find((source) => source.id === reference.id)?.home; return <span key={`${reference.id}-${index}`}>{index > 0 && "; "}{home ? <a href={home} target="_blank" rel="noreferrer">{reference.name}</a> : reference.name}{reference.state === "done" ? "" : " · cached, unverified"}{reference.checkedAt ? ` · checked ${ago(reference.checkedAt)}` : ""}</span>; })}{posting.postedAt ? ` · posted ${day(posting.postedAt)}` : ""}</p>
          {!known && !saved?.positionId && <p className="note">Mark Interested creates a company record for {posting.company}.</p>}
          <div className="row">{saved?.positionId ? <Button small onClick={() => go(`/board/${saved.positionId}`)}>Open tracked job</Button> : <><Button small disabled={!!busy || references.every((ref) => ref.state !== "done")} onClick={() => void save(posting, false)}>{saved ? "Saved" : "Save for later"}</Button><Button small disabled={!!busy || references.every((ref) => ref.state !== "done")} onClick={() => void save(posting, true)}>Mark Interested</Button></>}
          <Button small disabled={!!busy} onClick={() => void run([posting.source], sources.data?.find((source) => source.id === posting.source)?.kind === "index", true)}>Check source again</Button></div></li>;
        })}</ul>
        {groups.size > visibleCount && <Button onClick={() => setVisibleCount(visibleCount + PAGE)}>Show {Math.min(PAGE, groups.size - visibleCount)} more</Button>}
        {groups.size === 0 && <p>No results from the sources checked. Unavailable and manual-only sources may have openings.</p>}
      </section>}
      {postings.error && <Failed message={postings.error} />}
      {postings.data && <Results postings={postings.data} sources={sources.data ?? []} focus={focus} reload={postings.reload} go={go} />}
      {dialog === "sources" && sources.data && <Sources sources={sources.data} reload={sources.reload} onClose={() => setDialog(null)} />}
      {dialog === "companies" && companies.data && <SearchCompanies entries={companies.data} sources={connected} reloadSources={sources.reload} suggestions={[...(savedCompanies.data ?? []).map((item) => item.name), ...(goal.data?.goal?.targets ?? []).map((item) => item.company)]} reload={companies.reload} onClose={() => setDialog(null)} />}
      {dialog === "add" && <AddOpening onClose={() => setDialog(null)} onAdded={async (id, positionId) => { await postings.reload(); setDialog(null); go(positionId ? `/board/${positionId}` : `/openings/${id}`); }} />}
    </section>
  );
}

function SearchCompanies({ entries, sources, reloadSources, suggestions, reload, onClose }: { entries: SearchCompany[]; sources: Source[]; reloadSources: () => Promise<void>; suggestions: string[]; reload: () => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [url, setUrl] = useState("");
  const [removed, setRemoved] = useState<SearchCompany | null>(null);
  const excluded = new Set(entries.map((entry) => canonical(entry.name)));
  const options = [...suggestions, ...availableNames(suggestions)].filter((suggestion) => {
    const key = canonical(suggestion);
    if (excluded.has(key)) return false;
    excluded.add(key);
    return true;
  });
  const { busy, act } = useAction();
  const put = (next: SearchCompany[]) => act("list", async () => { await api("PUT", "/api/search/companies", { companies: next }); await reload(); });
  const connect = (entry: SearchCompany) => act("connect", async () => {
    const board = boardFromUrl(entry.careersUrl);
    if (!board) throw new Error("This is not a supported employer board.");
    const source = sources.find((item) => item.id === `${board.kind}:${board.token}`) ??
      await api<Source>("POST", "/api/sources", { url: entry.careersUrl, name: entry.name });
    await api("PUT", "/api/search/companies", { companies: entries.map((item) => item.id === entry.id ? { ...item, sourceId: source.id } : item) });
    await reloadSources(); await reload();
  });
  return <Dialog title="My company list" onClose={onClose} wide><p>Removing a company here does not delete saved companies, goals or applications.</p>
    <form className="stack" onSubmit={(event) => { event.preventDefault(); const source = sources.find((s) => s.id === sourceId); void put([...entries, { id: crypto.randomUUID(), name: name.trim(), sourceId: sourceId || null, careersUrl: url || source?.home || "" }]); setName(""); setSourceId(""); setUrl(""); }}>
      <Field label="Company name">{(id) => <><input id={id} list="suggested-search-companies" required value={name} onChange={(event) => setName(event.target.value)} /><datalist id="suggested-search-companies">{options.map((suggestion) => <option key={suggestion} value={suggestion} />)}</datalist></>}</Field>
      <Select label="Connected employer board" value={sourceId} onChange={setSourceId} options={[["", "Manual only"], ...sources.map((s): [string, string] => [s.id, s.name])]} />
      <Field label="Official careers address (optional)">{(id) => <input id={id} type="url" value={url} onChange={(event) => setUrl(event.target.value)} />}</Field>
      <div><Button type="submit" disabled={!!busy || !name.trim()}>Add to list</Button></div>
    </form>
    {removed && <p>Removed {removed.name}. <Button small disabled={!!busy} onClick={() => { void put([...entries, removed]); setRemoved(null); }}>Undo removal</Button></p>}
    <ul className="source-list">{entries.map((entry) => <li key={entry.id}><span>{entry.name}</span><Select label={`Board for ${entry.name}`} value={entry.sourceId ?? ""} disabled={!!busy} onChange={(value) => { const board = sources.find((source) => source.id === value); void put(entries.map((item) => item.id === entry.id ? { ...item, sourceId: value || null, careersUrl: board?.home ?? item.careersUrl } : item)); }} options={[["", "Manual only"], ...(entry.sourceId && !sources.some((source) => source.id === entry.sourceId) ? [[entry.sourceId, "Board unavailable"] as [string, string]] : []), ...sources.map((source): [string, string] => [source.id, source.name])]} />{entry.careersUrl && <a href={entry.careersUrl} target="_blank" rel="noreferrer">Careers</a>}{!entry.sourceId && boardFromUrl(entry.careersUrl) && <Button small disabled={!!busy} onClick={() => void connect(entry)}>Connect board for {entry.name}</Button>}<Button small disabled={!!busy} onClick={() => void act("remove", async () => { await api("PUT", "/api/search/companies", { companies: entries.filter((item) => item.id !== entry.id) }); await reload(); setRemoved(entry); })}>Remove from list</Button></li>)}</ul>
  </Dialog>;
}

const ALL = "";

function Results({ postings, sources, focus, reload, go }: {
  postings: PostingSummary[]; sources: Source[]; focus: string; reload: () => Promise<void>; go: (path: string) => void;
}) {
  const [show, setShow] = useState<Show>("all");
  const [company, setCompany] = useState(ALL);
  const [role, setRole] = useState(ALL);
  const [openOnly, setOpenOnly] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(PAGE);
  const { busy, act } = useAction();
  const notify = useNotify();

  useEffect(() => setCount(PAGE), [show, company, role]);

  const inView = useMemo(() => postings.filter((posting) => {
    if (show === "dismissed") return posting.triage === "dismissed";
    if (posting.triage === "dismissed") return false;
    if (openOnly && posting.availability === "closed") return false;
    if (show === "reviewing") return posting.triage === "reviewing";
    return true;
  }), [postings, show, openOnly]);
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
  const shown = inView.filter((posting) => (!company || posting.company === company) && (!role || posting.role === role));
  const selected = postings.find((posting) => posting.id === focus) ?? shown[0];
  const chosen = shown.filter((posting) => picked.has(posting.id) && !posting.positionId && posting.availability !== "closed");

  const triage = (ids: string[], to: Triage) =>
    act(to, async () => {
      const { positions } = await api<{ positions: string[] }>("POST", "/api/postings/triage", { ids, triage: to });
      setPicked(new Set());
      await reload();
      if (to === "interested") {
        notify(positions.length === 1 ? "Added to the position board." : `Added ${positions.length} positions to the board.`);
        go(`/board/${positions[0]}`);
      }
    });

  if (postings.length === 0) {
    return <Empty title="No openings saved"><p>Save a search result or preview one opening by its address.</p></Empty>;
  }
  return (
    <div className="openings">
      <div className="openings-list">
        <Segmented label="Show" value={show} onChange={setShow} options={[["reviewing", "Review later"], ["all", "All saved"], ["dismissed", "Dismissed"]]} />
        <div className="filters">
          <Select label="Company" hideLabel value={company} onChange={setCompany} options={[[ALL, "All companies"], ...unique(inView.map((p) => p.company))]} />
          <Select label="Role" hideLabel value={role} onChange={setRole} options={[[ALL, "All roles"], ...unique(inView.map((p) => p.role))]} />
          <label className="check"><input type="checkbox" checked={!openOnly} onChange={(event) => setOpenOnly(!event.target.checked)} /> Show closed</label>
        </div>
        <div className="row between bulk">
          <span className="muted" role="status">{chosen.length > 0 ? `${chosen.length} selected` : `${shown.length} ${shown.length === 1 ? "opening" : "openings"}`}</span>
          {chosen.length > 0 && (
            <div className="row">
              <Button tone="primary" small disabled={!!busy} onClick={() => triage(chosen.map((p) => p.id), "interested")}>Mark Interested</Button>
              <Button small disabled={!!busy} onClick={() => triage(chosen.map((p) => p.id), "reviewing")}>Review later</Button>
              <Button small tone="quiet" disabled={!!busy} onClick={() => triage(chosen.map((p) => p.id), "dismissed")}>Dismiss</Button>
            </div>
          )}
        </div>
        <ul>
          {shown.slice(0, count).map((posting) => (
            <li key={posting.id} className={`opening${posting === selected ? " selected" : ""}`}>
              <input
                type="checkbox" aria-label={`Select ${posting.title}, ${posting.company}`} disabled={!!posting.positionId || posting.availability === "closed"} checked={picked.has(posting.id)}
                onChange={(event) => { const next = new Set(picked); if (event.target.checked) next.add(posting.id); else next.delete(posting.id); setPicked(next); }}
              />
              <a href={`#/openings/${posting.id}`} aria-current={posting === selected ? "true" : undefined}>
                <span className="opening-title">{posting.title}</span>
                <small>{[posting.company, posting.location].filter(Boolean).join(" · ")}</small>
              </a>
              {posting.positionId ? <span className="tag tag-lit">On the board</span> : posting.availability !== "open" ? <AvailabilityTag value={posting.availability} /> : posting.triage === "reviewing" && <span className="tag">Review later</span>}
            </li>
          ))}
        </ul>
        {shown.length === 0 && <Empty title="Nothing here"><p>Change the filters to see more.</p></Empty>}
        {shown.length > count && <Button onClick={() => setCount(count + PAGE)}>Show {Math.min(PAGE, shown.length - count)} more</Button>}
      </div>
      {selected && <Detail key={selected.id} summary={selected} sources={sources} busy={!!busy} reload={reload} onTriage={(to) => triage([selected.id], to)} go={go} />}
    </div>
  );
}

function Detail({ summary, sources, busy, reload, onTriage, go }: {
  summary: PostingSummary; sources: Source[]; busy: boolean; reload: () => Promise<void>; onTriage: (to: Triage) => void; go: (path: string) => void;
}) {
  const id = summary.id;
  const posting = useApi<PostingDetail>(`/api/postings/${id}`);
  const { busy: checking, act } = useAction();
  const p = posting.data;
  if (posting.error) return <Failed message={posting.error} />;
  if (!p) return <aside className="opening-detail" />;
  const source = sources.find((s) => s.id === p.source);
  const from = p.source === "pasted" ? "Pasted by you" : source?.name ?? (p.url ? new URL(p.url).hostname : p.source);
  return (
    <aside className="opening-detail" aria-label="Opening details">
      <p className="eyebrow">{p.company} · {p.role}</p>
      <h2>{p.title}</h2>
      <p className="muted">{[p.location, p.postedAt && `posted ${day(p.postedAt)}`].filter(Boolean).join(" · ")}</p>
      <p className="row small"><AvailabilityTag value={summary.availability} /><span className="muted">{p.source === "pasted" ? "added" : "checked"} {ago(summary.lastCheckedAt)} · {p.url ? <a href={p.url} target="_blank" rel="noreferrer">{from}</a> : from}</span></p>
      {p.sourceReferences.length > 1 && <p className="small">Also listed at {p.sourceReferences.map((reference, index) => <span key={`${reference.source}-${index}`}>{index > 0 && ", "}{reference.url ? <a href={reference.url} target="_blank" rel="noreferrer">{sources.find((source) => source.id === reference.source)?.name ?? reference.source}</a> : reference.source}{reference.checkedAt ? ` · checked ${ago(reference.checkedAt)}` : " · unverified"}</span>)}.</p>}
      <div className="row">
        {p.positionId ? (
          <Button tone="primary" onClick={() => go(`/board/${p.positionId}`)}>Open on the board</Button>
        ) : (
          <>
            <Button tone="primary" disabled={busy || summary.availability === "closed"} onClick={() => onTriage("interested")}>Mark Interested</Button>
            {p.triage !== "reviewing" && <Button disabled={busy} onClick={() => onTriage("reviewing")}>Review later</Button>}
            {p.triage === "dismissed" ? <Button tone="quiet" disabled={busy} onClick={() => onTriage("new")}>Bring back</Button> : <Button tone="quiet" disabled={busy} onClick={() => onTriage("dismissed")}>Dismiss</Button>}
          </>
        )}
        {p.url && <Button tone="quiet" disabled={!!checking} onClick={() => act("check", async () => { posting.set(await api("POST", `/api/postings/${id}/check`)); await reload(); })}>{checking ? "Checking…" : "Check again"}</Button>}
      </div>
      {!p.positionId && (
        <p className="note">
          {p.employerRounds.length > 0
            ? <>The posting names these rounds: {p.employerRounds.join(" → ")}.</>
            : p.knownCompany
              ? `${p.company} is already in your workspace. A matching role starts from its saved rounds.`
              : `${p.company} is new here. Marking it Interested creates the company with suggested rounds you can edit.`}
        </p>
      )}
      {p.description ? <div className="description">{p.description}</div> : <p className="muted">The search result had no description. Check again to read it from the page.</p>}
    </aside>
  );
}

function Sources({ sources, reload, onClose }: { sources: Source[]; reload: () => Promise<void>; onClose: () => void }) {
  const [address, setAddress] = useState("");
  const [employer, setEmployer] = useState("");
  const { busy, act } = useAction();
  const notify = useNotify();
  const groups: [string, Source[]][] = [
    ["Public job indexes", sources.filter((source) => source.kind === "index")],
    ["Employer pages you added", sources.filter((source) => source.custom)],
    ["Employer pages", sources.filter((source) => source.kind !== "index" && !source.custom)],
  ];
  return (
    <Dialog title="Sources" onClose={onClose} wide>
      <div className="stack">
        <p className="muted">Roundbook reads public listings only. It follows each site's access rules, waits between requests and never signs in. My company list controls employer searches; the switches select discovery feeds.</p>
        <form className="save-bar" onSubmit={(event) => { event.preventDefault(); void act("add", async () => {
          const added = await api<Source>("POST", "/api/sources", { url: address, name: employer });
          await reload();
          setAddress("");
          setEmployer("");
          notify(`${added.name} added to your sources.`);
        }); }}>
          <Field label="Add an employer's careers page" hint="Greenhouse, Lever and Ashby addresses work. Adding checks the board without sending your interests." className="grow">{(id) => <input id={id} type="url" required value={address} placeholder="https://jobs.lever.co/employer" onChange={(event) => setAddress(event.target.value)} />}</Field>
          <Field label="Employer name" hint="Optional. Taken from the page when empty.">{(id) => <input id={id} value={employer} onChange={(event) => setEmployer(event.target.value)} />}</Field>
          <Button type="submit" disabled={!!busy}>{busy === "add" ? "Reading…" : "Add"}</Button>
        </form>
        {groups.map(([name, group]) => group.length > 0 && (
          <section key={name}>
            <h3>{name}</h3>
            <ul className="source-list">
              {group.map((source) => (
                <li key={source.id}>
                  {source.kind === "index" ? <label className="check">
                    <input type="checkbox" checked={source.enabled} onChange={(event) => { const enabled = event.target.checked; void act(source.id, async () => { await api("PUT", `/api/sources/${encodeURIComponent(source.id)}`, { enabled }); await reload(); }); }} /> {source.name}
                  </label> : <span>{source.name}</span>}
                  <a className="small" href={source.home} target="_blank" rel="noreferrer">{new URL(source.home).hostname}</a>
                  {source.custom && <ConfirmButton ask="Saved openings stay." onConfirm={() => act("remove", async () => { await api("DELETE", `/api/sources/${encodeURIComponent(source.id)}`); await reload(); })}>Remove</ConfirmButton>}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}

function AddOpening({ onAdded, onClose }: { onAdded: (id: string, positionId?: string) => Promise<void>; onClose: () => void }) {
  const [mode, setMode] = useState<"url" | "paste">("url");
  const [form, setForm] = useState({ url: "", company: "", title: "", location: "", description: "" });
  const { busy, act } = useAction();
  const [preview, setPreview] = useState<(PreviewPosting & { checkedAt: string | null }) | null>(null);
  const change = (part: Partial<typeof form>) => { setPreview(null); setForm({ ...form, ...part }); };
  const text = (key: "url" | "company" | "title" | "location", label: string, required: boolean, type = "text") => (
    <Field label={label}>{(id) => <input id={id} type={type} required={required} value={form[key]} onChange={(event) => change({ [key]: event.target.value })} />}</Field>
  );
  return (
    <Dialog title="Add an opening" onClose={onClose} wide={mode === "paste"}>
      <Segmented label="How to add it" value={mode} onChange={(next) => { setMode(next); setPreview(null); }} options={[["url", "By address"], ["paste", "Paste the text"]]} />
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("add", async () => {
        setPreview(await api("POST", "/api/search/manual-preview", mode === "url" ? { url: form.url } : form));
      }); }}>
        {mode === "url" ? text("url", "Address of the posting", true, "url") : (
          <>
            <div className="grid-2">{text("company", "Company", true)}{text("title", "Job title", true)}</div>
            <div className="grid-2">{text("location", "Location", false)}{text("url", "Address, if it has one", false, "url")}</div>
            <Field label="Description">{(id) => <textarea id={id} rows={12} value={form.description} onChange={(event) => change({ description: event.target.value })} />}</Field>
          </>
        )}
        <div><Button tone="primary" type="submit" disabled={!!busy}>{busy ? "Reading…" : "Preview opening"}</Button></div>
      </form>
      {preview && <section><h3>{preview.title}</h3><p>{preview.company} · {preview.location}</p><p>{preview.checkedAt ? "Read from the original posting" : "Pasted text · unverified"}{preview.url && <> · <a href={preview.url} target="_blank" rel="noreferrer">Original posting</a></>}</p><p>{preview.description}</p><p className="note">Mark Interested creates a company record if this company is not already saved.</p><div className="row">
        <Button disabled={!!busy} onClick={() => void act("save", async () => { const saved = await api<PostingDetail>("POST", `/api/search/preview/${preview.id}/save`); await onAdded(saved.id); })}>Save for later</Button>
        <Button disabled={!!busy} onClick={() => void act("interested", async () => { const saved = await api<PostingDetail>("POST", `/api/search/preview/${preview.id}/save`); try { const tracked = await api<{ positions: string[] }>("POST", "/api/postings/triage", { ids: [saved.id], triage: "interested" }); await onAdded(saved.id, tracked.positions[0]); } catch (error) { await onAdded(saved.id); throw new Error(`Saved for later, but not tracked: ${(error as Error).message}`); } })}>Mark Interested</Button>
      </div></section>}
    </Dialog>
  );
}
