import { useCallback, useEffect, useRef, useState } from "react";
import { GOAL_CLIENT, GOAL_CLIENT_HEADER } from "../../shared/goal.ts";

/** Autosaves still on their way. A screen that opens meanwhile waits for them, so it never loads text older than what was typed. */
const saving = new Set<Promise<unknown>>();
const closeFlushers = new Set<() => Promise<boolean>>();

declare global {
  interface Window { __roundbookPrepareToClose?: () => Promise<boolean> }
}

window.__roundbookPrepareToClose = async () => {
  const results = await Promise.all([...closeFlushers].map((flush) => flush()));
  await Promise.allSettled(saving);
  return results.every(Boolean);
};

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  if (method === "GET") await Promise.allSettled(saving);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: { [GOAL_CLIENT_HEADER]: GOAL_CLIENT, ...(body !== undefined && !(body instanceof Blob) && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new Error(window.roundbookPersonal ? "Roundbook is not responding. Quit and reopen the app, then retry." : "Roundbook is not running. Start it again with npm start, then retry.");
  }
  const answer = await response.json();
  if (!response.ok) throw Object.assign(new Error(answer.error), { status: response.status, confirm: answer.confirm as string | undefined });
  return answer as T;
}

export async function sendPdf<T>(path: string, file: File): Promise<T> {
  const response = await fetch(path, { method: "POST", headers: { "x-file-name": encodeURIComponent(file.name) }, body: file });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer as T;
}

export interface Loaded<T> {
  data: T | null;
  error: string;
  /** True once the server has answered, also when the answer is empty. */
  ready: boolean;
  reload: () => Promise<void>;
  reconcile: (fallback: (data: T | null, newer: boolean) => T) => Promise<{ data: T | null; failed: boolean; applied: boolean }>;
  set: (data: T) => void;
}

/** Loads a path now and again whenever it changes; a null path loads nothing. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<{ path: string | null; data: T | null; error: string; ready: boolean }>({ path, data: null, error: "", ready: false });
  const current = useRef(path);
  const latest = useRef<T | null>(null);
  const goodTicket = useRef(0);
  if (current.current !== path) { latest.current = null; goodTicket.current = 0; }
  current.current = path;
  /** Each read and each answer set by a change takes the next number; only the newest may show, so an older read arriving late cannot undo it. */
  const issued = useRef(0);
  const pending = useRef<{ ticket: number; promise: Promise<void> } | null>(null);
  const latestFailed = useRef(false);
  const reload = useCallback(async () => {
    if (path === null) return;
    const ticket = ++issued.current;
    const promise = (async () => {
      try {
        const data = await api<T>("GET", path);
        if (current.current === path && ticket === issued.current) { latest.current = data; goodTicket.current = ticket; latestFailed.current = false; setState({ path, data, error: "", ready: true }); }
      } catch (error) {
        if (current.current === path && ticket === issued.current) { latestFailed.current = true; setState({ path, data: null, error: (error as Error).message, ready: false }); }
      }
    })();
    pending.current = { ticket, promise };
    await promise;
  }, [path]);
  useEffect(() => void reload(), [reload]);
  const reconcile = useCallback(async (fallback: (data: T | null, newer: boolean) => T) => {
    if (path === null) return { data: null, failed: false, applied: false };
    const ticket = ++issued.current;
    // A superseded save follows the newest read rather than applying its own stale response.
    const follow = async () => {
      while (current.current === path) {
        const newest = pending.current;
        if (!newest || newest.ticket !== issued.current) break;
        await newest.promise;
        if (newest.ticket === issued.current) break;
      }
      if (current.current !== path) return { data: null, failed: false, applied: false };
      if (latestFailed.current) {
        const data = fallback(latest.current, goodTicket.current > ticket);
        latest.current = data;
        setState({ path, data, error: "", ready: true });
        return { data, failed: true, applied: true };
      }
      return { data: latest.current, failed: false, applied: latest.current !== null };
    };
    const operation = (async () => {
      let data: T;
      let failed = false;
      try { data = await api<T>("GET", path); }
      catch { failed = true; if (current.current !== path || ticket !== issued.current) return follow(); data = fallback(latest.current, goodTicket.current > ticket); }
      if (current.current !== path || ticket !== issued.current) return follow();
      latest.current = data;
      if (!failed) goodTicket.current = ticket;
      latestFailed.current = failed;
      setState({ path, data, error: "", ready: true });
      return { data, failed, applied: true };
    })();
    pending.current = { ticket, promise: operation.then(() => {}) };
    return operation;
  }, [path]);
  const set = useCallback((data: T) => { goodTicket.current = ++issued.current; latest.current = data; latestFailed.current = false; setState({ path, data, error: "", ready: true }); }, [path]);
  const fresh = state.path === path;
  return { data: fresh ? state.data : null, error: fresh ? state.error : "", ready: fresh && state.ready, reload, reconcile, set };
}

export function useRoute(): [string[], (path: string) => void] {
  const read = () => window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const changed = () => setRoute(read());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return [route, (path) => (window.location.hash = path)];
}

/** Resolves when every save already started has finished, whether or not it succeeded. */
export const settleSaves = () => Promise.allSettled(saving);

export type SaveState = "idle" | "waiting" | "saving" | "saved" | "failed";

/**
 * Saves text a moment after typing stops, and at once when its screen closes.
 * Saves run one after another so an older one can never land last.
 */
export function useAutosave<T>(save: (value: T) => Promise<unknown>, delay = 600) {
  const [state, setState] = useState<SaveState>("idle");
  const pending = useRef<{ value: T; save: (value: T) => Promise<unknown> } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const next = pending.current;
    if (!next) return chain.current;
    pending.current = null;
    setState("saving");
    const saved = chain.current.then(() => next.save(next.value)).then(
      () => setState(pending.current ? "waiting" : "saved"),
      () => {
        pending.current ??= next;
        setState("failed");
      },
    );
    chain.current = saved;
    saving.add(saved);
    void saved.then(() => saving.delete(saved));
    return saved;
  }, []);
  const change = (value: T) => {
    pending.current = { value, save };
    setState("waiting");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  };
  useEffect(() => {
    const prepare = async () => { await flush(); return pending.current === null; };
    closeFlushers.add(prepare);
    const leaving = (event: BeforeUnloadEvent) => {
      if (!pending.current) return;
      void flush();
      event.preventDefault();
    };
    window.addEventListener("beforeunload", leaving);
    return () => {
      closeFlushers.delete(prepare);
      window.removeEventListener("beforeunload", leaving);
      void flush();
    };
  }, [flush]);
  return { state, change, flush };
}
