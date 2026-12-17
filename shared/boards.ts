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
  if (url.hostname === "jobs.ashbyhq.com" && first) {
    try { return { kind: "ashby", token: decodeURIComponent(first), jobId: second ?? null }; } catch { return null; }
  }
  return null;
}

