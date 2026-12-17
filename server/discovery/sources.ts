import { normalizeTitle } from "../../shared/roles.ts";
import type { SearchQuery, Source } from "../../shared/types.ts";
import { PublicClient } from "./client.ts";
import { htmlToText, tidy } from "./text.ts";

export interface RawPosting {
  source: string;
  externalId: string | null;
  requisitionId?: string;
  url: string | null;
  company: string;
  title: string;
  location: string;
  remote: boolean;
  description: string;
  postedAt: string | null;
}

export interface SourceResult {
  postings: RawPosting[];
  /** True when the source lists every open role, so a missing one is closed. */
  complete: boolean;
}

type Json = Record<string, any>;

const str = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const iso = (value: unknown): string | null => {
  const time = typeof value === "number" ? value * (value < 1e11 ? 1000 : 1) : Date.parse(str(value));
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

/** The same posting reached through a campaign link or with a trailing slash is one posting. */
export function canonicalUrl(value: string | null | undefined): string | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|gh_src|lever-.*|ref|referrer|source|src)$/i.test(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.href;
}

const anywhere = (text: string): boolean => /\b(remote|anywhere|worldwide|distributed)\b/i.test(text);

export const boardUrl = {
  greenhouse: (token: string) => `https://boards-api.greenhouse.io/v1/boards/${token}/jobs`,
  lever: (token: string) => `https://api.lever.co/v0/postings/${token}?mode=json`,
  ashby: (token: string) => `https://api.ashbyhq.com/posting-api/job-board/${token}`,
};

export function fromGreenhouse(source: string, company: string, job: Json): RawPosting {
  const location = str(job.location?.name);
  return {
    source,
    externalId: String(job.id),
    requisitionId: str(job.requisition_id),
    url: canonicalUrl(job.absolute_url),
    company: str(job.company_name) || company,
    title: str(job.title),
    location,
    remote: anywhere(location),
    description: job.content ? htmlToText(str(job.content)) : "",
    postedAt: iso(job.first_published ?? job.updated_at),
  };
}

export function fromLever(source: string, company: string, job: Json): RawPosting {
  const places: string[] = job.categories?.allLocations ?? [str(job.categories?.location)];
  const location = places.filter(Boolean).join(" · ");
  const lists = (job.lists ?? []) as { text: string; content: string }[];
  const sections = lists.map((list) => `${list.text}\n${htmlToText(`<ul>${list.content}</ul>`)}`);
  return {
    source,
    externalId: String(job.id),
    url: canonicalUrl(job.hostedUrl),
    company,
    title: str(job.text),
    location,
    remote: job.workplaceType === "remote" || anywhere(location),
    description: tidy([str(job.descriptionPlain), ...sections, str(job.additionalPlain)].filter(Boolean).join("\n\n")),
    postedAt: iso(job.createdAt),
  };
}

export function fromAshby(source: string, company: string, job: Json): RawPosting {
  const more = ((job.secondaryLocations ?? []) as { location: string }[]).map((place) => place.location);
  const location = [str(job.location), ...more].filter(Boolean).join(" · ");
  return {
    source,
    externalId: String(job.id),
    url: canonicalUrl(job.jobUrl),
    company,
    title: str(job.title),
    location,
    remote: job.isRemote === true || anywhere(location),
    description: job.descriptionPlain ? tidy(str(job.descriptionPlain)) : htmlToText(str(job.descriptionHtml)),
    postedAt: iso(job.publishedAt),
  };
}

export function fromArbeitnow(job: Json): RawPosting {
  const remote = job.remote === true || anywhere(str(job.location));
  return {
    source: "arbeitnow",
    externalId: str(job.slug),
    url: canonicalUrl(job.url),
    company: str(job.company_name),
    title: str(job.title),
    location: str(job.location) || (remote ? "Remote" : ""),
    remote,
    description: htmlToText(str(job.description)),
    postedAt: iso(job.created_at),
  };
}

export function fromHimalayas(job: Json): RawPosting {
  const places = (job.locationRestrictions ?? []) as string[];
  return {
    source: "himalayas",
    externalId: str(job.guid),
    url: canonicalUrl(job.guid),
    company: str(job.companyName),
    title: str(job.title),
    location: places.length === 0 ? "Remote, worldwide" : `Remote, ${places.slice(0, 6).join(", ")}${places.length > 6 ? ` and ${places.length - 6} more` : ""}`,
    remote: true,
    description: htmlToText(str(job.description)),
    postedAt: iso(job.pubDate),
  };
}

export function fromJobicy(job: Json): RawPosting {
  return {
    source: "jobicy",
    externalId: String(job.id),
    url: canonicalUrl(job.url),
    company: htmlToText(str(job.companyName)),
    title: htmlToText(str(job.jobTitle)),
    location: `Remote, ${htmlToText(str(job.jobGeo)) || "worldwide"}`,
    remote: true,
    description: htmlToText(str(job.jobDescription)),
    postedAt: iso(job.pubDate),
  };
}

export const INDEXES: { id: string; name: string; home: string }[] = [
  { id: "himalayas", name: "Himalayas", home: "https://himalayas.app" },
  { id: "arbeitnow", name: "Arbeitnow", home: "https://www.arbeitnow.com" },
  { id: "jobicy", name: "Jobicy", home: "https://jobicy.com" },
];

