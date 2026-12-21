import {categoryRows} from "./resumeCategories.ts";
// Resolve work headings while the source still has physical lines. A dated team
// inherits its role, a promotion inherits only the employer, and an explicit
// employer starts a fresh scope, even when the title is identical.
const year = "(?:19|20)\\d{2}";
const month = "(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?\\s+|(?:0?[1-9]|1[012])[/.-])?";
const range = new RegExp(`\\b(${month}${year})\\s*(?:[-–—−]|to)\\s*(${month}${year}|present|current|now)\\b`, "gi");
const title =
  /\b(?:(?:sr\.?|jr\.?|senior|junior|principal|staff|lead|associate|technical|software|development|engineering|machine learning|data|product|program|project|solutions|systems|platform|backend|front[ -]?end|full[ -]?stack|applied|research|business|security|cloud|support|operations|site reliability|quality assurance|design|ux|mobile|web|marketing|regional|general|sales|finance|financial|it|ai|ml|devops|supply chain|distributed systems)\s+)*(?:engineer|scientist|developer|manager|designer|architect|director|analyst|consultant|intern|specialist|sde|swe|sre|tpm|pm)(?:\s+(?:[ivx]+|[1-9]|intern|lead|manager))?\b/i;
const point = "(?:" + year + "(?:[./-]\\d{1,2})?|" + month + year + ")";
const periodLine = new RegExp("^("+point+")\\s*(?:[-–—−]|to)\\s*(present|current|now|"+point+")(?:\\s*\\(([^|()]+)\\))?$","i");
export function workPeriod(line:string) {
  const match=periodLine.exec(line.trim().replace(/^(__|\*\*|_|\*)(.+)\1$/,"$2"));
  if (!match) return;
  return {start:match[1]!,end:/^(present|current|now)$/i.test(match[2]!)?"Present":match[2]!,place:match[3]};
}
export const isJobTitle = (line:string) => title.test(line) && line.length<140 && !/^[#*+-]|[.!?]$/.test(line);
const location =
  /\b(?:San Francisco|San Jose|New York(?: City)?|Los Angeles|San Diego|Palo Alto|Salt Lake City|[A-Z][a-z]+),\s*(?:[A-Z]{2}|Washington|California|Texas|New York|United States|United Kingdom|Canada|Germany|India|Australia)(?:,\s*(?:USA|United States))?\b|\b(?:Remote|Hybrid|On-site)\b/g;
const duration = /\b(?:full[- ]time|part[- ]time|contractor|permanent|\d+\s*(?:years?|yrs?|months?|mos?))\b/gi;
const work =
  /^(?:(?:relevant|professional|work|career) )?(?:experience|employment|work history|employment history|work experience|history):?$/i;
const other =
  /^(?:education|summary|profile|projects?|(?:technical )?skills|certifications?|languages|interests|awards|references|publications|volunteering|additional information):?$/i;
const plain = (line: string) =>
  line
    .trim()
    .replace(/^#+\s*/, "")
    .replace(/\*\*|__/g, "")
    .trim();
const strip = (s: string) => s.replace(/^[\s,|·:;()–—-]+|[\s,|·:;()–—-]+$/g, "");
const bullet = /^\s*(?:[-*+•●▪◦‣]|\d+[.)])\s+/;

interface Scope {
  employer: string;
  role: string;
  place: string;
}
function assignment(lines: string[], scope: Scope, notes: Set<string>, pdf: boolean): string | undefined {
  const raw = lines.map(plain).filter(Boolean).join(" | ");
  if (
    !raw ||
    raw.length > 1200 ||
    lines.some((line) => /[.!?]$/.test(line.trim()) && !/\b(?:inc|corp|ltd|co)\.$/i.test(line.trim()))
  )
    return;
  // Exported team entries wrap at the title in PDF. Their explicit
  // separators take precedence over guesses about months and geography.
  const exported =
    /^([^|]+?), ([^|]+) \| Team: [^|]+ \| (?:[^|]+ \| )?\d{4}[./]\d{1,2}–(?:Present|\d{4}(?:[./]\d{1,2})?)$/i.exec(raw);
  if (exported) {
    Object.assign(scope, { employer: exported[2], role: exported[1], place: "" });
    return "### " + raw;
  }
  // A stacked employer, team, title and date range. Only infer a team
  // from a separate heading immediately before an explicit role.
  const rows = lines.map((s) => plain(s).replace(/^_(.*)_$/, "$1"));
  const period = workPeriod(rows.at(-1)!);
  if (
    period &&
    rows.length >= 2 &&
    rows.length <= 4 &&
    title.test(rows.at(-2)!) &&
    (pdf || lines.slice(0, -1).every((s) => /^\s*(?:#+ |\*\*|__)/.test(s))) &&
    !rows.some((s) => s.includes("|"))
  ) {
    const labels = rows.slice(0, -2);
    const newEmployer = labels.length === 2 || (labels.length === 1 && (/^#{3,4} /.test(lines[0]!) || (pdf && !/\b(team|squad|division)\b/i.test(labels[0]!)))) || !scope.employer;
    const company = newEmployer ? labels.shift() : scope.employer;
    if (company) {
      const heading = rows.at(-2)!;
      const role = heading.endsWith(", " + company) ? heading.slice(0, -company.length - 2) : heading,
        team = labels[0];
      Object.assign(scope, { employer: company, role, place: "" });
      const aside = [team && "Team: " + team, period.place, period.start + "–" + period.end].filter(Boolean).join(" | ");
      return "### " + role + ", " + company + " | " + aside;
    }
  }
  const dates = [...raw.matchAll(range)];
  const last = dates.at(-1);
  if (!last) {
    const team = strip(raw.replace(/^team:\s*/i, ""));
    if (
      lines.length === 1 &&
      scope.employer &&
      scope.role &&
      (/^(?:team|squad):/i.test(raw) || /\b(?:team|squad)$/i.test(team)) &&
      !title.test(team)
    ) {
      notes.add("An assignment had no dates. Check the team and leave unknown dates blank.");
      return `### ${scope.role}, ${scope.employer} | Team: ${team}` + (scope.place ? " | Location: " + scope.place : "");
    }
    return;
  }
  // The app's own Markdown/PDF header is already lossless.
  if (
    lines.length === 1 &&
    /^.+?, .+? \| (?:Team: .*? \| )?(?:.+? \| )?[^|]+$/.test(raw) &&
    title.test(raw.split(", ")[0]!) &&
    !raw.includes(" at ") &&
    !raw.includes("Team |") &&
    dates.length === 1 &&
    raw.endsWith(last[0])
  ) {
    const first = raw.split(" | ")[0]!;
    scope.employer = first.slice(first.indexOf(", ") + 2);
    scope.role = first.split(", ")[0]!;
    scope.place = "";
    const end = /^(present|current|now)$/i.test(last[2]!) ? "Present" : last[2];
    return "### " + raw.slice(0, last.index) + last[1] + "–" + end;
  }
  const places = [...raw.matchAll(location)];
  const clean = (s: string) =>
    strip(
      s
        .replace(range, " | ")
        .replace(duration, " | ")
        .replace(location, " | ")
        .replace(/\b(?:Employer|Company|Title|Role|Dates|Location)\s*:/gi, "")
        .replace(/(?:\s*\|\s*)+/g, " | "),
    );
  const match = raw.match(title);
  const before = match ? clean(raw.slice(0, match.index)) : "";
  const after = clean(raw.slice(match ? match.index! + match[0].length : 0));
  const pieces = after
    .split(/\s*[|·•—–;]\s*|\s+-\s+|\s{2,}/)
    .map(strip)
    .filter(Boolean);
  const teamIndex = pieces.findIndex((t) => /^(?:team|squad)(?:\s*:|\s+)|\b(?:team|squad|division)$/i.test(t));
  let team = teamIndex < 0 ? "" : pieces.splice(teamIndex, 1)[0]!.replace(/^team\s*:\s*/i, "");
  let employer = before;
  const nested = /^#{4,}\s/.test(lines[0]!.trim()) && scope.employer;
  if (!employer && pieces.length && match && (!nested || /^(at |@)/i.test(after))) {
    employer = pieces.shift()!.replace(/^(?:at\s+|@\s*)/i, "");
  }
  if (!team && pieces.length && (match || nested)) team = pieces.shift()!;
  if (pieces.length || employer.includes("|") || (!match && !team)) return;
  if (!employer && !scope.employer) return;
  if (!match && !nested && !/team|squad|division/i.test(raw)) return;
  if (!match && !scope.role) return;
  if (employer && employer !== scope.employer) scope.place = "";
  if (employer) scope.employer = employer;
  if (match) scope.role = match[0];
  if (places.length && (dates.length > 1 || (match && places[0]!.index < match.index!))) scope.place = places[0]![0];
  const place = places.at(-1)?.[0] || scope.place;
  const end = /^(present|current|now)$/i.test(last[2]!) ? "Present" : last[2];
  const aside = [team && "Team: " + team, place, last[1] + "–" + end].filter(Boolean).join(" | ");
  if (!employer || !match || dates.length > 1 || !raw.includes("|") || team)
    notes.add("Check grouped roles and team dates against the original. Overall tenure is kept in the original.");
  return `### ${scope.role}, ${scope.employer.replaceAll(", ", ",\u00a0")} | ${aside}`;
}

export function prepareAssignments(source: string, pdf = false): { text: string; notes: string[] } {
  source=categoryRows(source.replace(/\r\n?/g,"\n"),pdf);
  // Headline documents have a distinct heading hierarchy handled by markdownToResume.
  if (
    /^### (?:(?:professional |work )?experience|employment|work history)\s*$/im.test(source) &&
    /^#### .+/m.test(source) &&
    (source.match(/^## .+/gm)?.length === 1 || /^\*\*_.*_\*\*/m.test(source))
  )
    return { text: source, notes: [] };
  const output: string[] = [],
    notes = new Set<string>();
  let inside = false,
    scope: Scope = { employer: "", role: "", place: "" };
  let pending: string[] = [];
  function flush() {
    if (!pending.length) return;
    const first = pending.findIndex((s) => s.trim());
    if (first >= 0) {
      const mapped = assignment(
        pending.slice(first).filter((s) => s.trim()),
        scope,
        notes,
        pdf,
      );
      if (mapped) {
        for (let i = 0; i < first; i++) output.push(pending[i]!);
        output.push(mapped);
        pending = [];
        return;
      }
      if (pending.some((s) => s.match(range)))
        notes.add("Some work headings were unclear. Review unplaced text and check each employer.");
    }
    for (const line of pending) output.push(line);
    pending = [];
  }
  const physical = source
    .replace(/\r\n?/g, "\n")
    .replace(/(@)[ \t]*\n[ \t]*(?=[\w-]+\.)/g, "$1")
    .replace(/(@[\w.-]+\.)[ \t]*\n[ \t]*([a-z]{2,12})\b/gi, "$1$2");
  for (const line of physical.split("\n")) {
    const text = plain(line);
    if (work.test(text)) {
      flush();
      inside = true;
      scope = { employer: "", role: "", place: "" };
      output.push(/^#+ /.test(line) ? line : "## " + text);
      continue;
    }
    if (inside && (/^#{1,2}\s/.test(line) || other.test(text))) {
      flush();
      inside = false;
    }
    if (!inside) {
      output.push(line);
      continue;
    }
    if (bullet.test(line)) {
      flush();
      output.push(line);
      continue;
    }
    // A PDF text item may combine the last heading and the first bullet.
    const inline = line.split(
      /\s+[•●▪]\s+(?=(?:Built|Led|Created|Designed|Improved|Reduced|Shipped|Managed|Deployed|Moved|Validated|Migrated|Developed)\b)/,
    );
    if (inline.length > 1 && inline[0]!.match(range)) {
      pending.push(inline[0]!);
      flush();
      for (const achievement of inline.slice(1)) output.push("- " + achievement);
      continue;
    }
    // Keep wrapped achievements with the preceding bullet.
    if (
      !pending.length &&
      bullet.test(output.at(-1) ?? "") &&
      (/^\s+\S/.test(line) || /^\p{Ll}/u.test(line)) &&
      !text.match(range)
    ) {
      output.push(line);
      continue;
    }
    pending.push(line);
  }
  flush();
  return { text: output.join("\n"), notes: [...notes] };
}

// Earlier headline imports retained the employer and team above a dated
// entry. Only consume neighboring labels when the employer matches.
export function repairAssignments(body: string) {
  const out: string[] = [],
    changes: string[] = [];
  let inside = false,
    employer = "";
  const label = (line?: string) => /^\*\*([^*|]+)\*\*$/.exec(line?.trim() ?? "")?.[1]?.trim();
  for (const line of body.split("\n")) {
    if (/^## /.test(line)) {
      inside = work.test(plain(line));
      employer = "";
    }
    const entry =
      inside &&
      /^### (.+?), ([^|]+?) \| (\d{4}(?:[./-]\d{1,2})?)\s*[–—-]\s*(present|\d{4}(?:[./-]\d{1,2})?)(?:\s*\(([^|()]+)\))?$/i.exec(
        line,
      );
    if (!entry) {
      out.push(line);
      continue;
    }
    const [, role, company, start, end, place] = entry;
    const previous = (i: number) => {
      while (i >= 0 && !out[i]!.trim()) i--;
      return i;
    };
    const tail = previous(out.length - 1),
      head = previous(tail - 1);
    const last = label(out[tail]),
      prior = label(out[head]);
    const duplicate = last === company || (prior === company && !!last && !/[.!?]$/.test(last));
    const team = last && last !== company && (prior === company || employer === company) && !/[.!?]$/.test(last) ? last : "";
    employer = company!;
    if (team) out.splice(tail, 1);
    if (duplicate) out.splice(last === company ? tail : head, 1);
    if (!duplicate && !team && !place) {
      out.push(line);
      continue;
    }
    const aside = [team && "Team: " + team, place, start + "–" + (/^present$/i.test(end!) ? "Present" : end)]
      .filter(Boolean)
      .join(" | ");
    changes.push([company, role, team, place, start + "–" + end].filter(Boolean).join(" · "));
    out.push("### " + role + ", " + company + " | " + aside);
  }
  return { text: out.join("\n"), changes };
}
