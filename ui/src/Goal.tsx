import { useState } from "react";
import { ROLE_FAMILIES } from "../../shared/roles.ts";
import { addDays, DATED_GOAL_STEPS as DATED, dayNumber, GOAL_LABELS, suggestedDates, type DatedGoalStep as Dated } from "../../shared/goal.ts";
import type { GoalDetail, GoalTiming } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { CompanyPicker, nameKey, type Picked } from "./CompanyPicker.tsx";
import { Today } from "./Today.tsx";
import { GoalDashboard } from "./GoalDashboard.tsx";
import { Button, Failed, today, useAction, useNotify } from "./ui.tsx";

const pairKey = (company: string, role: string) => `${company}\u0000${nameKey(role)}`;
const goalRoles = (goal: GoalDetail) => [...new Map(goal.targets.map((target) => [nameKey(target.role), target.role])).values()];

type GoalResponse = { goal: GoalDetail | null };

declare global {
  interface Window {
    roundbookPersonal?: { readGoalSetupFolded: () => boolean; writeGoalSetupFolded: (value: boolean) => void };
  }
}

export function Goal() {
  const saved = useApi<GoalResponse>("/api/goal");
  const [editing, setEditing] = useState(false);
  const notify = useNotify();
  const [folded, setFolded] = useState(() => {
    try { return window.roundbookPersonal?.readGoalSetupFolded() ?? (localStorage.getItem("goal-setup-folded") === "true"); }
    catch { return false; }
  });
  if (saved.error) return <Failed message={saved.error} />;
  if (!saved.ready || !saved.data) return null;
  const goal = saved.data.goal;
  const hide = () => {
    try {
      if (window.roundbookPersonal) window.roundbookPersonal.writeGoalSetupFolded(true);
      else localStorage.setItem("goal-setup-folded", "true");
      setFolded(true); setEditing(false);
    } catch { notify("Could not save the Goal preference. Please try again.", "error"); }
  };
  return (
    <>
      {(!goal || editing) && (!folded || editing) && <GoalSetup goal={goal} onSave={(value) => { saved.set(value); setEditing(false); }} onCancel={hide} />}
      {!goal && <Today hideHeader={!folded || editing} setup={folded && !editing ? <Button onClick={() => { setFolded(false); setEditing(true); }}>Set a goal</Button> : null} />}
      {goal && !editing && <GoalDashboard goal={goal} onEdit={() => setEditing(true)} onSave={(goal) => saved.set({ goal })} />}
    </>
  );
}