export async function readSource(client: PublicClient, source: Source & { token: string }, query: SearchQuery, fresh = false): Promise<SourceResult> {
  if (source.kind === "greenhouse") {
    // Descriptions multiply the size of the answer, so ask for them only when keywords must be found in them.
    const data = (await client.json(boardUrl.greenhouse(source.token) + (query.keywords ? "?content=true" : ""), { fresh })) as Json;
    return { complete: true, postings: (data.jobs as Json[]).map((job) => fromGreenhouse(source.id, source.name, job)) };
  }
  if (source.kind === "lever") {
    const data = (await client.json(boardUrl.lever(source.token), { fresh })) as Json[];
    return { complete: true, postings: data.map((job) => fromLever(source.id, source.name, job)) };
  }
  if (source.kind === "ashby") {
    const data = (await client.json(boardUrl.ashby(source.token), { fresh })) as Json;
    const listed = (data.jobs as Json[]).filter((job) => job.isListed !== false);
    return { complete: true, postings: listed.map((job) => fromAshby(source.id, source.name, job)) };
  }
  if (source.id === "himalayas") {
    const terms = [query.role, query.keywords].filter(Boolean).join(" ");
    // Later pages are off limits under the site's access rules, so one page of the best matches is all there is.
    const data = (await client.json(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(terms)}`, { fresh })) as Json;
    return { complete: false, postings: (data.jobs as Json[]).map(fromHimalayas) };
  }
  if (source.id === "jobicy") {
    const data = (await client.json("https://jobicy.com/api/v2/remote-jobs?count=100", { fresh })) as Json;
    return { complete: false, postings: (data.jobs as Json[]).map(fromJobicy) };
  }
  const pages = [1, 2].map((page) => client.json(`https://www.arbeitnow.com/api/job-board-api?page=${page}`, { fresh }) as Promise<Json>);
  const data = await Promise.all(pages);
  return { complete: false, postings: data.flatMap((page) => (page.data as Json[]).map(fromArbeitnow)) };
}

/** Recognizes an employer's careers address on a supported hiring system. */
export function boardFromUrl(address: string): { kind: "greenhouse" | "lever" | "ashby"; token: string; jobId: string | null } | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  const [first, second, third] = url.pathname.split("/").filter(Boolean);
  if (/(^|\.)greenhouse\.io$/.test(url.hostname)) {
    const token = first === "embed" ? url.searchParams.get("for") : first;
    return token ? { kind: "greenhouse", token, jobId: second === "jobs" ? (third ?? null) : url.searchParams.get("token") } : null;
  }
  if (/^jobs\.(eu\.)?lever\.co$/.test(url.hostname) && first) return { kind: "lever", token: first, jobId: second ?? null };
  if (url.hostname === "jobs.ashbyhq.com" && first) return { kind: "ashby", token: decodeURIComponent(first), jobId: second ?? null };
  return null;
}

/** Reads the schema.org JobPosting block many careers pages publish for search engines. */
export function fromJobPage(html: string, address: string): RawPosting | null {
  for (const [, block] of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(block!);
    } catch {
      continue;
    }
    const queue = [data];
    while (queue.length > 0) {
      const node = queue.shift();
      if (Array.isArray(node)) queue.push(...node);
      if (typeof node !== "object" || node === null || Array.isArray(node)) continue;
      const job = node as Json;
      if (job["@graph"]) queue.push(job["@graph"]);
      if (![job["@type"]].flat().includes("JobPosting")) continue;
      const places = [job.jobLocation ?? []].flat().map((place: Json) => {
        const at = place?.address ?? {};
        return [at.addressLocality, at.addressRegion, at.addressCountry?.name ?? at.addressCountry].map(str).filter(Boolean).join(", ");
      });
      const remote = job.jobLocationType === "TELECOMMUTE";
      return {
        source: "page",
        externalId: null,
        url: canonicalUrl(address),
        company: str(job.hiringOrganization?.name) || str(job.hiringOrganization),
        title: htmlToText(str(job.title)),
        location: places.filter(Boolean).join(" · ") || (remote ? "Remote" : ""),
        remote,
        description: htmlToText(str(job.description)),
        postedAt: iso(job.datePosted),
      };
    }
  }
  return null;
}

const SAME_WORD: Record<string, string> = { developer: "engineer", engineering: "engineer", sr: "senior", jr: "junior" };
const words = (text: string): string[] =>
  normalizeTitle(text)
    .split(/[^\p{L}\p{N}+#.]+/u)
    .map((word) => word.replace(/^\.+|\.+$/g, ""))
    .filter(Boolean)
    .map((word) => SAME_WORD[word] ?? word);

/** Every role word in the title, any of the locations, and every keyword in the title or description. */
export function matchesQuery(query: SearchQuery, posting: RawPosting): boolean {
  const title = new Set(words(posting.title));
  if (!words(query.role).every((word) => title.has(word))) return false;
  const places = query.location.split(/[,;/]/).map((place) => place.trim().toLowerCase()).filter(Boolean);
  if (places.length > 0) {
    const location = posting.location.toLowerCase();
    if (!places.some((place) => (place === "remote" ? posting.remote : location.includes(place)))) return false;
  }
  const keywords = query.keywords.split(/[,;]/).map((word) => word.trim().toLowerCase()).filter(Boolean);
  if (keywords.length === 0) return true;
  const text = `${posting.title}\n${posting.description}`.toLowerCase();
  return keywords.every((word) => new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(text));
}
