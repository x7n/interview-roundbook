import { useId, useState } from "react";
import type { CompanySummary } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";

/** A company the person chose. A name with no id is new and is created when the choice is saved. */
export interface Picked {
  id?: string;
  name: string;
}

/** A company name the way the server keeps it: surrounding space trimmed, inner runs of space made one. */
export const companyName = (text: string): string => text.replace(/\s+/g, " ").trim();
const sameName = (a: string, b: string) => companyName(a).toLowerCase() === companyName(b).toLowerCase();

const OFFERED = 5;
const MATCHES = 8;

/** Finds companies by typing, so a long list is never shown whole. Five are offered before anything is typed. */
export function CompanyPicker({ value, onChange, label = "Companies" }: { value: Picked[]; onChange: (value: Picked[]) => void; label?: string }) {
  const companies = useApi<CompanySummary[]>("/api/companies");
  const [text, setText] = useState("");
  const id = useId();
  const all = companies.data ?? [];
  const chosen = (name: string) => value.some((c) => sameName(c.name, name));
  const typed = companyName(text);
  const query = typed.toLowerCase();
  const found = (query ? all.filter((c) => c.name.toLowerCase().includes(query)).slice(0, MATCHES) : all.slice(0, OFFERED));
  const exact = all.find((c) => sameName(c.name, typed));
  const toggle = (company: Picked) =>
    onChange(chosen(company.name) ? value.filter((c) => !sameName(c.name, company.name)) : [...value, { ...company, name: companyName(company.name) }]);
  const canAdd = query !== "" && !exact && !chosen(typed);
  return (
    <fieldset className="picker">
      <legend>{label}</legend>
      <label htmlFor={id} className="sr">Find a company</label>
      <input
        id={id} type="search" value={text} placeholder="Find a company by name"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (exact) toggle({ id: exact.id, name: exact.name });
          else if (canAdd) { toggle({ name: typed }); setText(""); }
        }}
      />
      <div className="picker-options">
        {found.map((c) => (
          <button key={c.id} type="button" className="chip-btn" aria-pressed={chosen(c.name)} onClick={() => toggle({ id: c.id, name: c.name })}>{c.name}</button>
        ))}
        {canAdd && <button type="button" className="chip-btn" onClick={() => { toggle({ name: typed }); setText(""); }}>Add “{typed}” as a new company</button>}
      </div>
      {!query && all.length > OFFERED && <p className="hint">Showing {OFFERED} of {all.length} companies. Type to find another.</p>}
      {query !== "" && found.length === 0 && !canAdd && <p className="hint">No other company matches.</p>}
      {value.length > 0 && (
        <div className="picker-options" aria-label="Chosen companies">
          {value.map((c) => (
            <button key={c.name} type="button" className="chip-btn" aria-pressed="true" aria-label={`Remove ${c.name}`} onClick={() => toggle(c)}>{c.name}{c.id ? "" : " (new)"}</button>
          ))}
        </div>
      )}
    </fieldset>
  );
}

/** Creates the new companies in a choice and returns every company's id. */
export async function resolvePicked(value: Picked[]): Promise<string[]> {
  const ids: string[] = [];
  for (const c of value) {
    if (c.id) { ids.push(c.id); continue; }
    try {
      ids.push((await api<{ id: string }>("POST", "/api/companies", { name: companyName(c.name) })).id);
    } catch (error) {
      // Someone may have added it meanwhile; use that company instead of failing the whole save.
      if ((error as { status?: number }).status !== 409) throw error;
      const found = (await api<CompanySummary[]>("GET", "/api/companies")).find((x) => sameName(x.name, c.name));
      if (!found) throw error;
      ids.push(found.id);
    }
  }
  return ids;
}
