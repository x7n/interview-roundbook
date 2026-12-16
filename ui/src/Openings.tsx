import { useEffect, useMemo, useState } from "react";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import type { PostingDetail, PostingSummary, SearchQuery, SearchRun, Source, Triage, Workspace } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { ago, AvailabilityTag, Button, ConfirmButton, day, Dialog, Empty, Failed, Field, Segmented, Select, useAction, useNotify } from "./ui.tsx";

type Show = "latest" | "reviewing" | "all" | "dismissed";
const PAGE = 60;

export function Openings({ go }: { go: (path: string) => void }) {
  const target = window.location.hash.startsWith("#/openings/target?") ? new URLSearchParams(window.location.hash.split("?")[1]) : null;
  const focus = target ? "" : decodeURIComponent(window.location.hash.split("/")[2] ?? "");
  const workspace = useApi<Workspace>("/api/workspace");
  const postings = useApi<PostingSummary[]>("/api/postings");
  const sources = useApi<Source[]>("/api/sources");
  const [query, setQuery] = useState<SearchQuery | null>(() => target ? { role: target.get("role") ?? "", location: "", keywords: target.get("company") ?? "" } : null);
  const [search, setSearch] = useState<SearchRun | null>(null);
  const [dialog, setDialog] = useState<"sources" | "add" | null>(null);
  const { busy, act } = useAction();
  const form = query ?? workspace.data?.lastSearch ?? { role: "", location: "", keywords: "" };
  const enabled = sources.data?.filter((source) => source.enabled) ?? [];
  const change = (part: Partial<SearchQuery>) => setQuery({ ...form, ...part });

  useEffect(() => {
    if (!search || search.done) return;
    const timer = window.setTimeout(async () => {
      const next = await api<SearchRun>("GET", `/api/search/${search.id}`).catch(() => ({ ...search, done: true }));
      if (next.matched !== search.matched || next.done) await postings.reload();
      setSearch(next);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [search]);

  return (
    <section className="page">
      <header className="page-head">
        <div>
          <h1>Find openings</h1>
          <p>Search public job pages by role, location and keywords. Only these words leave this computer, never your résumé.</p>
        </div>
        <div className="row">
          <Button onClick={() => setDialog("add")}>Add an opening</Button>
          <Button onClick={() => setDialog("sources")}>Sources · {enabled.length}</Button>
        </div>
      </header>
      <form className="search-bar" role="search" onSubmit={(event) => { event.preventDefault(); void act("search", async () => setSearch(await api("POST", "/api/search", form))); }}>
        <Field label="Role">{(id) => <><input id={id} list="role-names" value={form.role} placeholder="Backend Engineer" onChange={(event) => change({ role: event.target.value })} /><datalist id="role-names">{ROLE_FAMILIES.map((role) => <option key={role} value={role} />)}</datalist></>}</Field>
        <Field label="Location">{(id) => <input id={id} value={form.location} placeholder="Remote, San Francisco" onChange={(event) => change({ location: event.target.value })} />}</Field>
        <Field label="Keywords">{(id) => <input id={id} value={form.keywords} placeholder="payments" onChange={(event) => change({ keywords: event.target.value })} />}</Field>
        <Button tone="primary" type="submit" disabled={!!busy || (search !== null && !search.done)}>{search && !search.done ? "Searching…" : "Search"}</Button>
      </form>
      {search && <Progress search={search} />}
      {postings.error && <Failed message={postings.error} />}
      {postings.data && (
        <Results
          postings={postings.data} sources={sources.data ?? []} focus={focus} searching={search !== null && !search.done}
          reload={postings.reload} go={go}
        />
      )}
      {dialog === "sources" && sources.data && <Sources sources={sources.data} reload={sources.reload} onClose={() => setDialog(null)} />}
      {dialog === "add" && <AddOpening onClose={() => setDialog(null)} onAdded={async (id) => { await postings.reload(); setDialog(null); go(`/openings/${id}`); }} />}
    </section>
  );
}

function Progress({ search }: { search: SearchRun }) {
  const finished = search.sources.filter((source) => source.state === "done" || source.state === "failed" || source.state === "blocked");
  const problems = search.sources.filter((source) => source.state === "failed" || source.state === "blocked");
  return (
    <div className="progress" role="status">
      <div className="meter" aria-hidden="true"><i style={{ width: `${(finished.length / search.sources.length) * 100}%` }} /></div>
      <p>
        {search.done ? `Checked ${search.sources.length} sources.` : `Checked ${finished.length} of ${search.sources.length} sources.`} {search.matched} {search.matched === 1 ? "opening matches" : "openings match"}.
      </p>
      {problems.length > 0 && (
        <details>
          <summary>{problems.length} {problems.length === 1 ? "source was" : "sources were"} not read</summary>
          <ul className="plain">{problems.map((source) => <li key={source.id}><b>{source.name}</b> · {source.message}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

const ALL = "";

function Results({ postings, sources, focus, searching, reload, go }: {
  postings: PostingSummary[]; sources: Source[]; focus: string; searching: boolean; reload: () => Promise<void>; go: (path: string) => void;
}) {
  const initial: Show = postings.find((posting) => posting.id === focus)?.inLatestSearch === false ? "all" : postings.some((posting) => posting.inLatestSearch) ? "latest" : "all";
  const [show, setShow] = useState<Show>(initial);
  const [company, setCompany] = useState(ALL);
  const [role, setRole] = useState(ALL);
  const [openOnly, setOpenOnly] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(PAGE);
  const { busy, act } = useAction();
  const notify = useNotify();

  useEffect(() => { if (searching) setShow("latest"); }, [searching]);
  useEffect(() => setCount(PAGE), [show, company, role]);

  const inView = useMemo(() => postings.filter((posting) => {
    if (show === "dismissed") return posting.triage === "dismissed";
    if (posting.triage === "dismissed") return false;
    if (openOnly && posting.availability === "closed") return false;
    if (show === "latest") return posting.inLatestSearch;
    if (show === "reviewing") return posting.triage === "reviewing";
    return true;
  }), [postings, show, openOnly]);
  const unique = (values: string[]) => [...new Set(values)].sort((a, b) => a.localeCompare(b));
  const shown = inView.filter((posting) => (!company || posting.company === company) && (!role || posting.role === role));
  const selected = postings.find((posting) => posting.id === focus) ?? shown[0];
  const chosen = shown.filter((posting) => picked.has(posting.id) && !posting.positionId);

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
    return searching ? null : <Empty title="No openings saved"><p>Run a search, or add one opening by its address.</p></Empty>;
  }
  return (
    <div className="openings">
      <div className="openings-list">
        <Segmented label="Show" value={show} onChange={setShow} options={[["latest", "Latest search"], ["reviewing", "Review later"], ["all", "All saved"], ["dismissed", "Dismissed"]]} />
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
                type="checkbox" aria-label={`Select ${posting.title}, ${posting.company}`} disabled={!!posting.positionId} checked={picked.has(posting.id)}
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
        {shown.length === 0 && <Empty title={show === "latest" ? "Nothing matched that search" : "Nothing here"}><p>{show === "latest" ? "Try a broader role or location, or turn on more sources." : "Change the filters to see more."}</p></Empty>}
        {shown.length > count && <Button onClick={() => setCount(count + PAGE)}>Show {Math.min(PAGE, shown.length - count)} more</Button>}
      </div>
      {selected && <Detail key={selected.id} id={selected.id} sources={sources} busy={!!busy} reload={reload} onTriage={(to) => triage([selected.id], to)} go={go} />}
    </div>
  );
}

function Detail({ id, sources, busy, reload, onTriage, go }: {
  id: string; sources: Source[]; busy: boolean; reload: () => Promise<void>; onTriage: (to: Triage) => void; go: (path: string) => void;
}) {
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
      <p className="row small"><AvailabilityTag value={p.availability} /><span className="muted">checked {ago(p.lastCheckedAt)} · {p.url ? <a href={p.url} target="_blank" rel="noreferrer">{from}</a> : from}</span></p>
      <div className="row">
        {p.positionId ? (
          <Button tone="primary" onClick={() => go(`/board/${p.positionId}`)}>Open on the board</Button>
        ) : (
          <>
            <Button tone="primary" disabled={busy} onClick={() => onTriage("interested")}>Mark Interested</Button>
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
        <p className="muted">Roundbook reads public listings only. It follows each site's access rules, waits between requests and never signs in.</p>
        <form className="save-bar" onSubmit={(event) => { event.preventDefault(); void act("add", async () => {
          const added = await api<Source>("POST", "/api/sources", { url: address, name: employer });
          await reload();
          setAddress("");
          setEmployer("");
          notify(`${added.name} added to your sources.`);
        }); }}>
          <Field label="Add an employer's careers page" hint="Greenhouse, Lever and Ashby addresses work." className="grow">{(id) => <input id={id} type="url" required value={address} placeholder="https://jobs.lever.co/employer" onChange={(event) => setAddress(event.target.value)} />}</Field>
          <Field label="Employer name" hint="Optional. Taken from the page when empty.">{(id) => <input id={id} value={employer} onChange={(event) => setEmployer(event.target.value)} />}</Field>
          <Button type="submit" disabled={!!busy}>{busy === "add" ? "Reading…" : "Add"}</Button>
        </form>
        {groups.map(([name, group]) => group.length > 0 && (
          <section key={name}>
            <h3>{name}</h3>
            <ul className="source-list">
              {group.map((source) => (
                <li key={source.id}>
                  <label className="check">
                    <input type="checkbox" checked={source.enabled} onChange={(event) => { const enabled = event.target.checked; void act(source.id, async () => { await api("PUT", `/api/sources/${encodeURIComponent(source.id)}`, { enabled }); await reload(); }); }} /> {source.name}
                  </label>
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

function AddOpening({ onAdded, onClose }: { onAdded: (id: string) => Promise<void>; onClose: () => void }) {
  const [mode, setMode] = useState<"url" | "paste">("url");
  const [form, setForm] = useState({ url: "", company: "", title: "", location: "", description: "" });
  const { busy, act } = useAction();
  const change = (part: Partial<typeof form>) => setForm({ ...form, ...part });
  const text = (key: "url" | "company" | "title" | "location", label: string, required: boolean, type = "text") => (
    <Field label={label}>{(id) => <input id={id} type={type} required={required} value={form[key]} onChange={(event) => change({ [key]: event.target.value })} />}</Field>
  );
  return (
    <Dialog title="Add an opening" onClose={onClose} wide={mode === "paste"}>
      <Segmented label="How to add it" value={mode} onChange={setMode} options={[["url", "By address"], ["paste", "Paste the text"]]} />
      <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("add", async () => {
        const { id } = await api<PostingDetail>("POST", mode === "url" ? "/api/postings/url" : "/api/postings/paste", form);
        await onAdded(id);
      }); }}>
        {mode === "url" ? text("url", "Address of the posting", true, "url") : (
          <>
            <div className="grid-2">{text("company", "Company", true)}{text("title", "Job title", true)}</div>
            <div className="grid-2">{text("location", "Location", false)}{text("url", "Address, if it has one", false, "url")}</div>
            <Field label="Description">{(id) => <textarea id={id} rows={12} value={form.description} onChange={(event) => change({ description: event.target.value })} />}</Field>
          </>
        )}
        <div><Button tone="primary" type="submit" disabled={!!busy}>{busy ? "Adding…" : "Add opening"}</Button></div>
      </form>
    </Dialog>
  );
}
