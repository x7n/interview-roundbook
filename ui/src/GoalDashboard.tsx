import { useEffect, useState, type CSSProperties } from "react";
import { place, tally } from "../../shared/applications.ts";
import { daysBetween, dueDate, GOAL_LABELS as LABEL, timeline } from "../../shared/goal.ts";
import { GOAL_STEPS, type ApplicationJob, type Applications, type BoardRow, type CompanyDetail, type GoalDetail, type GoalStep, type PositionDetail, type RoundQuestion } from "../../shared/types.ts";
import { api } from "./api.ts";
import { where } from "./Applications.tsx";
import { nameKey } from "./CompanyPicker.tsx";
import { Button, day, Failed, today, useAction } from "./ui.tsx";

const matches = (t: { company: string; role: string }, j: { company: string; role: string }) => nameKey(t.company) === nameKey(j.company) && nameKey(t.role) === nameKey(j.role);
const jobLink = (target: { company: string; role: string }, job?: ApplicationJob | BoardRow) => job ? `#/${"kind" in job && job.kind === "posting" ? "openings" : "position"}/${job.id}` : `#/openings/target?company=${encodeURIComponent(target.company)}&role=${encodeURIComponent(target.role)}`;

type Source = { key: string; apps: Applications; companies: CompanyDetail[]; positions: PositionDetail[] };
interface TargetView {
  target: GoalDetail["targets"][number];
  company: CompanyDetail;
  prepared: boolean;
  questions: Map<string, boolean>;
  applied: ApplicationJob[];
  best: ApplicationJob | BoardRow | undefined;
  current: { job: PositionDetail; round: PositionDetail["rounds"][number] } | undefined;
}

