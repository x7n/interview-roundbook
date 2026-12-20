import { companyNameKey } from "../../shared/company-name.ts";

export type CompanyChoice = { id?: string; name: string; source: "saved" | "suggested" };
type Entry = { name: string; aliases: string[] };

export function companyDirectory(ranked: Entry[], boards: string[]) {
  const lookup = new Map<string, string>();
  const terms = new Map<string, string[]>();
  for (const { name, aliases } of [...ranked, ...boards.map((name) => ({ name, aliases: [] }))]) {
    if (lookup.has(companyNameKey(name))) continue;
    const keys = [name, ...aliases].map(companyNameKey);
    for (const key of keys) lookup.set(key, name);
    terms.set(name, keys);
  }

  // Only suggestions share an alias group. Every saved row retains its own spelling and ID.
  const canonical = (name: string) => lookup.get(companyNameKey(name)) ?? companyNameKey(name);
  function availableNames(excluded: string[]) {
    const used = new Set(excluded.map(canonical));
    return [...terms.keys()].filter((name) => !used.has(name));
  }

  function companySuggestions(saved: { id: string; name: string }[], input: string, offerEmpty = false): CompanyChoice[] {
    const query = companyNameKey(input);
    if (!query) return offerEmpty ? saved.slice(0, 5).map((company) => ({ ...company, source: "saved" })) : [];
    const matches: { choice: CompanyChoice; rank: number; prefix: boolean }[] = [];
    function match(choice: CompanyChoice, keys: string[]) {
      if (!keys.some((key) => key.includes(query))) return;
      const rank = companyNameKey(choice.name) === query ? 0 : keys.includes(query) ? 1 : choice.source === "saved" ? 2 : 3;
      matches.push({ choice, rank, prefix: keys.some((key) => key.startsWith(query)) });
    }
    for (const company of saved) {
      match({ ...company, source: "saved" }, terms.get(canonical(company.name)) ?? [companyNameKey(company.name)]);
    }
    for (const name of availableNames(saved.map((company) => company.name))) {
      match({ name, source: "suggested" }, terms.get(name)!);
    }
    return matches.sort((a, b) => a.rank - b.rank || Number(b.prefix) - Number(a.prefix) ||
      a.choice.name.localeCompare(b.choice.name)).slice(0, 8).map(({ choice }) => choice);
  }

  return { companySuggestions, availableNames, canonical };
}
