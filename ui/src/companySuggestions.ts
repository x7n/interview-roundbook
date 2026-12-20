import boards, { ranked } from "virtual:employer-names";
import { companyDirectory } from "./companyRanking.ts";
export type { CompanyChoice } from "./companyRanking.ts";

export const { companySuggestions, availableNames, canonical } = companyDirectory(ranked, boards);
