import type { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import type {
  Availability, PostingDetail, PostingSummary, SearchQuery, SearchRun, Source, Triage,
} from "../../shared/types.ts";
import { roleFromTitle } from "../../shared/roles.ts";
import { all, get, getMeta, newId, now, run, setMeta, tx } from "../db.ts";
import { AppError, notFound } from "../errors.ts";
import { AccessDenied, type PublicClient } from "./client.ts";
import {
  boardFromUrl, canonicalUrl, fromGreenhouse, fromJobPage, fromLever, INDEXES, matchesQuery, readSource, type RawPosting,
} from "./sources.ts";
import { employerRounds, tidy } from "./text.ts";

type BoardSource = Source & { token: string };

const BOARD_HOME = {
  greenhouse: (token: string) => `https://job-boards.greenhouse.io/${token}`,
  lever: (token: string) => `https://jobs.lever.co/${token}`,
  ashby: (token: string) => `https://jobs.ashbyhq.com/${token}`,
};

const STARTER_BOARDS = JSON.parse(readFileSync(new URL("./employers.json", import.meta.url), "utf8")) as {
  kind: "greenhouse" | "lever" | "ashby";
  token: string;
  name: string;
}[];

export interface PostingRow {
  id: string;
  source: string;
  external_id: string | null;
  url: string | null;
  company: string;
  title: string;
  location: string;
  remote: number;
  description: string;
  posted_at: string | null;
  first_seen_at: string;
  last_checked_at: string;
  availability: Availability;
  triage: Triage;
  search_id: string | null;
}

export function listSources(db: DatabaseSync): BoardSource[] {
  const saved = new Map(
    all<{ id: string; kind: Source["kind"]; name: string; token: string; custom: number; enabled: number }>(db, "SELECT * FROM sources").map((row) => [row.id, row]),
  );
  const sources: BoardSource[] = INDEXES.map((index) => ({
    ...index, kind: "index", token: "", custom: false, enabled: saved.get(index.id)?.enabled !== 0,
  }));
  for (const board of STARTER_BOARDS) {
    const id = `${board.kind}:${board.token}`;
    sources.push({ ...board, id, home: BOARD_HOME[board.kind](board.token), custom: false, enabled: saved.get(id)?.enabled !== 0 });
  }
  for (const row of saved.values()) {
    if (row.custom !== 1) continue;
    const kind = row.kind as "greenhouse" | "lever" | "ashby";
    sources.push({ id: row.id, kind, name: row.name, token: row.token, home: BOARD_HOME[kind](row.token), custom: true, enabled: row.enabled === 1 });
  }
  return sources;
}

export function setSourceEnabled(db: DatabaseSync, id: string, enabled: boolean): void {
  const source = listSources(db).find((s) => s.id === id);
  if (!source) throw notFound("This source");
  run(
    db,
    `INSERT INTO sources (id, kind, name, token, custom, enabled) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET enabled = excluded.enabled`,
    id, source.kind, source.name, source.token, source.custom ? 1 : 0, enabled ? 1 : 0,
  );
}

export function removeSource(db: DatabaseSync, id: string): void {
  if (run(db, "DELETE FROM sources WHERE id = ? AND custom = 1", id) === 0) throw notFound("This employer board");
}

export async function addBoard(db: DatabaseSync, client: PublicClient, address: string, employer: string): Promise<Source> {
  const board = boardFromUrl(address.trim());
  if (!board) {
    throw new AppError(400, "That address isn't a Greenhouse, Lever or Ashby careers page. For any other employer, add the single posting by its address or paste its text.");
  }
  const id = `${board.kind}:${board.token}`;
  if (listSources(db).some((source) => source.id === id)) throw new AppError(409, "That employer is already in your sources.");
  const name = employer || board.token.replace(/[-_]+/g, " ").replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
  const source: BoardSource = { id, kind: board.kind, name, token: board.token, home: BOARD_HOME[board.kind](board.token), custom: true, enabled: true };
  let result;
  try {
    result = await readSource(client, source, { role: "", location: "", keywords: "" });
  } catch (error) {
    throw new AppError(502, `That careers page could not be read. ${reason(error)}`);
  }
  // Greenhouse names the employer in each posting; the other systems only give the address token.
  const company = !employer && board.kind === "greenhouse" ? result.postings[0]?.company : undefined;
  run(db, "INSERT INTO sources (id, kind, name, token, custom, enabled) VALUES (?, ?, ?, ?, 1, 1)", id, board.kind, company ?? name, board.token);
  return { ...source, name: company ?? name };
}

function reason(error: unknown): string {
  if (error instanceof AccessDenied) return error.message;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENETUNREACH") return "The site could not be reached. Check your connection.";
  return error instanceof Error ? error.message : "The site could not be read.";
}

/** Inserts a posting or refreshes the one already saved under its source ID or address. */
export function savePosting(db: DatabaseSync, raw: RawPosting, searchId: string | null, triage: Triage = "new"): string {
  const existing =
    (raw.externalId && get<PostingRow>(db, "SELECT * FROM postings WHERE source = ? AND external_id = ?", raw.source, raw.externalId)) ||
    (raw.url && get<PostingRow>(db, "SELECT * FROM postings WHERE url = ?", raw.url));
  if (existing) {
    run(
      db,
      `UPDATE postings SET title = ?, location = ?, remote = ?, description = ?, posted_at = coalesce(?, posted_at),
         last_checked_at = ?, availability = 'open', search_id = coalesce(?, search_id) WHERE id = ?`,
      raw.title, raw.location, raw.remote ? 1 : 0, raw.description || existing.description, raw.postedAt, now(), searchId, existing.id,
    );
    return existing.id;
  }
  const id = newId();
  run(
    db,
    `INSERT INTO postings (id, source, external_id, url, company, title, location, remote, description, posted_at,
       first_seen_at, last_checked_at, availability, triage, search_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    id, raw.source, raw.externalId, raw.url, raw.company, raw.title, raw.location, raw.remote ? 1 : 0, raw.description,
    raw.postedAt, now(), now(), triage, searchId,
  );
  return id;
}

export async function previewSearch(db: DatabaseSync, client: PublicClient, query: SearchQuery, sourceIds: string[], roles: string[], sourceRoles: Record<string, string[]>) {
  if (sourceIds.length === 0 || new Set(sourceIds).size !== sourceIds.length) {
    throw new AppError(400, "Choose at least one source without duplicates.");
  }
  const available = listSources(db);
  const sources = sourceIds.map((id) => available.find((source) => source.id === id));
  if (sources.some((source) => !source)) throw new AppError(400, "A selected source no longer exists.");
  const selected = sources as BoardSource[];
  if (selected.some((source) => source.kind === "index") && selected.some((source) => source.kind !== "index")) {
    throw new AppError(400, "Search employer boards and discovery feeds separately.");
  }
  const results = await Promise.all(selected.map(async (source) => {
    try {
      const result = await readSource(client, source, query, true);
      const selectedRoles = sourceRoles[source.id] ?? roles;
      return {
        id: source.id, name: source.name, state: "done" as const, message: "", read: result.postings.length,
        checkedAt: now(), postings: result.postings.filter((posting) => posting.title && posting.company &&
          !(Object.hasOwn(sourceRoles, source.id) && selectedRoles.length === 0) &&
          (selectedRoles.length ? selectedRoles : [""]).some((role) => matchesQuery({ ...query, role }, posting))),
      };
    } catch (error) {
      return { id: source.id, name: source.name, state: error instanceof AccessDenied ? "blocked" as const : "failed" as const,
        message: reason(error), read: 0, checkedAt: null, postings: [] };
    }
  }));
  return { query, sources: results };
}

export class Searches {
  readonly #runs = new Map<string, SearchRun>();
  readonly #previews = new Map<string, { posting: RawPosting; db: DatabaseSync; checkedAt: string | null }>();
  readonly #pending = new Set<Promise<void>>();
  readonly #client: PublicClient;
  constructor(client: PublicClient) {
    this.#client = client;
  }

  async preview(database: () => DatabaseSync, query: SearchQuery, sourceIds: string[], roles: string[], sourceRoles: Record<string, string[]>) {
    const db = database();
    const result = await previewSearch(db, this.#client, query, sourceIds, roles, sourceRoles);
    if (database() !== db) throw new AppError(409, "The workspace was restored during this search. Search again.");
    setMeta(db, "last_search", JSON.stringify({ id: newId(), ...query, roles }));
    return { ...result, sources: result.sources.map((source) => ({ ...source, postings: source.postings.map((posting) => {
      const id = newId();
      if (this.#previews.size >= 10_000) this.#previews.delete(this.#previews.keys().next().value!);
      this.#previews.set(id, { posting, db, checkedAt: source.checkedAt });
      return { ...posting, id };
    }) })) };
  }

  async previewManual(database: () => DatabaseSync, input: { url: string; company: string; title: string; location: string; description: string }) {
    const db = database();
    let posting: RawPosting;
    if (input.company && input.title) {
      const url = input.url ? canonicalUrl(input.url) : null;
      if (input.url && !url?.startsWith("https://")) throw new AppError(400, "Enter a public HTTPS address.");
      posting = { source: "pasted", externalId: null, url, company: input.company, title: input.title, location: input.location,
        remote: /\bremote\b/i.test(input.location), description: tidy(input.description), postedAt: null };
    } else {
      const url = canonicalUrl(input.url);
      if (!url?.startsWith("https://")) throw new AppError(400, "Enter the full HTTPS address of the posting.");
      let found: Fetched;
      try {
        found = await fetchPosting(this.#client, url, listSources(db));
      } catch (error) {
        throw new AppError(502, `That page could not be read. ${reason(error)} You can paste its text instead.`);
      }
      if (found.state === "closed") throw new AppError(410, "That posting is closed.");
      if (found.state !== "open" || !found.posting.title || !found.posting.company) throw new AppError(422, "That page could not be read. Paste its text instead.");
      posting = found.posting;
    }
    if (database() !== db) throw new AppError(409, "The workspace was restored during this preview. Preview again.");
    const id = newId();
    if (this.#previews.size >= 10_000) this.#previews.delete(this.#previews.keys().next().value!);
    const checkedAt = input.company && input.title ? null : now();
    this.#previews.set(id, { posting, db, checkedAt });
    return { ...posting, id, checkedAt };
  }

  savePreview(db: DatabaseSync, id: string, alternateIds: string[] = []): PostingDetail {
    const preview = this.#previews.get(id);
    if (!preview || preview.db !== db) throw notFound("This preview");
    const { posting } = preview;
    if (alternateIds.length > 100) throw new AppError(400, "Too many references for one posting.");
    const alternatives = alternateIds.map((alternateId) => {
      const alternate = this.#previews.get(alternateId);
      if (!alternate || alternate.db !== db) throw notFound("This preview");
      return alternate;
    });
    const linked = [posting];
    const remaining = alternatives.map((alternative) => alternative.posting);
    while (remaining.length) {
      const index = remaining.findIndex((other) => linked.some((item) =>
        (item.url && item.url === other.url) || (item.requisitionId && item.source === other.source && item.requisitionId === other.requisitionId && item.company.trim().toLowerCase() === other.company.trim().toLowerCase())));
      if (index < 0) throw new AppError(400, "These previews do not identify the same posting.");
      linked.push(remaining.splice(index, 1)[0]!);
    }
    const saved = tx(db, () => {
      const savedId = savePosting(db, posting, null, "reviewing");
      if (posting.source === "pasted") run(db, "UPDATE postings SET availability = 'unverified' WHERE id = ? AND source = 'pasted'", savedId);
      const key = `posting_sources:${savedId}`;
      const previous = JSON.parse(getMeta(db, key) ?? "[]") as { source: string; url: string | null; checkedAt: string | null }[];
      for (const item of [preview, ...alternatives]) {
        const existing = previous.find((ref) => ref.source === item.posting.source && ref.url === item.posting.url);
        if (existing) existing.checkedAt = item.checkedAt;
        else previous.push({ source: item.posting.source, url: item.posting.url, checkedAt: item.checkedAt });
      }
      setMeta(db, key, JSON.stringify(previous));
      return savedId;
    });
    return postingDetail(db, saved);
  }

  async settle(): Promise<void> {
    await Promise.allSettled(this.#pending);
  }

  get(id: string): SearchRun {
    const found = this.#runs.get(id);
    if (!found) throw notFound("This search");
    return found;
  }

  start(database: () => DatabaseSync, query: SearchQuery): SearchRun {
    if (query.role === "" && query.keywords === "") throw new AppError(400, "Enter a role or a keyword to search for.");
    const db = database();
    const sources = listSources(db).filter((source) => source.enabled);
    if (sources.length === 0) throw new AppError(400, "Turn on at least one source to search.");
    const search: SearchRun = {
      id: newId(),
      query,
      done: false,
      matched: 0,
      sources: sources.map(({ id, name }) => ({ id, name, state: "waiting", read: 0, matched: 0, message: "" })),
    };
    this.#runs.set(search.id, search);
    setMeta(db, "last_search", JSON.stringify({ id: search.id, ...query }));
    const work = Promise.all(sources.map((source, index) => this.#read(database, search, source, search.sources[index]!))).then(() => {
      search.done = true;
    });
    this.#pending.add(work);
    void work.then(() => this.#pending.delete(work), () => this.#pending.delete(work));
    return search;
  }

  async #read(database: () => DatabaseSync, search: SearchRun, source: BoardSource, report: SearchRun["sources"][number]): Promise<void> {
    report.state = "checking";
    try {
      const result = await readSource(this.#client, source, search.query);
      const matches = result.postings.filter((posting) => posting.title && posting.company && matchesQuery(search.query, posting));
      // Asked again after the wait: a restore may have replaced the database meanwhile.
      const db = database();
      tx(db, () => {
        for (const posting of matches) savePosting(db, posting, search.id);
        if (result.complete) closeMissing(db, source.id, new Set(result.postings.map((posting) => posting.externalId!)));
      });
      report.read = result.postings.length;
      report.matched = matches.length;
      search.matched += matches.length;
      report.state = "done";
    } catch (error) {
      report.state = error instanceof AccessDenied ? "blocked" : "failed";
      report.message = reason(error);
      run(database(), "UPDATE postings SET availability = 'unverified' WHERE source = ? AND availability = 'open'", source.id);
    }
  }
}

function closeMissing(db: DatabaseSync, source: string, listed: Set<string>): void {
  const saved = all<{ id: string; external_id: string }>(
    db, "SELECT id, external_id FROM postings WHERE source = ? AND availability != 'closed' AND external_id IS NOT NULL", source,
  );
  for (const posting of saved) {
    if (!listed.has(posting.external_id)) {
      run(db, "UPDATE postings SET availability = 'closed', last_checked_at = ? WHERE id = ?", now(), posting.id);
    }
  }
}

type Fetched = { state: "open"; posting: RawPosting } | { state: "closed" } | { state: "unverified" };

async function fetchPosting(client: PublicClient, url: string, boards: BoardSource[]): Promise<Fetched> {
  const board = boardFromUrl(url);
  if (board?.jobId) {
    const id = `${board.kind}:${board.token}`;
    const name = boards.find((source) => source.id === id)?.name ?? board.token;
    if (board.kind === "ashby") {
      const source: BoardSource = { id, kind: "ashby", name, token: board.token, home: "", enabled: true, custom: false };
      const result = await readSource(client, source, { role: "", location: "", keywords: "" });
      const posting = result.postings.find((job) => job.externalId === board.jobId);
      return posting ? { state: "open", posting } : { state: "closed" };
    }
    const api =
      board.kind === "greenhouse"
        ? `https://boards-api.greenhouse.io/v1/boards/${board.token}/jobs/${board.jobId}`
        : `https://api.lever.co/v0/postings/${board.token}/${board.jobId}`;
    const response = await client.get(api, { fresh: true });
    if (response.status === 404 || response.status === 410) return { state: "closed" };
    if (response.status !== 200) throw new Error(`The site answered with status ${response.status}.`);
    const job = JSON.parse(response.body);
    return { state: "open", posting: board.kind === "greenhouse" ? fromGreenhouse(id, name, job) : fromLever(id, name, job) };
  }
  const response = await client.get(url, { fresh: true });
  if (response.status === 404 || response.status === 410) return { state: "unverified" };
  if (response.status !== 200) throw new Error(`The site answered with status ${response.status}.`);
  const posting = fromJobPage(response.body, url);
  return posting ? { state: "open", posting } : { state: "unverified" };
}

/** Reads one posting again: open, confirmed closed, or unverified when the site gives no clear answer. */
export async function checkPosting(database: () => DatabaseSync, client: PublicClient, id: string): Promise<PostingDetail> {
  const db = database();
  const before = postingRow(db, id);
  if (!before.url) throw new AppError(400, "This posting was pasted in, so there is no page to check.");
  let state: Availability;
  let description = "";
  try {
    const found = await fetchPosting(client, before.url, listSources(db));
    state = found.state;
    if (found.state === "open") description = found.posting?.description ?? "";
  } catch {
    state = "unverified";
  }
  if (database() !== db) throw new AppError(409, "The workspace was restored during this check. Check again.");
  run(
    db,
    "UPDATE postings SET availability = ?, last_checked_at = CASE WHEN ? = 'unverified' THEN last_checked_at ELSE ? END, description = CASE WHEN ? = '' THEN description ELSE ? END WHERE id = ?",
    state, state, now(), description, description, id,
  );
  return postingDetail(db, id);
}

export async function addPostingByUrl(database: () => DatabaseSync, client: PublicClient, address: string): Promise<PostingDetail> {
  const url = canonicalUrl(address.trim());
  if (!url?.startsWith("https://")) throw new AppError(400, "Enter the full https address of the posting.");
  let found: Fetched;
  try {
    found = await fetchPosting(client, url, listSources(database()));
  } catch (error) {
    throw new AppError(502, `That page could not be read. ${reason(error)} You can paste the posting's text instead.`);
  }
  if (found.state === "closed") throw new AppError(410, "That posting is closed: its page no longer exists.");
  if (found.state !== "open" || !found.posting.title || !found.posting.company) {
    throw new AppError(422, "That page doesn't publish its job details in a readable form. Paste the posting's text instead.");
  }
  const db = database();
  return postingDetail(db, savePosting(db, found.posting, null, "reviewing"));
}

export function addPastedPosting(db: DatabaseSync, input: { company: string; title: string; location: string; url: string; description: string }): string {
  if (!input.company || !input.title) throw new AppError(400, "Enter the company and the job title.");
  const url = canonicalUrl(input.url);
  if (url && get(db, "SELECT 1 FROM postings WHERE url = ?", url)) throw new AppError(409, "That posting is already in your openings.");
  return savePosting(
    db,
    {
      source: "pasted", externalId: null, url, company: input.company, title: input.title, location: input.location,
      remote: /\bremote\b/i.test(input.location), description: tidy(input.description), postedAt: null,
    },
    null,
    "reviewing",
  );
}

export function postingRow(db: DatabaseSync, id: string): PostingRow {
  const row = get<PostingRow>(db, "SELECT * FROM postings WHERE id = ?", id);
  if (!row) throw notFound("This posting");
  return row;
}

export function lastSearch(db: DatabaseSync): (SearchQuery & { id: string }) | null {
  const saved = getMeta(db, "last_search");
  return saved ? JSON.parse(saved) : null;
}

const SUMMARY = `
  SELECT p.*, po.id AS position_id, EXISTS (SELECT 1 FROM companies c WHERE c.name = p.company) AS known_company
  FROM postings p LEFT JOIN positions po ON po.posting_id = p.id`;
type SummaryRow = PostingRow & { position_id: string | null; known_company: number };

function summary(row: SummaryRow, searchId: string | undefined): PostingSummary {
  return {
    id: row.id,
    source: row.source,
    url: row.url,
    company: row.company,
    title: row.title,
    role: roleFromTitle(row.title),
    location: row.location,
    remote: row.remote === 1,
    postedAt: row.posted_at,
    firstSeenAt: row.first_seen_at,
    lastCheckedAt: row.last_checked_at,
    availability: row.availability,
    triage: row.triage,
    inLatestSearch: searchId !== undefined && row.search_id === searchId,
    positionId: row.position_id,
    knownCompany: row.known_company === 1,
  };
}

export function listPostings(db: DatabaseSync): PostingSummary[] {
  const searchId = lastSearch(db)?.id;
  return all<SummaryRow>(db, `${SUMMARY} ORDER BY coalesce(p.posted_at, p.first_seen_at) DESC`).map((row) => summary(row, searchId));
}

export function postingDetail(db: DatabaseSync, id: string): PostingDetail {
  const row = get<SummaryRow>(db, `${SUMMARY} WHERE p.id = ?`, id);
  if (!row) throw notFound("This posting");
  return { ...summary(row, lastSearch(db)?.id), description: row.description, employerRounds: employerRounds(row.description),
    sourceReferences: JSON.parse(getMeta(db, `posting_sources:${id}`) ?? "[]") as { source: string; url: string | null; checkedAt: string | null }[] };
}

export function setTriage(db: DatabaseSync, ids: string[], triage: Exclude<Triage, "interested">): void {
  tx(db, () => {
    for (const id of ids) {
      if (get(db, "SELECT 1 FROM positions WHERE posting_id = ?", id)) continue;
      run(db, "UPDATE postings SET triage = ? WHERE id = ?", triage, id);
    }
  });
}
