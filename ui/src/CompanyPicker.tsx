import { useEffect, useId, useState } from "react";
import type { CompanySummary } from "../../shared/types.ts";
import { companyName, companyNameKey } from "../../shared/company-name.ts";
import { api, useApi } from "./api.ts";
import { CompanyCombobox } from "./CompanyCombobox.tsx";

// A choice without an ID is created only when it is saved.
export interface Picked { id?: string; name: string }
export { companyName };
export const nameKey = companyNameKey;
const sameName = (a: string, b: string) => nameKey(a) === nameKey(b);

// The input offers up to five saved companies before typing; new names remain drafts.
export function CompanyPicker({ value, onChange, label = "Companies", locked = [], disabled }: { value: Picked[]; onChange: (value: Picked[]) => void; label?: string; /** Freeze choices during a save. */ disabled?: boolean; /** Already-linked IDs cannot be removed here. */ locked?: string[] }) {
  const companies = useApi<CompanySummary[]>("/api/companies");
  const [text, setText] = useState("");
  const id = useId();
  useEffect(() => {
    const refresh = () => { void companies.reload(); };
    window.addEventListener("company-list-stale", refresh);
    return () => window.removeEventListener("company-list-stale", refresh);
  }, []);
  const isChosen = (company: Picked) => value.some((c) => c.id && company.id ? c.id === company.id : sameName(c.name, company.name));
  const toggle = (company: Picked) => {
    if (company.id && locked.includes(company.id)) return;
    onChange(isChosen(company) ? value.filter((c) => c.id && company.id ? c.id !== company.id : !sameName(c.name, company.name)) : [...value, { ...company, name: companyName(company.name) }]);
  };
  return <fieldset className="picker" disabled={disabled}>
    <legend>{label}</legend>
    <label htmlFor={id} className="sr">Find a company</label>
    <CompanyCombobox id={id} value={text} onChange={setText} saved={companies.data ?? []} offerEmpty disabled={disabled} onChoose={(company) => { if (!isChosen(company)) toggle(company); setText(""); }} />
    {value.length > 0 && <div className="picker-options" aria-label="Chosen companies">
      {value.map((c) => {
        const ambiguous = c.id && (companies.data ?? []).filter((item) => sameName(item.name, c.name)).length > 1;
        const display = ambiguous ? `${c.name} · ${c.id}` : c.name;
        return c.id && locked.includes(c.id)
          ? <span key={c.id} className="chip-btn">{display} (linked)</span>
          : <button key={c.id ?? c.name} type="button" className="chip-btn" aria-pressed="true" aria-label={`Remove ${display}`} onClick={() => toggle(c)}>{display}{c.id ? "" : " (new)"}</button>;
      })}
    </div>}
  </fieldset>;
}

// Create staged names only on save and return IDs for linking.
export async function resolvePicked(value: Picked[]): Promise<string[]> {
  const ids: string[] = [];
  for (const c of value) {
    if (c.id) { ids.push(c.id); continue; }
    try {
      ids.push((await api<{ id: string }>("POST", "/api/companies", { name: companyName(c.name) })).id);
    } catch (error) {
      if ((error as { status?: number }).status !== 409) throw error;
      // A concurrent create may have claimed this name; reuse it only if unambiguous.
      const matches = (await api<CompanySummary[]>("GET", "/api/companies")).filter((x) => sameName(x.name, c.name));
      window.dispatchEvent(new Event("company-list-stale"));
      if (matches.length > 1) throw new Error(`More than one saved company matches ${c.name}. Remove the staged name and choose the saved company explicitly.`);
      if (!matches[0]) throw error;
      ids.push(matches[0].id);
    }
  }
  return ids;
}
