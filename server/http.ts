import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { AppError } from "./errors.ts";

const CONTENT_SECURITY = [
  "default-src 'self'",
  "script-src 'self'",
  // Excalidraw and React set inline style attributes.
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

export interface Call {
  params: Record<string, string>;
  req: IncomingMessage;
  res: ServerResponse;
  json: <T = Record<string, unknown>>(limit?: number) => Promise<T>;
  bytes: (limit: number) => Promise<Buffer>;
}
type Handler = (call: Call) => unknown;

/**
 * Any web page can send requests to a local port, so a request is answered
 * only when it was addressed to this server by a loopback name and did not
 * come from another site.
 */
export function refusal(req: IncomingMessage, port: number): string | null {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host ?? "")) return "Roundbook only answers on this computer.";
  const origin = req.headers.origin;
  if (origin !== undefined && !hosts.some((host) => origin === `http://${host}`)) return "Another site tried to reach Roundbook.";
  const site = req.headers["sec-fetch-site"];
  const opening = req.headers["sec-fetch-mode"] === "navigate" && req.method === "GET" && !req.url?.startsWith("/api/");
  if (site !== undefined && site !== "same-origin" && site !== "none" && !opening) return "Another site tried to reach Roundbook.";
  return null;
}

export class Router {
  readonly #routes: { method: string; pattern: RegExp; names: string[]; handler: Handler }[] = [];

  on(route: string, handler: Handler): void {
    const [method = "", path = ""] = route.split(" ");
    const names: string[] = [];
    const pattern = path.replace(/:(\w+)/g, (_, name: string) => {
      names.push(name);
      return "([^/]+)";
    });
    this.#routes.push({ method, pattern: new RegExp(`^${pattern}$`), names, handler });
  }

  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const path = new URL(req.url ?? "/", "http://local").pathname;
    for (const { method, pattern, names, handler } of this.#routes) {
      if (method !== req.method) continue;
      const match = pattern.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(names.map((name, index) => [name, decodeURIComponent(match[index + 1]!)]));
      const bytes = (limit: number) => readBody(req, limit);
      const result = await handler({
        params, req, res, bytes,
        json: async <T>(limit = 1024 * 1024) => {
          const body = (await bytes(limit)).toString("utf8");
          try {
            return JSON.parse(body) as T;
          } catch {
            throw new AppError(400, "The request could not be read.");
          }
        },
      });
      if (!res.headersSent) send(res, 200, result ?? { ok: true });
      return;
    }
    throw new AppError(404, "There is nothing at this address.");
  }
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new AppError(413, `That is larger than the ${Math.round(limit / 1024 / 1024)} MB limit.`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function commonHeaders(res: ServerResponse): void {
  res.setHeader("content-security-policy", CONTENT_SECURITY);
  res.setHeader("cross-origin-resource-policy", "same-origin");
  res.setHeader("cross-origin-opener-policy", "same-origin");
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("cache-control", "no-store");
}

export function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

export function sendFile(res: ServerResponse, file: { name: string; mime: string; bytes: Uint8Array }, download: boolean): void {
  res.writeHead(200, {
    "content-type": file.mime,
    "content-length": file.bytes.length,
    "content-disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  });
  res.end(file.bytes);
}

export function sendStatic(res: ServerResponse, root: string, url: string): void {
  const path = decodeURIComponent(new URL(url, "http://local").pathname);
  let file = normalize(join(root, path));
  if (!file.startsWith(root + sep) || !existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) throw new AppError(404, "There is nothing at this address.");
    file = join(root, "index.html");
  }
  if (!existsSync(file)) throw new AppError(503, "The interface has not been built. Run `npm run build`, then reload.");
  if (path.startsWith("/assets/")) res.setHeader("cache-control", "public, max-age=31536000, immutable");
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-length": statSync(file).size });
  createReadStream(file).pipe(res);
}