export function GoalDashboard({ goal, onEdit, onSave }: { goal: GoalDetail; onEdit: () => void; onSave: (goal: GoalDetail) => void }) {
  const [source, setSource] = useState<Source | null>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState<GoalStep | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [text, setText] = useState("");
  const [ownStep, setOwnStep] = useState<GoalStep>("apply");
  const [due, setDue] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [hiddenDone] = useState(() => new Set(goal.ownSteps.filter((s) => s.doneOn).map((s) => s.id)));
  const { busy, act } = useAction();
  const targetKey = JSON.stringify(goal.targets);
  useEffect(() => {
    let live = true;
    (async () => {
      const apps = await api<Applications>("GET", "/api/applications");
      const companies = await Promise.all([...new Set(goal.targets.map((t) => t.companyId))].map((id) => api<CompanyDetail>("GET", `/api/companies/${encodeURIComponent(id)}`)));
      const ids = [...apps.applied, ...apps.notApplied].filter((j) => goal.targets.some((t) => matches(t, j))).filter((j) => !("kind" in j) || j.kind === "position").map((j) => j.id);
      const positions = await Promise.all([...new Set(ids)].map((id) => api<PositionDetail>("GET", `/api/positions/${encodeURIComponent(id)}`)));
      if (live) setSource({ key: targetKey, apps, companies, positions });
    })().catch((e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [targetKey]);
  if (error) return <Failed message={error} />;
  if (!source || source.key !== targetKey) return null;
  const { apps, companies, positions } = source;
  const views: TargetView[] = goal.targets.map((target) => {
    const company = companies.find((c) => c.id === target.companyId)!;
    const process = company.processes.find((p) => p.roleIds.includes(target.roleId));
    const related = positions.filter((p) => matches(target, p));
    const questions = new Map<string, boolean>();
    const add = (q: RoundQuestion) => questions.set(q.id, (questions.get(q.id) ?? false) || !!q.practicedAt);
    process?.rounds.forEach((r) => r.questions.forEach(add));
    related.forEach((p) => p.rounds.forEach((r) => r.questions.forEach(add)));
    const applied = apps.applied.filter((j) => matches(target, j));
    const rank = (job: ApplicationJob) => { const at = place(job.status, job.rounds, job.atRound); return (at.state === "offer" ? 10000 : 0) + at.passed * 100 + (at.at ?? at.endedAt ?? -1) + 1; };
    const best = [...applied].sort((a, b) => rank(b) - rank(a))[0] ?? apps.notApplied.filter((j) => matches(target, j)).sort((a, b) => b.stage - a.stage)[0];
    const current = [...applied].sort((a, b) => rank(b) - rank(a)).flatMap((candidate) => {
      const job = related.find((position) => position.id === candidate.id);
      if (!job) return [];
      const at = place(job.status, job.rounds, job.atRound);
      const round = at.at === null ? undefined : job.rounds[at.at];
      return round && round.questions.some((question) => !question.practicedAt) ? [{ job, round }] : [];
    })[0];
    return { target, company, prepared: !!process?.prepared, questions, applied, best, current };
  });
  const unique = new Map<string, boolean>();
  for (const view of views) for (const [id, practiced] of view.questions) { const key = `${view.target.companyId}\u0000${id}`; unique.set(key, (unique.get(key) ?? false) || practiced); }
  const practiced = [...unique.values()].filter(Boolean).length;
  const researched = views.filter((v) => !!v.company.culture.trim() && v.prepared).length;
  const sent = views.filter((v) => v.applied.length > 0).length;
  const matchingJobs = apps.applied.filter((j) => goal.targets.some((t) => matches(t, j)));
  const counts = tally(matchingJobs);
  const pastFirst = views.filter((view) => tally(view.applied).pastFirst.length > 0).length;
  const startBy = goal.timing === "start" ? goal.startBy : null;
  const remaining = startBy === null ? 0 : daysBetween(today(), startBy);
  const values: Record<GoalStep, string> = { research: `${researched} of ${views.length}`, apply: `${sent} of ${views.length}`, practice: unique.size ? `${practiced} of ${unique.size}` : "No questions", interview: pastFirst ? `${pastFirst} past first round` : "None yet", offer: counts.offers.length ? `${counts.offers.length} ${counts.offers.length === 1 ? "offer" : "offers"}` : "None yet", start: goal.reachedOn ? "Goal reached" : "Your first day" };
  const done: Record<GoalStep, boolean> = { research: views.length > 0 && researched === views.length, apply: views.length > 0 && sent === views.length, practice: unique.size > 0 && practiced === unique.size, interview: pastFirst > 0, offer: counts.offers.length > 0, start: !!goal.reachedOn };
  /** Empty for a step with no due date that is not done. */
  const status = (key: GoalStep) => {
    if (done[key]) return "Done";
    const due = dueDate(goal, key);
    if (due === null) return "";
    const n = daysBetween(today(), due);
    return n < 0 ? `${-n} ${n === -1 ? "day" : "days"} late` : n === 0 ? "Due today" : `Due in ${n} ${n === 1 ? "day" : "days"}`;
  };
  const stepLine = (key: GoalStep) => {
    if (goal.timing === "anytime") return null;
    const due = dueDate(goal, key);
    return <small>{due === null ? status(key) || "No due date" : `${status(key)} · ${day(due)}`}</small>;
  };
  const late = (key: GoalStep) => { const due = dueDate(goal, key); return !done[key] && due !== null && daysBetween(today(), due) < 0; };
  const { steps: timelineSteps, position } = timeline(goal, today());
  const current = timelineSteps.find((s) => !done[s]);
  const goalCall = (method: string, path: string, body?: unknown) => act(path, async () => onSave((await api<{ goal: GoalDetail }>(method, path, body)).goal));
  const own = goal.ownSteps.filter((item) => !hiddenDone.has(item.id));
  const items: { key: string; label: string; detail: string; href: string; step: GoalStep; first?: boolean }[] = [];
  const detail = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  for (const v of views) {
    const { target: t, company: c } = v;
    const co = `#/companies/${encodeURIComponent(c.id)}`;
    if (v.current) items.push({ key: `current-${t.roleId}`, label: `Practice ${v.current.round.name} for ${t.company}`, detail: `${t.role} · current round`, href: `#/position/${v.current.job.id}/practice/${v.current.round.id}`, step: "practice", first: true });
    if (!c.culture.trim() && !items.some((i) => i.key === `culture-${c.id}`)) items.push({ key: `culture-${c.id}`, label: `Write ${c.name}${/s$/i.test(c.name) ? "’" : "’s"} culture`, detail: status("research"), href: co, step: "research" });
    if (!v.prepared) items.push({ key: `process-${t.roleId}`, label: `Check the interview process at ${c.name}`, detail: detail(t.role, status("research")), href: co, step: "research" });
    if (!v.applied.length) items.push({ key: `apply-${t.roleId}`, label: v.best ? `Continue ${t.role} at ${c.name}` : `Find an opening at ${c.name}`, detail: detail(t.role, status("apply")), href: jobLink(t, v.best), step: "apply" });
    if (!v.current && [...v.questions.values()].some((p) => !p)) items.push({ key: `practice-${t.roleId}`, label: `Practice questions for ${c.name}`, detail: detail(t.role, status("practice")), href: v.best && !("kind" in v.best) ? `#/position/${v.best.id}/practice` : co, step: "practice" });
    if (!v.questions.size) items.push({ key: `questions-${t.roleId}`, label: `Add questions for ${c.name}`, detail: detail(t.role, status("practice")), href: co, step: "practice" });
  }
  type Next = { step: GoalStep } & ({ kind: "link"; first?: boolean; item: typeof items[number] } | { kind: "own"; item: GoalDetail["ownSteps"][number] });
  // The current round, then the person's own dated steps by date, then everything else in step order.
  const rank = (n: Next) => n.kind === "link" && n.first ? 0 : n.kind === "own" && n.item.due ? 1 : 2;
  const byPriority = (a: Next, b: Next) => rank(a) - rank(b) || (rank(a) === 1 ? (a.kind === "own" ? a.item.due! : "").localeCompare(b.kind === "own" ? b.item.due! : "") : 0) || GOAL_STEPS.indexOf(a.step) - GOAL_STEPS.indexOf(b.step);
  const next: Next[] = [...items.map((item): Next => ({ kind: "link", step: item.step, first: item.first, item })), ...own.map((item): Next => ({ kind: "own", step: item.step, item }))].sort(byPriority);  const ownRow = (item: GoalDetail["ownSteps"][number]) => <li key={item.id} className="goal-own"><label><input type="checkbox" checked={!!item.doneOn} disabled={!!busy || !!goal.reachedOn} onChange={(e) => goalCall("PUT", `/api/goal/steps/${item.id}`, { done: e.target.checked })} /> <span className={item.doneOn ? "goal-done" : ""}>{item.text}<small>Your own step · {LABEL[item.step]}{item.due && ` · by ${day(item.due)}`}</small></span></label>{!goal.reachedOn && <Button small onClick={() => goalCall("DELETE", `/api/goal/steps/${item.id}`)}>Remove</Button>}</li>;
  const addOwn = !goal.reachedOn && <div className="stack">{showAdd ? <div className="row"><label> Your step <input value={text} onChange={(e) => setText(e.target.value)} /></label><label> Step <select value={ownStep} onChange={(e) => setOwnStep(e.target.value as GoalStep)}>{GOAL_STEPS.slice(0, 5).map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select></label><label> Do it by <input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label><Button tone="primary" disabled={!!busy} onClick={() => void act("add-step", async () => { onSave((await api<{ goal: GoalDetail }>("POST", "/api/goal/steps", { text, step: ownStep, ...(due && { due }) })).goal); setText(""); setDue(""); setShowAdd(false); })}>Add</Button><Button onClick={() => setShowAdd(false)}>Cancel</Button></div> : <Button tone="quiet" onClick={() => { if (step && step !== "start") setOwnStep(step); setShowAdd(true); }}>+ Add your own step</Button>}</div>;
  const outside = [...apps.applied, ...apps.notApplied].filter((j) => !goal.targets.some((t) => matches(t, j))).length;
  return <section className="page">
    <header className="page-head"><div><h1>Goal</h1><p>{goal.targets.map((t) => `${t.role} at ${t.company}`).join(" · ")}</p></div>{!goal.reachedOn && <Button onClick={onEdit}>Change goal</Button>}</header>
    {goal.reachedOn && <div className="goal-panel"><p>Goal reached {day(goal.reachedOn)}.</p><Button onClick={onEdit}>Set a new goal</Button></div>}
    <section className="goal-panel stack" aria-label="Timeline">
      <div className="goal-countdown">{startBy === null
        ? <><b>Anytime</b><span>No start date<small>Goal set {day(goal.setOn)}</small></span></>
        : <><b>{Math.abs(remaining)}</b><span>{Math.abs(remaining) === 1 ? "day" : "days"} {remaining < 0 ? "past" : "to"} your start date<small>Start by {day(startBy)}</small></span></>}</div>
      <div className={`goal-timeline-wrap${position === null ? " undated" : ""}`} style={position === null ? undefined : { "--goal-position": `${position * 100}%` } as CSSProperties}>{position !== null && <span className="goal-today">Today, {day(today())}</span>}<ol className="goal-timeline">{timelineSteps.map((s, i) => <li key={s}><button type="button" className={`${done[s] ? "done" : ""} ${s === current ? "current" : ""} ${late(s) ? "late" : ""}`} aria-pressed={step === s} onClick={() => setStep(step === s ? null : s)}><i>{done[s] ? "✓" : i + 1}</i><b>{LABEL[s]}</b><span>{values[s]}</span>{stepLine(s)}</button></li>)}</ol></div>
    </section>    <section className="stack"><div className="row between"><h2>{step ? `${LABEL[step]}: ${values[step]}` : "Next up"}</h2>{step ? <Button tone="quiet" onClick={() => setStep(null)}>Show next up</Button> : <span className="muted">Press a step above to see its details</span>}</div>{step === "start" ? <div className="stack"><p>When you accept an offer, mark the goal reached.</p>{!goal.reachedOn && <Button onClick={() => goalCall("POST", "/api/goal/reached")}>Goal reached</Button>}</div> : step ? <><ul className="company-list">{views.map((v) => <li key={v.target.roleId}><a className="company-link" href={step === "research" || step === "practice" ? `#/companies/${v.company.id}` : "#/applications"}><span>{v.target.company}<small>{v.target.role}</small></span><span>{step === "research" ? `${v.company.culture.trim() ? "Culture written" : "Culture to write"} · ${v.prepared ? "Process prepared" : "Process to check"}` : step === "apply" ? v.applied.length ? "Applied" : "Not applied" : step === "practice" ? `${[...v.questions.values()].filter(Boolean).length} of ${v.questions.size} practiced` : step === "interview" ? tally(v.applied).pastFirst.length ? "First round passed" : "Not yet" : tally(v.applied).offers.length ? "Offer" : "No offer yet"}</span></a></li>)}{own.filter((s) => s.step === step).map(ownRow)}</ul>{addOwn}</> : <><ul className="company-list">{(showAll ? next : next.slice(0, 5)).map((n) => n.kind === "own" ? ownRow(n.item) : <li key={n.item.key}><a className="company-link" href={n.item.href}><span>{n.item.label}{n.item.detail && <small>{n.item.detail}</small>}</span><span>Open →</span></a></li>)}</ul><div className="row between">{addOwn}{next.length > 5 && <Button tone="quiet" onClick={() => setShowAll(!showAll)}>{showAll ? "Show five" : `${next.length - 5} more`}</Button>}</div></>}</section>
    <section className="stack"><div className="row between"><h2>Target companies</h2>{!goal.reachedOn && <Button tone="quiet" onClick={onEdit}>+ Add a target</Button>}</div><div className="goal-target-head" aria-hidden="true"><span>Company and position</span><span>Research</span><span>Questions</span><span>Application</span></div><ul className="goal-targets">{views.map((v) => <li key={v.target.roleId}><span><b>{v.target.company}</b><small>{v.target.role}</small></span><a href={`#/companies/${v.company.id}`}>{v.company.culture.trim() && v.prepared ? "Research done" : `${Number(!v.company.culture.trim()) + Number(!v.prepared)} research to do`}</a><a href={`#/companies/${v.company.id}`}>{v.questions.size ? `${[...v.questions.values()].filter(Boolean).length} of ${v.questions.size} practiced` : "No questions yet"}</a><a href={jobLink(v.target, v.best)}>{v.best && !("kind" in v.best) ? where(v.best, place(v.best.status, v.best.rounds, v.best.atRound)) : v.best ? "Opening saved" : "No opening yet"}</a></li>)}</ul><p>{outside} {outside === 1 ? "application is" : "applications are"} outside this goal. <a href="#/applications">Open Applications</a></p></section>
  </section>;
}
