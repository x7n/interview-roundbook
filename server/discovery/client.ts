import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP } from "node:net";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const USER_AGENT = "InterviewRoundbook/0.1";
const MAX_BYTES = 60 * 1024 * 1024;
const TIMEOUT_MS = 45_000;
const CACHE_MS = 10 * 60_000;
const MIN_GAP_MS = 1_000;
const MAX_GAP_MS = 10_000;

export interface Response {
  status: number;
  location?: string;
  contentType?: string;
  body: string;
}
export type Transport = (url: string, headers: Record<string, string>) => Promise<Response>;

/** The site's published access rules exclude this address. */
export class AccessDenied extends Error {}

const PRIVATE = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) PRIVATE.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  // BlockList also applies its IPv4 ranges to IPv4-mapped IPv6 addresses.
  return !PRIVATE.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * One GET with no cookies and no body. The address is checked inside the
 * connection's own lookup, so a public name cannot resolve to this computer or
 * its network between the check and the request.
 */
export const httpsTransport: Transport = (url, headers) =>
  new Promise((resolve, reject) => {
    const target = new URL(url);
    const host = target.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) && !isPublicAddress(host)) {
      reject(new AccessDenied("Only public web addresses can be opened."));
      return;
    }
    const req = request(
      target,
      {
        method: "GET",
        headers: { ...headers, "accept-encoding": "gzip, br" },
        timeout: TIMEOUT_MS,
        lookup: (hostname, options, callback) => {
          dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
            if (error) return callback(error, "", 0);
            const found = addresses as LookupAddress[];
            if (found.length === 0 || found.some((a) => !isPublicAddress(a.address))) {
              return callback(new AccessDenied("Only public web addresses can be opened."), "", 0);
            }
            if (options.all) return (callback as (e: null, a: LookupAddress[]) => void)(null, found);
            callback(null, found[0]!.address, found[0]!.family);
          });
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) req.destroy(new Error("The page is too large to read."));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            const raw = Buffer.concat(chunks);
            const limit = { maxOutputLength: MAX_BYTES };
            const encoding = res.headers["content-encoding"];
            const body =
              encoding === "gzip" ? gunzipSync(raw, limit)
              : encoding === "br" ? brotliDecompressSync(raw, limit)
              : encoding === "deflate" ? inflateSync(raw, limit)
              : raw;
            resolve({
              status: res.statusCode ?? 0,
              location: res.headers.location,
              contentType: res.headers["content-type"],
              body: body.toString("utf8"),
            });
          } catch (error) {
            reject(error as Error);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("The site took too long to answer.")));
    req.on("error", reject);
    req.end();
  });

interface Rules {
  rules: { allow: boolean; pattern: RegExp; length: number }[];
  gapMs: number;
}
const OPEN_ACCESS: Rules = { rules: [], gapMs: MIN_GAP_MS };
const NO_ACCESS: Rules = { rules: [{ allow: false, pattern: /^/, length: 1 }], gapMs: MIN_GAP_MS };

function pathPattern(path: string): RegExp {
  const anchored = path.endsWith("$");
  const body = (anchored ? path.slice(0, -1) : path)
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

/** RFC 9309 groups: the group naming this crawler wins, otherwise the "*" group. */
export function parseRobots(text: string): Rules {
  const groups = new Map<string, Rules>();
  let agents: string[] = [];
  let readingAgents = false;
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(#.*)?$/i.exec(line);
    if (!match) continue;
    const field = match[1]!.toLowerCase();
    const value = match[2]!;
    if (field === "user-agent") {
      if (!readingAgents) agents = [];
      readingAgents = true;
      agents.push(value.toLowerCase());
      if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), { rules: [], gapMs: MIN_GAP_MS });
      continue;
    }
    if (field !== "allow" && field !== "disallow" && field !== "crawl-delay") continue;
    readingAgents = false;
    for (const agent of agents) {
      const group = groups.get(agent)!;
      if (field === "crawl-delay") {
        const seconds = Number(value);
        if (seconds > 0) group.gapMs = Math.min(Math.max(seconds * 1000, MIN_GAP_MS), MAX_GAP_MS);
      } else if (value !== "") {
        group.rules.push({ allow: field === "allow", pattern: pathPattern(value), length: value.length });
      }
    }
  }
  return groups.get("interviewroundbook") ?? groups.get("*") ?? OPEN_ACCESS;
}

