import { splitTitle } from "../../shared/resumeJobs.ts";
import { createContext, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { boldRuns, parseResume } from "../../shared/resume.ts";
import type { Availability, RoundOrigin } from "../../shared/types.ts";
import type { SaveState } from "./api.ts";

type Tone = "plain" | "primary" | "quiet" | "danger";
export function Button({ tone = "plain", small, className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone; small?: boolean }) {
  return <button type="button" className={`btn btn-${tone}${small ? " btn-small" : ""} ${className}`} {...rest} />;
}

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {hint && <p className="hint">{hint}</p>}
    </div>
  );
}

export function Select({ label, value, onChange, options, hideLabel, disabled }: {
  label: string; disabled?: boolean; value: string; onChange: (value: string) => void; options: (string | [value: string, label: string])[]; hideLabel?: boolean;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? "sr" : ""}>{label}</label>
      <select id={id} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => {
          const [key, text] = typeof option === "string" ? [option, option] : option;
          return <option key={key} value={key}>{text}</option>;
        })}
      </select>
    </div>
  );
}

export function Segmented<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (value: T) => void; options: [T, string][] }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

export function Dialog({ title, onClose, children, wide,confirmClose }: { confirmClose?:string; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => ref.current?.showModal(), []);
  const close=()=>{if(!confirmClose||window.confirm(confirmClose))ref.current?.close()};
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} aria-labelledby={id} onClose={onClose} onCancel={event=>{if(confirmClose){event.preventDefault();close()}}} onMouseDown={(event) => event.target === ref.current && close()}>
      <div className="dialog-body">
        <header className="row between">
          <h2 id={id}>{title}</h2>
          <Button tone="quiet" small onClick={close}>Close</Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

type NoticeId = symbol;
type Notify = (message: string, tone?: "ok" | "error") => NoticeId;
const Notices = createContext<Notify>(() => Symbol());
const ClearNotice = createContext<(id: NoticeId) => void>(() => {});
export const useNotify = () => useContext(Notices);

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ message: string; tone: "ok" | "error"; id: NoticeId; key: number } | null>(null);
  useEffect(() => {
    if (!notice || notice.tone === "error") return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const notify: Notify = (message, tone = "ok") => {
    const id = Symbol();
    setNotice({ message, tone, id, key: Date.now() });
    return id;
  };
  const clearNotice = (id: NoticeId) => setNotice((current) => current?.id === id ? null : current);
  return (
    <Notices.Provider value={notify}>
      <ClearNotice.Provider value={clearNotice}>
        {children}
        <div className="notice-area" role="status" aria-live="polite">
          {notice && (
            <div className={`notice notice-${notice.tone}`} key={notice.key}>
              <span>{notice.message}</span>
              <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>×</button>
            </div>
          )}
        </div>
      </ClearNotice.Provider>
    </Notices.Provider>
  );
}

/** Runs an action once at a time and shows its error where the person is looking. */
export function useAction({ clearErrorOnSuccess = false }: { clearErrorOnSuccess?: boolean } = {}) {
  const notify = useNotify();
  const clearNotice = useContext(ClearNotice);
  const errorNotice = useRef<NoticeId | null>(null);
  const [busy, setBusy] = useState("");
  const act = async (name: string, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(name);
    try {
      await work();
      if (clearErrorOnSuccess && errorNotice.current) {
        clearNotice(errorNotice.current);
        errorNotice.current = null;
      }
    } catch (error) {
      errorNotice.current = notify((error as Error).message, "error");
    } finally {
      setBusy("");
    }
  };
  return { busy, act };
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function Failed({ message }: { message: string }) {
  return <p className="failed" role="alert">{message}</p>;
}

export function Saved({ state }: { state: SaveState }) {
  const text = { idle: "", waiting: "Saving…", saving: "Saving…", saved: "Saved on this computer", failed: "Not saved. Keep this page open and check that Roundbook is running." }[state];
  return <span className={`saved saved-${state}`} role="status">{text}</span>;
}

export const day = (iso: string): string =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export const today = (): string => new Date().toLocaleDateString("sv-SE");

export function ago(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)} h ago`;
  return day(iso);
}

export const AVAILABILITY: Record<Availability, string> = { open: "Open", closed: "Closed", unverified: "Unverified" };

export function AvailabilityTag({ value }: { value: Availability }) {
  const hint = { open: "The source listed it when last checked", closed: "The source no longer lists it", unverified: "The source could not confirm it" }[value];
  return <span className={`tag tag-${value}`} title={hint}>{AVAILABILITY[value]}</span>;
}

export const ORIGIN: Record<RoundOrigin, string> = {
  employer: "From the posting",
  suggested: "Suggested · not employer-confirmed",
  own: "Confirmed by you",
};

export function Bold({ text }: { text: string }) {
  return boldRuns(text).map((run, index) => (run.bold ? <strong key={index}>{run.text}</strong> : <span key={index}>{run.text}</span>));
}

/** Shows a résumé the way its PDF is laid out. */
export function ResumeSheet({ body }: { body: string }) {
  const blocks = parseResume(body);
  let employer="";
  return (
    <article className="sheet" aria-label="Résumé preview">
      {blocks.length === 0 && <p className="sheet-empty">The preview appears as you write.</p>}
      {blocks.map((block, index) => {
        if (block.kind === "name") return <h1 key={index}>{block.text}</h1>;
        if (block.kind === "section") employer="";
        if (block.kind === "entry" && block.aside.startsWith("Team: ")) {
          const [role,company]=splitTitle(block.text);
          const show=employer!==company;
          employer=company;
          const [team,...aside]=block.aside.split(" | ");
          return <div className="sheet-assignment" key={index}>{show&&<h3>{company}</h3>}<h3><span>{role} · {team!.slice(6)}</span><span>{aside.join(" · ")}</span></h3></div>
        }
        if(block.kind==="entry") employer="";
        if (block.kind === "section") return <h2 key={index}>{block.text}</h2>;
        if (block.kind === "entry") return <h3 key={index}><span>{block.text}</span><span>{block.aside}</span></h3>;
        if (block.kind === "bullet") return <p className="sheet-bullet" key={index}><Bold text={block.text} /></p>;
        return <p className={`sheet-${block.kind}`} key={index}><Bold text={block.text} /></p>;
      })}
    </article>
  );
}

/** Asks once more in place before something is removed. */
export function ConfirmButton({ ask, onConfirm, children, disabled }: { ask: string; onConfirm: () => void; children: ReactNode; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button tone="quiet" small disabled={disabled} data-keep-open onClick={() => setAsking(true)}>{children}</Button>;
  return (
    <span className="confirm" role="group" aria-label={ask}>
      <span>{ask}</span>
      <Button tone="danger" small autoFocus onClick={() => { setAsking(false); onConfirm(); }}>{children}</Button>
      <Button tone="quiet" small onClick={() => setAsking(false)}>Keep</Button>
    </span>
  );
}

/** One menu for the tools of a round. It closes after a tool is used, so the page reads as before. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details className="menu" ref={ref} onKeyDown={(event) => { if (event.key === "Escape") { ref.current!.open = false; ref.current!.querySelector("summary")?.focus(); } }}>
      <summary className="btn btn-quiet btn-small">{label}</summary>
      <div className="menu-items" onClick={(event) => { if ((event.target as HTMLElement).closest("button:not([data-keep-open])")) ref.current!.open = false; }}>{children}</div>
    </details>
  );
}
