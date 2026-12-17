const https = require("node:https");

const ENDPOINT = "https://api.github.com/repos/x7n/interview-roundbook/releases/latest";
const RELEASE_ROOT = "https://github.com/x7n/interview-roundbook/releases/tag/";
const ASSET_PREFIX = "Interview-Roundbook-Personal-";
const ASSET_SUFFIX = "-darwin-arm64.dmg";
const DAY = 24 * 60 * 60 * 1000;

function stableVersion(value, tag = false) {
  if (typeof value !== "string") return null;
  const match = (tag ? /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/ : /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/).exec(value);
  return match ? match.slice(1).map(BigInt) : null;
}

function discover(release, current) {
  const installed = stableVersion(current);
  const latest = stableVersion(release?.tag_name, true);
  if (!installed || !latest || release.draft !== false || release.prerelease !== false) return { status: "error" };
  const version = release.tag_name.slice(1);
  const url = RELEASE_ROOT + release.tag_name;
  if (release.html_url !== url || !Array.isArray(release.assets)) return { status: "error" };
  const assetName = `${ASSET_PREFIX}${version}${ASSET_SUFFIX}`;
  if (!release.assets.some((asset) => asset?.name === assetName && asset.state === "uploaded" && Number.isSafeInteger(asset.size) && asset.size > 0)) return { status: "incompatible", version };
  const newer = latest.some((part, index) => part > installed[index] && latest.slice(0, index).every((prior, i) => prior === installed[i]));
  if (!newer) return { status: "current", version };
  return { status: "available", version, url };
}

function fetchLatest() {
  return new Promise((resolve) => {
    const request = https.get(ENDPOINT, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Interview-Roundbook" }, timeout: 10000, signal: AbortSignal.timeout(10000) }, (response) => {
      const status = response.statusCode;
      if (status === 404) { response.resume(); resolve({ status: "none" }); return; }
      if (status === 403 || status === 429) {
        const now = Date.now();
        const reset = Number(response.headers["x-ratelimit-reset"]) * 1000;
        const retry = Number(response.headers["retry-after"]) * 1000;
        const candidates = [reset, retry > 0 ? now + retry : 0].filter((value) => Number.isSafeInteger(value) && value > now);
        const until = Math.min(now + DAY, Math.max(...(candidates.length ? candidates : [now + 60 * 60 * 1000])));
        response.resume(); resolve({ status: "limited", until }); return;
      }
      if (status !== 200) { response.resume(); resolve({ status: "error" }); return; }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => { body += chunk; if (body.length > 1024 * 1024) response.destroy(new Error("Release metadata exceeds the size limit.")); });
      response.on("end", () => { try { resolve({ status: "received", release: JSON.parse(body) }); } catch { resolve({ status: "error" }); } });
      response.on("error", () => resolve({ status: "error" }));
      response.on("aborted", () => resolve({ status: "error" }));
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve({ status: "error" }));
  });
}

module.exports = { DAY, discover, fetchLatest };