export function allowsPath(rules: Rules, path: string): boolean {
  let best: Rules["rules"][number] | null = null;
  for (const rule of rules.rules) {
    if (!rule.pattern.test(path)) continue;
    if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

/**
 * Reads public pages one at a time per site. It knows nothing about the
 * workspace: callers hand it an address, and that address is all it can send.
 */
export class PublicClient {
  readonly #transport: Transport;
  readonly #gapMs: number | null;
  readonly #robots = new Map<string, Promise<Rules>>();
  readonly #queues = new Map<string, Promise<unknown>>();
  readonly #lastStart = new Map<string, number>();
  readonly #cache = new Map<string, { at: number; response: Response }>();

  /** gapMs replaces the pause between requests; only a recorded transport should shorten it. */
  constructor(transport: Transport = httpsTransport, gapMs: number | null = null) {
    this.#transport = transport;
    this.#gapMs = gapMs;
  }

  async get(address: string, options: { fresh?: boolean; onRead?: (at: number, cached: boolean) => void } = {}): Promise<Response> {
    const cached = this.#cache.get(address);
    if (cached && !options.fresh && Date.now() - cached.at < CACHE_MS) { options.onRead?.(cached.at, true); return cached.response; }
    let url = new URL(address);
    for (let hop = 0; hop < 5; hop += 1) {
      if (url.protocol !== "https:" || url.username || url.password) throw new AccessDenied("Only public https pages without sign-in credentials can be opened.");
      const rules = await this.#rules(url.origin);
      if (!allowsPath(rules, url.pathname + url.search)) {
        throw new AccessDenied(`${url.host} asks automated readers not to open this page.`);
      }
      const response = await this.#send(url, rules.gapMs);
      if (response.status >= 300 && response.status < 400 && response.location) {
        url = new URL(response.location, url);
        continue;
      }
      if (response.status === 200) { const at = Date.now(); this.#cache.set(address, { at, response }); options.onRead?.(at, false); }
      return response;
    }
    throw new Error("The address redirects too many times.");
  }

  async json(address: string, options: { fresh?: boolean; onRead?: (at: number, cached: boolean) => void } = {}): Promise<unknown> {
    const response = await this.get(address, options);
    if (response.status !== 200) throw new Error(`${new URL(address).host} answered with status ${response.status}.`);
    return JSON.parse(response.body);
  }

  #rules(origin: string): Promise<Rules> {
    let rules = this.#robots.get(origin);
    if (!rules) {
      rules = this.#send(new URL("/robots.txt", origin), MIN_GAP_MS).then((response) => {
        if (response.status === 200) return parseRobots(response.body);
        // RFC 9309: a missing or refused file sets no rules; a failing server means stay away.
        return response.status >= 500 ? NO_ACCESS : OPEN_ACCESS;
      });
      rules.catch(() => this.#robots.delete(origin));
      this.#robots.set(origin, rules);
    }
    return rules;
  }

  #send(url: URL, gapMs: number): Promise<Response> {
    const gap = this.#gapMs ?? gapMs;
    const turn = (this.#queues.get(url.host) ?? Promise.resolve()).then(async () => {
      const wait = (this.#lastStart.get(url.host) ?? 0) + gap - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      this.#lastStart.set(url.host, Date.now());
      return this.#transport(url.href, { "user-agent": USER_AGENT, accept: "application/json, text/html;q=0.9, text/plain;q=0.8" });
    });
    this.#queues.set(url.host, turn.catch(() => undefined));
    return turn;
  }
}
