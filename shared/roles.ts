import type { Stage } from "./types.ts";

// Order matters: "Data Platform Engineer" is a platform role, and
// "Engineering Manager, Backend" is a manager role.
const FAMILIES: [RegExp, string][] = [
  [/\b(engineering manager|head of engineering|manager,? (software )?engineering|director of engineering)\b/, "Engineering Manager"],
  [/\bproduct manager\b/, "Product Manager"],
  [/\b(machine learning|ml|ai|applied scientist|research engineer)\b/, "Machine Learning Engineer"],
  [/\bdata scien/, "Data Scientist"],
  [/\b(platform|infrastructure|site reliability|sre|devops|cloud) (software )?(engineer|developer)|\b(engineer|developer)\b.*\b(platform|infrastructure|reliability|devops)\b|\bsre\b/, "Platform Engineer"],
  [/\b(data|analytics) (software )?engineer|\bengineer\b.*\bdata\b/, "Data Engineer"],
  [/\b(ios|android|mobile)\b/, "Mobile Engineer"],
  [/\bfullstack\b/, "Full-stack Engineer"],
  [/\bfrontend\b/, "Frontend Engineer"],
  [/\bbackend\b/, "Backend Engineer"],
  [/\b(product|ux|ui|interaction) designer\b/, "Product Designer"],
  [/\bsoftware (development )?(engineer|developer)\b/, "Software Engineer"],
];

export const ROLE_FAMILIES = [...new Set(FAMILIES.map(([, name]) => name))];

export function normalizeTitle(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b(back|front)[\s-]+end\b/g, "$1end")
    .replace(/\bfull[\s-]+stack\b/g, "fullstack")
    .replace(/\s+/g, " ")
    .trim();
}

export function roleFromTitle(title: string): string {
  const normalized = normalizeTitle(title);
  for (const [pattern, name] of FAMILIES) if (pattern.test(normalized)) return name;
  const plain = title
    .replace(/\(.*?\)/g, " ")
    .split(/\s[-–—|]\s|,/)[0]!
    .replace(/\b(senior|sr\.?|staff|principal|junior|jr\.?|lead|associate|intern|i{1,3}|iv)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return plain || title.trim();
}

export interface RoundTemplate {
  name: string;
  stage: Stage;
}

const TEMPLATES: Record<string, RoundTemplate[]> = {
  "Backend Engineer": [
    { name: "Screen", stage: "screen" },
    { name: "System design", stage: "system-design" },
    { name: "Collaboration", stage: "behavioral" },
  ],
  "Data Engineer": [
    { name: "Screen", stage: "screen" },
    { name: "Data modeling", stage: "data-modeling" },
    { name: "Team interview", stage: "behavioral" },
  ],
  "Platform Engineer": [
    { name: "Screen", stage: "screen" },
    { name: "Design", stage: "system-design" },
    { name: "Behavioral", stage: "behavioral" },
  ],
  "Engineering Manager": [
    { name: "Screen", stage: "screen" },
    { name: "Leadership", stage: "role-depth" },
    { name: "System design", stage: "system-design" },
    { name: "Behavioral", stage: "behavioral" },
  ],
  "Product Manager": [
    { name: "Screen", stage: "screen" },
    { name: "Product sense", stage: "role-depth" },
    { name: "Behavioral", stage: "behavioral" },
  ],
  "Product Designer": [
    { name: "Screen", stage: "screen" },
    { name: "Portfolio review", stage: "presentation" },
    { name: "Behavioral", stage: "behavioral" },
  ],
  "Data Scientist": [
    { name: "Screen", stage: "screen" },
    { name: "Analysis and experiments", stage: "role-depth" },
    { name: "Behavioral", stage: "behavioral" },
  ],
};

const ENGINEERING: RoundTemplate[] = [
  { name: "Screen", stage: "screen" },
  { name: "Coding", stage: "coding" },
  { name: "System design", stage: "system-design" },
  { name: "Behavioral", stage: "behavioral" },
];

const GENERAL: RoundTemplate[] = [
  { name: "Screen", stage: "screen" },
  { name: "Role interview", stage: "role-depth" },
  { name: "Behavioral", stage: "behavioral" },
];

export function templateFor(role: string): RoundTemplate[] {
  return TEMPLATES[role] ?? (/engineer|developer/i.test(role) ? ENGINEERING : GENERAL);
}