function GoalSetup({ goal, onSave, onCancel }: { goal: GoalDetail | null; onSave: (value: GoalResponse) => void; onCancel: () => void }) {
  const [companies, setCompanies] = useState<Picked[]>(() => goal ? [...new Map(goal.targets.map((t) => [t.companyId, { id: t.companyId, name: t.company }])).values()] : []);
  const [roles, setRoles] = useState<string[]>(() => goal ? goalRoles(goal) : []);
  const [roleText, setRoleText] = useState("");
  const [excluded, setExcluded] = useState<string[]>(() => goal ? [...new Set(goal.targets.map((t) => t.companyId))].flatMap((companyId) => goalRoles(goal).filter((role) => !goal.targets.some((t) => t.companyId === companyId && nameKey(t.role) === nameKey(role))).map((role) => pairKey(companyId, role))) : []);
  const [timing, setTiming] = useState<GoalTiming>(goal && !goal.reachedOn ? goal.timing : "anytime");
  const [startBy, setStart] = useState((goal && !goal.reachedOn && goal.startBy) || addDays(today(), 120));
  const [dates, setDates] = useState<Partial<Record<Dated, string | null>>>(() => Object.fromEntries(DATED.filter((step) => goal && !goal.reachedOn && goal.dates[step].edited).map((step) => [step, goal!.dates[step].date])));
  const { busy, act } = useAction({ clearErrorOnSuccess: true });
  const setOn = goal && !goal.reachedOn ? goal.setOn : today();
  // A date input accepts years past 9999, which day arithmetic cannot read; saving is what refuses them.
  const suggestions = Number.isFinite(dayNumber(startBy)) ? suggestedDates(setOn, startBy) : null;
  const suggested = (step: Dated) => suggestions?.[step] ?? "";
  const selected = companies.flatMap((company) => roles.filter((role) => roles.length < 2 || !excluded.includes(pairKey(company.id ?? nameKey(company.name), role))).map((role) => ({ company: company.name, ...(company.id ? { companyId: company.id } : {}), role })) );
  const toggleRole = (role: string) => setRoles((current) => current.includes(role) ? current.filter((r) => r !== role) : [...current, role]);
  const addRole = () => { const text = roleText.replace(/\s+/g, " ").trim(); if (!text) return; if (!roles.some((r) => nameKey(r) === nameKey(text))) setRoles([...roles, text]); setRoleText(""); };
  const missingCompany = companies.find((company) => !selected.some((target) => company.id ? target.companyId === company.id : !target.companyId && nameKey(target.company) === nameKey(company.name)));
  const save = () => void act("save-goal", async () => {
    if (missingCompany) throw new Error(`Pick a position for ${missingCompany.name}, or remove it.`);
    const retained = (goal?.targets ?? []).filter((old) => selected.some((target) => old.companyId === target.companyId && nameKey(old.role) === nameKey(target.role)));
    const added = selected.filter((target) => !retained.some((old) => old.companyId === target.companyId && nameKey(old.role) === nameKey(target.role)));
    const targets = [...retained.map((target) => ({ roleId: target.roleId })), ...added];
    try {
      onSave(await api<GoalResponse>("PUT", "/api/goal", { timing, ...(timing === "start" && { startBy, dates }), targets, replace: !!goal?.reachedOn }));
    } catch (error) {
      if ((error as { status?: number }).status === 409) window.dispatchEvent(new Event("company-list-stale"));
      throw error;
    }
  });
  return (
    <section className="page goal-setup">
      <header className="page-head"><div><h1>Goal</h1><p>Answer three questions. You can change every answer later.</p></div></header>
      <div className="goal-setup-grid"><div className="goal-setup-main">
        <section className="stack"><h2>1. Which companies do you most want to join?</h2><CompanyPicker value={companies} onChange={setCompanies} label="Target companies" /></section>
        <section className="stack"><h2>2. Which positions?</h2><div className="picker-options">{[...new Map([...ROLE_FAMILIES, ...roles].map((role) => [nameKey(role), role])).values()].map((role) => <button type="button" className="chip-btn" key={role} aria-pressed={roles.includes(role)} onClick={() => toggleRole(role)}>{role}</button>)}</div><div className="row"><label htmlFor="goal-role">Another position</label><input id="goal-role" value={roleText} onChange={(e) => setRoleText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addRole(); } }} /><Button onClick={addRole}>Add position</Button></div>
          {roles.length > 1 && companies.length > 0 && <><p>Turn off a position you do not want at a company.</p>{companies.map((company) => { const display = company.id && companies.filter((item) => nameKey(item.name) === nameKey(company.name)).length > 1 ? `${company.name} · ${company.id}` : company.name; return <div className="row" key={company.id ?? company.name}><strong>{display}</strong>{roles.map((role) => { const key = pairKey(company.id ?? nameKey(company.name), role); return <button type="button" className="chip-btn" key={role} aria-label={`${role} at ${display}`} aria-pressed={!excluded.includes(key)} onClick={() => setExcluded((list) => list.includes(key) ? list.filter((item) => item !== key) : [...list, key])}>{role}</button>; })}</div>; })}</>}
        </section>
        <section className="stack"><h2>3. By when?</h2>
          <div className="segmented" role="group" aria-label="By when?">{([["anytime", "Anytime"], ["start", "By a start date"]] as const).map(([value, name]) => <button type="button" key={value} aria-pressed={timing === value} onClick={() => setTiming(value)}>{name}</button>)}</div>
          {timing === "start" && <div className="row"><label>Start by <input type="date" value={startBy} onChange={(e) => setStart(e.target.value)} /></label></div>}
        </section>
      </div><aside className="goal-timeline-setup stack"><h2>Your timeline</h2>
        {timing === "anytime" ? <p>No dates. Work through the steps in any order.</p> : <>
          <p>Suggested dates spread the steps between {setOn === today() ? "today" : "the day you set this goal"} and your start date. You can change them.</p>
          {DATED.map((step) => <label className="goal-date" key={step}><span>{GOAL_LABELS[step]}</span><input type="date" value={dates[step] ?? suggested(step)} onChange={(e) => setDates({ ...dates, [step]: e.target.value || null })} /></label>)}
          <Button onClick={() => setDates(Object.fromEntries(DATED.map((step) => [step, null])))}>Use suggested dates</Button>
        </>}
        <p>{missingCompany ? `Pick a position for ${missingCompany.name}, or remove it.` : `${selected.length} ${selected.length === 1 ? "target" : "targets"}`}</p><div className="row"><Button tone="primary" disabled={!!busy} onClick={save}>Save goal</Button><Button onClick={onCancel}>{goal ? "Cancel" : "Not now"}</Button></div></aside></div>
    </section>
  );
}
