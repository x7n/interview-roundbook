import { ReviewWorkspace } from "./ReviewWorkspace.tsx";
import type { Feedback, ReviewSession } from "../../shared/resumeFindings.ts";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AgentStatus } from "../../shared/types.ts";
import { BLANK_RESUME } from "../../shared/resume.ts";
import { api, useApi } from "./api.ts";
import { Button, Dialog } from "./ui.tsx";
import { ConnectAgent } from "./WorkspacePage.tsx";

type Target = {
  version: string;
  target?: string | undefined;
  position?: string | null | undefined;
};
type Request = Target & { role: string; scope: string; text: string };
type Response = Feedback;
const Review = createContext<{
  body: string;
  begin: (session: ReviewSession) => void;
  settings: Target & { role: string };
  busy: boolean;
  lock: (value: boolean) => boolean;
} | null>(null);
export function ResumeEvaluation({
  children,
  body,
  change,
  save,
  blocked,
  ...target
}: Target & {
  children: ReactNode;
  body: string;
  change?: (body: string) => void;
  save?: () => void;
  blocked?: boolean;
}) {
  const generation = useRef(0);
  const [session, setSession] = useState<ReviewSession | null>(null);
  const [open, setOpen] = useState(false);
  const targets = useApi<{ id: string; label: string }[]>(
    "/api/resume-targets",
  );
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const lock = (value: boolean) => {
    if (value && pending.current) return false;
    pending.current = value;
    setBusy(value);
    return true;
  };
  return (
    <Review.Provider
      value={{
        settings: { ...target, role },
        busy,
        lock,
        body,
        begin: (next) => {
          generation.current++;
          setSession(next);
          setOpen(true);
        },
      }}
    >
      <div className="panel stack review-controls">
        <strong>Résumé evaluation</strong>
        <p className="hint">
          The selected agent receives the chosen scope and target guidance. The
          basic information block is omitted. Remove identifying details in free
          text before sending. Only edits you apply change your draft.
        </p>
        <label>
          Review target
          <select
            value={role}
            disabled={busy}
            onChange={(e) => setRole(e.target.value)}
          >
            <option value="">
              {target.position
                ? "Linked position"
                : target.target || "General writing review"}
            </option>
            {targets.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {targets.error && <p role="alert">{targets.error}</p>}
        <Evaluate text={body} whole />
        {session && (
          <Button onClick={() => setOpen(true)}>Resume review</Button>
        )}
      </div>
      {session && (
        <ReviewWorkspace
          key={generation.current}
          session={session}
          draft={body}
          open={open}
          close={() => setOpen(false)}
          change={change}
          save={save}
          blocked={!!blocked || busy}
          target={JSON.stringify([role, target.target, target.position])}
          report={<Report text={session.result} />}
        />
      )}
      {children}
    </Review.Provider>
  );
}
export function Evaluate({
  text,
  whole = false,
  entry,
}: {
  text: string;
  whole?: boolean;
  entry?: number;
}) {
  const review = useContext(Review);
  const [setup, setSetup] = useState(false);
  const [running, setRunning] = useState(false);
  const [failure, setFailure] = useState("");
  const [feedback, setFeedback] = useState<(Response & { snapshot: string })[]>(
    [],
  );
  const [show, setShow] = useState(false);
  if (!review) return null;
  const { settings, busy, lock, body, begin } = review;
  const request: Request = {
    ...settings,
    text,
    scope: whole ? "whole résumé" : "one experience",
  };
  const snapshot = JSON.stringify(request);
  const label = whole ? "Evaluate resume" : "Evaluate this experience";
  async function run() {
    if (!lock(true)) return;
    setFailure("");
    setRunning(true);
    try {
      if (
        !text.trim() ||
        text === BLANK_RESUME ||
        (!whole &&
          !text
            .split("\n")
            .slice(1)
            .some((line) => line.replace(/^[-•*]\s*/, "").trim()))
      )
        throw Error(
          whole
            ? "Add résumé content before evaluating."
            : "Add achievements before evaluating this experience.",
        );
      const status = await api<AgentStatus>("GET", "/api/agent");
      if (!status.added || status.signIn !== "logged-in") {
        setSetup(true);
        return;
      }
      const result = await api<Response>("POST", "/api/resume-review", {
        ...request,
        provider: "codex",
      });
      if (result.findings?.length || result.matches?.length) {
        begin({
          ...result,
          version: settings.version,
          target: JSON.stringify([
            settings.role,
            settings.target,
            settings.position,
          ]),
          body,
          text,
          scope: request.scope,
          entry,
        });
        return;
      }
      setFeedback((old) => [{ ...result, snapshot }, ...old]);
      setShow(true);
    } catch (error) {
      const message = (error as Error).message;
      if (/^Connect /.test(message)) setSetup(true);
      else setFailure(message);
    } finally {
      setRunning(false);
      lock(false);
    }
  }
  return (
    <div className="resume-evaluate">
      <div className="row">
        <Button disabled={busy} onClick={() => void run()}>
          {running ? "Evaluating…" : failure ? "Retry evaluation" : label}
        </Button>
        {!!feedback.length && (
          <Button small onClick={() => setShow(!show)}>
            {show ? "Hide feedback" : "Show feedback"}
          </Button>
        )}
      </div>
      {running && (
        <p role="status">
          Reviewing {whole ? "the résumé" : "this experience"} with your
          selected agent…
        </p>
      )}
      {failure && <p role="alert">{failure}</p>}
      {setup && (
        <Dialog
          title="Connect an agent to evaluate"
          onClose={() => setSetup(false)}
        >
          <ConnectAgent/>
          <Button onClick={()=>{setSetup(false);void run()}}>Retry evaluation</Button>
          <Button onClick={() => setSetup(false)}>Dismiss</Button>
        </Dialog>
      )}
      {show &&
        feedback.map((item, i) => (
          <details
            key={feedback.length - i}
            open={i === 0 && item.snapshot === snapshot}
          >
            <summary>
              {i || item.snapshot !== snapshot ? "Previous review" : "Feedback"}{" "}
              · Codex ·{" "}
              {item.runbook.replace(/^#+\s*/, "")}
            </summary>
            {item.snapshot !== snapshot && (
              <p className="warning">
                This review used an earlier draft or target. Evaluate again for
                current feedback.
              </p>
            )}
            {item.snapshot === snapshot && <Report text={item.result} />}
          </details>
        ))}
    </div>
  );
}

// Render tables as text cells. Agent output never becomes HTML or links.
function Report({ text }: { text: string }) {
  const rows = text.split(/\r?\n/);
  const cells = (row: string) =>
    row
      .trim()
      .replace(/^\||\|$/g, "")
      .split(/(?<!\\)\|/)
      .map((s) => s.trim().replace(/\\\|/g, "|"));
  const blocks: ReactNode[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (
      row.includes("|") &&
      rows[i + 1]?.includes("|") &&
      cells(rows[i + 1]!).every((s) => /^:?-+:?$/.test(s))
    ) {
      const headers = cells(row);
      const data: string[][] = [];
      i++;
      while (rows[i + 1]?.includes("|")) data.push(cells(rows[++i]!));
      blocks.push(
        <div key={i} className="review-table">
          <table>
            <thead>
              <tr>
                {headers.map((h, k) => (
                  <th key={k}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((r, j) => (
                <tr key={j}>
                  {r.map((v, k) => (
                    <td key={k}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
    } else if (row.trim())
      blocks.push(
        /^#+ /.test(row) ? (
          <h4 key={i}>{row.replace(/^#+ /, "")}</h4>
        ) : (
          <p key={i}>{row}</p>
        ),
      );
  }
  return <div className="stack">{blocks}</div>;
}
