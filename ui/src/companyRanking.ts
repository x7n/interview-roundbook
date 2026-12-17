import { companyNameKey } from "../../shared/company-name.ts";

export type CompanyChoice = { id?: string; name: string; source: "saved" | "suggested" };

export function rankCompanies(saved: { id: string; name: string }[], starterNames: string[], input: string, offerEmpty = false): CompanyChoice[] {
  const query = companyNameKey(input);
  if (!query) return offerEmpty ? saved.slice(0, 5).map((company) => ({ ...company, source: "saved" })) : [];
  const savedKeys = new Set(saved.map((company) => companyNameKey(company.name)));
  const choices: CompanyChoice[] = [
    ...saved.map((company): CompanyChoice => ({ ...company, source: "saved" })),
    ...starterNames.filter((name) => !savedKeys.has(companyNameKey(name))).map((name): CompanyChoice => ({ name, source: "suggested" })),
  ];
  const rank = (choice: CompanyChoice): number => {
    const key = companyNameKey(choice.name);
    if (key === query) return 0;
    return choice.source === "saved" ? 1 : 2;
  };
  return choices.filter((choice) => companyNameKey(choice.name).includes(query)).sort((a, b) =>
    rank(a) - rank(b) || Number(!companyNameKey(a.name).startsWith(query)) - Number(!companyNameKey(b.name).startsWith(query)) || a.name.localeCompare(b.name),
  ).slice(0, 8);
}
