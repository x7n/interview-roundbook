const { randomUUID } = require("node:crypto");

function createUtilityAuthBridge(port) {
  const pending = new Map();
  function finish(id, ok) {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    entry.signal?.removeEventListener("abort", entry.abort);
    if (ok) entry.resolve(); else entry.reject(new Error("Browser opener failed."));
  }
  return {
    open(url, signal) {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) { reject(new Error("Browser opening was cancelled.")); return; }
        const id = randomUUID();
        const abort = () => finish(id, false);
        const timer = setTimeout(() => finish(id, false), 10_000);
        pending.set(id, { resolve, reject, timer, signal, abort });
        signal?.addEventListener("abort", abort, { once: true });
        try { port.postMessage({ type: "open-codex-auth", id, url }); }
        catch { finish(id, false); }
      });
    },
    receive(message) {
      if (message?.type === "open-codex-auth-result" && typeof message.id === "string") finish(message.id, message.ok === true);
    },
    stop() { for (const id of pending.keys()) finish(id, false); },
  };
}

async function handleAuthOpen(message, openExternal, reply) {
  if (message?.type !== "open-codex-auth" || typeof message.id !== "string") return;
  let ok = false;
  try {
    const url = new URL(message.url);
    if (url.origin !== "https://auth.openai.com" || url.pathname !== "/oauth/authorize" || url.username || url.password || url.hash) throw new Error();
    await openExternal(message.url);
    ok = true;
  } catch { /* The utility receives only the outcome, not browser or protocol output. */ }
  reply({ type: "open-codex-auth-result", id: message.id, ok });
}

module.exports = { createUtilityAuthBridge, handleAuthOpen };
