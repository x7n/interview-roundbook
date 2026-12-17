import employerNames from "virtual:employer-names";
import { rankCompanies } from "./companyRanking.ts";
export type { CompanyChoice } from "./companyRanking.ts";

// Official career pages are provenance, not live dependencies:
// Google: https://www.google.com/about/careers/applications/
// Microsoft: https://careers.microsoft.com/v2/global/en/home.html
// Apple: https://jobs.apple.com/en-us/search?location=united-states-USA
// Amazon: https://atoz.amazon/en-us/jobs/
// Meta: https://datacenters.atmeta.com/2025/06/data-centers-careers/
// NVIDIA: https://www.nvidia.com/en-us/about-nvidia/careers/
// Salesforce: https://www.salesforce.com/company/careers/
// Oracle: https://www.oracle.com/careers/
const starterNames = [...employerNames, "Google", "Microsoft", "Apple", "Amazon", "Meta", "NVIDIA", "Salesforce", "Oracle"];

export function companySuggestions(saved: { id: string; name: string }[], input: string, offerEmpty = false) {
  return rankCompanies(saved, starterNames, input, offerEmpty);
}
