import { useState, useMemo, useRef, useEffect, type ReactNode } from "react";
import {
  contextFor,
  locate,
  suggestion,
  reviewedDraft,
  type Decision,
  type ReviewSession,
} from "../../shared/resumeFindings.ts";
import { Button, Dialog, ResumeSheet } from "./ui.tsx";
import "./reviewWorkspace.css";

type Props = {
  session: ReviewSession;
  open: boolean;
  close: () => void;
  draft: string;
  target: string;
  change: ((body: string) => void) | undefined;
  save: (() => void) | undefined;
  blocked: boolean;
  report: ReactNode;
};
export function ReviewWorkspace({
  session,
  open,
  close,
  draft,
  target,
  change,
  save,
  blocked,
  report,
}: Props) {
  const [guided, setGuided] = useState(
    () => matchMedia("(max-width:820px)").matches,
  );
  const [citation, setCitation] = useState<{
    id: string;
    quote: string;
  } | null>(null);
  const [compare, setCompare] = useState(false);
  const [active, select] = useState(0);
  const setActive = (n: number) => {
    setCitation(null);
    select(n);
  };
  const [history, setHistory] = useState<Decision[]>([]);
  const rows = useMemo(() => contextFor(session), [session]);
  const { findings, matches } = session;
  const [edits, setEdits] = useState(() =>
    findings.map((f) => suggestion(locate(rows, f)?.text ?? "", f.suggestion)),
  );
  const anchor = useRef<HTMLButtonElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const jump = () => {
    anchor.current?.scrollIntoView({ block: "center" });
    anchor.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      top.current?.closest("dialog")?.scrollTo(0, 0);
      const editor = top.current?.querySelector(".rw-focus");
      if (
        !guided &&
        !compare &&
        editor &&
        editor.getBoundingClientRect().top > window.innerHeight * 0.65
      )
        editor.scrollIntoView({ block: "center" });
      if (!compare && anchor.current)
        anchor.current.closest<HTMLElement>(".rw-paper")!.scrollTop = Math.max(
          0,
          anchor.current.offsetTop - 120,
        );
    });
    return () => cancelAnimationFrame(frame);
  }, [active, open, compare, guided, citation]);
  if (!open) return null;
  const current = findings[active];
  const row = current && locate(rows, current);
  const highlight = citation ?? current;
  const contextRow = highlight && locate(rows, highlight);
  const decision = history.find((d) => d.index === active);
  const changes = history.filter((d) => d.after !== undefined);
  const expected = reviewedDraft(session, rows, history);
  const stale = draft !== expected || target !== session.target;
  const after = edits[active]?.trim() ?? "";
  const canApply = !!(
    change &&
    !decision &&
    !stale &&
    row &&
    after &&
    after !== row.text &&
    reviewedDraft(session, rows, [...history, { index: active, after }])
  );
  function update(next: Decision[]) {
    const result = reviewedDraft(session, rows, next);
    if (stale || result === undefined || (!change && draft !== result)) return;
    if (draft !== result) change?.(result);
    setHistory(next);
  }
  function decide(apply: boolean) {
    if (stale || decision || (apply && !canApply)) return;
    const next = [
      ...history,
      apply ? { index: active, after } : { index: active },
    ];
    update(next);
    const pending = findings.findIndex(
      (_, i) => !next.some((d) => d.index === i),
    );
    if (pending >= 0) setActive(pending);
  }
  function undo(index: number) {
    update(history.filter((d) => d.index !== index));
    setActive(index);
    setCompare(false);
  }
  const evidence = (
    <details className="rw-card rw-evidence" open={!findings.length}>
      <summary>Evidence and verification</summary>
      {report}
      {session.posting && (
        <>
          <h3>
            {session.entry === undefined
              ? "Posting coverage"
              : "Coverage by this entry only"}
          </h3>
          {matches.length === 0 ? (
            <p>No verified posting matches to score.</p>
          ) : (
            <>
              {(["must", "preferred"] as const).map((priority) => {
                const selected = matches.filter((m) => m.priority === priority);
                return (
                  <p key={priority}>
                    <strong>
                      {priority === "must" ? "Must-haves" : "Preferences"}
                    </strong>{" "}
                    · {selected.reduce((sum, m) => sum + (m.points ?? 0), 0)} /{" "}
                    {selected.length * (priority === "must" ? 4 : 2)}
                  </p>
                );
              })}
              <div className="review-table">
                <table>
                  <thead>
                    <tr>
                      {[
                        "Posting",
                        "Priority",
                        "Evidence",
                        "Status",
                        "Points",
                        "Reason",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((m, i) => (
                      <tr key={i}>
                        <td>{m.posting}</td>
                        <td>{m.priority}</td>
                        <td>
                          {m.id}{" "}
                          {locate(rows, m) ? (
                            <Button
                              small
                              tone="quiet"
                              onClick={() => {
                                setCitation(m);
                                requestAnimationFrame(jump);
                              }}
                            >
                              {m.quote} ↗
                            </Button>
                          ) : (
                            m.quote
                          )}
                        </td>
                        <td>{m.status}</td>
                        <td>{m.points ?? "Unscored"}</td>
                        <td>{m.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </details>
  );
  const paper = (
    <section className="rw-card rw-paper" aria-label="Reviewed passages">
      <div className="row between">
        <strong>Original · {session.version}</strong>
        {current && (
          <Button
            small
            tone="quiet"
            onClick={() =>
              top.current
                ?.querySelector(".rw-focus")
                ?.scrollIntoView({ block: "center" })
            }
          >
            Go to finding
          </Button>
        )}
      </div>
      {rows.map((r, i) => {
        if (
          guided &&
          contextRow &&
          r.id.split(".")[0] !== contextRow.id.split(".")[0]
        )
          return null;
        const activeRow = r === contextRow;
        const at = activeRow ? r.text.indexOf(highlight!.quote) : -1;
        const linked = findings.findIndex((f) => locate(rows, f) === r);
        return (
          <div key={r.id}>
            {(!i || rows[i - 1]?.heading !== r.heading) && <h3>{r.heading}</h3>}
            <button
              type="button"
              className="rw-passage"
              ref={activeRow ? anchor : undefined}
              disabled={linked < 0 && !activeRow}
              aria-current={activeRow}
              onClick={() => {
                if (linked >= 0) setActive(linked);
              }}
            >
              <small>{r.id}</small>
              {at < 0 ? (
                r.text
              ) : (
                <span>
                  {r.text.slice(0, at)}
                  <mark>{highlight!.quote}</mark>
                  {r.text.slice(at + highlight!.quote.length)}
                </span>
              )}
            </button>
          </div>
        );
      })}
    </section>
  );
  const editor = current && (
    <div className="rw-focus stack">
      <div className="row between">
        <small>
          {current.id} · {row?.heading}
        </small>
        <strong>{current.rule}</strong>
      </div>
      <h3>{current.title}</h3>
      {row ? (
        <Button
          small
          tone="quiet"
          onClick={() => {
            setCitation(null);
            requestAnimationFrame(jump);
          }}
        >
          “{current.quote}” ↗
        </Button>
      ) : (
        <p role="alert">
          Quote unavailable or ambiguous. No replacement is available.
        </p>
      )}
      <p>{current.reason}</p>
      {current.question && (
        <p>
          <b>Check the facts</b> · {current.question}
        </p>
      )}
      {decision ? (
        <>
          <strong>
            {decision.after ? "Applied to draft" : "Skipped"}
            {decision.after && " · " + decision.after}
          </strong>
          <Button disabled={stale} onClick={() => undo(active)}>
            Undo {decision.after ? "apply" : "skip"}
          </Button>
        </>
      ) : (
        <>
          {row && (
            <>
              <div className="rw-before">
                <small>Before · {session.version}</small>
                {row.text}
              </div>
              <label>
                After · Verify your wording
                <textarea
                  rows={4}
                  value={edits[active]}
                  disabled={stale || !change}
                  onChange={(e) =>
                    setEdits(
                      edits.map((v, i) => (i === active ? e.target.value : v)),
                    )
                  }
                />
              </label>
              <small>
                Use one line. Add only facts you can verify. Skip if unsure.
              </small>
              {changes.some((d) => findings[d.index]?.id === current.id) && (
                <p>
                  This passage already changed. Undo that edit or evaluate
                  again.
                </p>
              )}
            </>
          )}
          <div className="row">
            <Button
              tone="primary"
              disabled={!canApply}
              onClick={() => decide(true)}
            >
              Apply to draft
            </Button>
            <Button disabled={stale} onClick={() => decide(false)}>
              Skip
            </Button>
          </div>
        </>
      )}
    </div>
  );
  return (
    <Dialog
      wide
      title={compare ? "Review draft" : "Review findings"}
      onClose={close}
    >
      <div ref={top} className="rw stack">
        <div className="row between">
          <small>
            Codex ·{" "}
            {session.runbook.replace(/^#+\s*/, "")} · {session.version} ·{" "}
            {session.scope} ·{" "}
            {session.posting ? "Posting supplied" : "Writing only"}
          </small>
          {!compare && (
            <div className="row">
              {["Annotated", "Guided"].map((label, i) => (
                <Button
                  key={label}
                  aria-pressed={guided === !!i}
                  onClick={() => setGuided(!!i)}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
        </div>
        {stale && (
          <p role="alert">
            Draft or target changed. Close and evaluate again before applying
            edits.
          </p>
        )}
        {!change && (
          <p>
            This version is read-only. Choose “Start from this one” before
            editing.
          </p>
        )}
        <div className="row between">
          <strong aria-live="polite">
            {history.length === findings.length && findings.length > 0
              ? "Review complete · "
              : ""}
            {history.length} of {findings.length} reviewed · {changes.length}{" "}
            applied · {history.length - changes.length} skipped
          </strong>
          <div className="row">
            {history.length > 0 && (
              <Button
                disabled={stale}
                onClick={() => undo(history.at(-1)!.index)}
              >
                Undo last
              </Button>
            )}
            <Button onClick={() => setCompare(!compare)}>
              {compare ? "Back to findings" : "Review draft"}
            </Button>
          </div>
        </div>
        {!!findings.length && (
          <progress
            aria-label="Review progress"
            value={history.length}
            max={findings.length}
          />
        )}
        {compare ? (
          <div className="stack rw-compare">
            {changes.map(({ index, after }) => (
              <section key={index} className="rw-card stack">
                <strong>
                  {findings[index]!.id} · {findings[index]!.title}
                </strong>
                <del>{locate(rows, findings[index]!)?.text}</del>
                <ins>{after}</ins>
                <Button disabled={stale} onClick={() => undo(index)}>
                  Undo change
                </Button>
              </section>
            ))}
            <details>
              <summary>Preview full draft</summary>
              <ResumeSheet body={draft} />
            </details>
            <p>
              Verify ownership, units and scope. Saving includes your other
              draft edits and keeps the original version.
            </p>
            <Button
              tone="primary"
              disabled={!changes.length || stale || !save || blocked}
              onClick={() => {
                close();
                save?.();
              }}
            >
              Save as new version
            </Button>
          </div>
        ) : (
          <>
            {!current && citation && paper}
            {current && (
              <div className={guided ? "rw-guide stack" : "rw-grid"}>
                {guided && (
                  <div className="row between">
                    <Button
                      disabled={!active}
                      onClick={() => setActive(active - 1)}
                    >
                      Previous
                    </Button>
                    <strong>
                      Finding {active + 1} of {findings.length}
                    </strong>
                    <Button
                      disabled={active === findings.length - 1}
                      onClick={() => setActive(active + 1)}
                    >
                      Next
                    </Button>
                  </div>
                )}
                {paper}
                <aside className="rw-card">
                  {guided
                    ? editor
                    : findings.map((f, i) =>
                        i === active ? (
                          <div key={i}>{editor}</div>
                        ) : (
                          <Button
                            key={i}
                            className="rw-other"
                            onClick={() => setActive(i)}
                          >
                            {i + 1} · {f.title} · {f.id}{" "}
                            {history.some((d) => d.index === i) ? "✓" : ""}
                          </Button>
                        ),
                      )}
                </aside>
              </div>
            )}
            {evidence}
          </>
        )}
      </div>
    </Dialog>
  );
}
