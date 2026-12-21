import { formatLines, groupEnd, parseLines, type Line } from "./lines.ts";
import { skillCategory } from "./resumeCategories.ts";
import { fieldText } from "./resumeFields.ts";
import { readJob, writeJob, splitTitle } from "./resumeJobs.ts";

export const core = [
  "Summary",
  "Experience",
  "Education",
  "Technical Skills",
] as const;
type Core = (typeof core)[number];
export function category(title: string): Core | undefined {
  const name = fieldText(title).trim().replace(/:$/, "");
  if (
    /^(?:(?:career|professional|executive|personal) )?(summary|profile|objective|about me)$/i.test(
      name,
    )
  )
    return core[0];
  if (
    /^(?:(?:professional|relevant|work|career|employment) )?(experience|employment|work experience|history|employment history)$/i.test(
      name,
    )
  )
    return core[1];
  if (
    /^(?:education|academic background|educational background|qualifications and education)$/i.test(
      name,
    )
  )
    return core[2];
  if (skillCategory.test(name)) return core[3];
}
export interface ResumeSection {
  heading: Line;
  items: Line[];
}
export interface ResumeDocument {
  version: 1;
  basic: Line[];
  summary: ResumeSection;
  experience: ResumeSection;
  education: ResumeSection;
  skills: ResumeSection;
  additional: ResumeSection[];
}
const empty = (text: string): ResumeSection => ({
  heading: { kind: "section", text, aside: "", virtual: true },
  items: [],
});

// A role travels with all its body rows. Never infer a missing employer, team
// or title from its neighbors. Preserve order within each employer.
function grouped(rows: Line[]) {
  const groups = new Map<string, Line[]>();
  const before: Line[] = [];
  let dest = before;
  for (const [i, row] of rows.entries()) {
    if (row.kind === "entry") {
      const company = row.text.startsWith("Employer: ")
        ? row.text.slice(10)
        : splitTitle(fieldText(row.text))[1];
      const id = company.trim().toLowerCase() || "\0" + i;
      dest = groups.get(id) ?? [];
      groups.set(id, dest);
    }
    dest.push(row);
  }
  return before.concat(...groups.values());
}
export function resumeDocument(lines: Line[]) {
  const doc: ResumeDocument = {
    version: 1,
    basic: [],
    summary: empty(core[0]),
    experience: empty(core[1]),
    education: empty(core[2]),
    skills: empty(core[3]),
    additional: [],
  };
  const fixed = [doc.summary, doc.experience, doc.education, doc.skills];
  const moved = new Set<string>();
  let dest = doc.basic,
    highest = -1,
    explicitBasic = false;
  for (const row of lines) {
    if (row.kind !== "section") {
      if (explicitBasic && row.kind === "text") {
        const isName =
          !doc.basic.some((l) => l.kind === "name") &&
          !/@|^(phone|location|headline|links?):/i.test(row.text);
        const text = row.text.replace(
          isName ? /^name:\s*/i : /^headline:\s*/i,
          "",
        );
        dest.push({ kind: isName ? "name" : "contact", text, aside: "" });
      } else dest.push(row);
      continue;
    }
    explicitBasic = /^basic information:?$/i.test(fieldText(row.text).trim());
    if (explicitBasic) {
      dest = doc.basic;
      continue;
    }
    const name = category(row.text);
    const rank = name ? core.indexOf(name) : core.length;
    if (rank < highest) moved.add(row.text);
    highest = Math.max(highest, rank);
    if (!name) {
      const section = { heading: row, items: [] as Line[] };
      doc.additional.push(section);
      dest = section.items;
    } else {
      const section = fixed[rank]!;
      if (section.heading.virtual) section.heading = { ...row, text: name };
      else if (section.items.length)
        section.items.push({ kind: "blank", text: "", aside: "", raw: "" });
      dest = section.items;
    }
  }
  doc.experience.items = grouped(doc.experience.items);
  return { doc, moved: [...moved] };
}
export function template(doc: ResumeDocument, includeEmpty = false) {
  return doc.basic.concat(
    ...[
      doc.summary,
      doc.experience,
      doc.education,
      doc.skills,
      ...doc.additional,
    ]
      .filter((section) => includeEmpty || !section.heading.virtual)
      .map((s) => [s.heading, ...s.items]),
  );
}
export function materialized(lines: Line[]) {
  return lines.filter((row, i) => !row.virtual || groupEnd(lines, i) > i);
}
export function orderedText(body: string) {
  const { doc, moved } = resumeDocument(parseLines(storedSource(body)));
  return { text: formatLines(template(doc)), moved };
}

// Older versions can contain plain text from the raw editor. Require multiple
// unambiguous boundaries before projecting them as a document.
export function storedSource(body: string) {
  if (/^#{1,6}\s/m.test(body)) return body;
  const sections = new Set(body.split("\n").map(category).filter(Boolean));
  return sections.size >= 2 ? plainToMarkdown(body) : body;
}

// Plain pasted text has no ATX heading levels. Promote only known boundaries,
// leaving other rows intact. The original bytes stay in the existing file store.
export function plainToMarkdown(source: string) {
  if (/^#{1,6}\s|^---$|^===+$/m.test(source)) return source;
  const rows = source.replace(/\r\n?/g, "\n").split("\n");
  const first = rows.findIndex((row) => row.trim());
  if (!rows.some((r) => category(r))) return source;
  let section: Core | undefined;
  return rows
    .map((raw, i) => {
      const text = raw.trim(),
        key = category(text);
      if (
        key ||
        /^(?:basic information|projects|awards|certifications|publications|languages|interests|volunteering|patents|training):?$/i.test(
          text,
        )
      ) {
        section = key;
        return "## " + text.replace(/:$/, "");
      }
      if (i === first && text) return "# " + text.replace(/^name:\s*/i, "");
      if (
        section === "Experience" &&
        text.includes(" | ") &&
        !/^[-*•]/.test(text)
      )
        return "### " + text;
      return (
        raw.replace(/^\s*[•●▪]\s*/, "- ") +
        (section === "Education" && text ? "  " : "")
      );
    })
    .join("\n");
}

// Trust boundary for a future formatter. No provider, persistence or changes to
// the source document here. Accept only explicit, single-line field values.
export function fromAgentResume(input: unknown): ResumeDocument {
  function invalid(): never {
    throw new TypeError("Invalid résumé format (v1)");
  }
  function record(value: unknown, keys: string) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
    const names = keys.split(" ");
    if (
      Object.keys(value).length !== names.length ||
      names.some((k) => !Object.hasOwn(value, k))
    )
      invalid();
    return value as Record<string, unknown>;
  }
  function list(value: unknown): unknown[] {
    if (!Array.isArray(value) || value.length > 1000) invalid();
    return value;
  }
  function text(value: unknown, required = false) {
    if (
      typeof value !== "string" ||
      value !== value.trim() ||
      /[\u0000-\u001f\u200b]|^#|^[-*•] | \| /.test(value) ||
      (required && !value)
    )
      invalid();
    return value;
  }
  const strings = (value: unknown) => list(value).map((v) => text(v, true));
  const data = record(
    input,
    "version basic summary employers education skills additional unmatched",
  );
  if (data.version !== 1 || JSON.stringify(data).length > 200000) invalid();
  const info = record(data.basic, "name headline email phone location links");
  const rows = [
    "# " + text(info.name, true),
    text(info.headline),
    [text(info.email), text(info.phone), text(info.location), text(info.links)]
      .filter(Boolean)
      .join(" · "),
  ].filter(Boolean);
  rows.push(...strings(data.unmatched).map((s) => "- " + s));
  const add = (title: string, items: string[]) => {
    if (items.length) rows.push("## " + title, ...items);
  };
  add(core[0], strings(data.summary));
  const jobs: string[] = [];
  const companies = new Set<string>();
  for (const employer of list(data.employers)) {
    const e = record(employer, "company roles");
    const company = text(e.company, true);
    if (companies.has(company.toLowerCase()) || !list(e.roles).length)
      invalid();
    companies.add(company.toLowerCase());
    for (const item of list(e.roles)) {
      const r = record(item, "role team location start end achievements");
      const fields = {
        company,
        role: text(r.role, true),
        team: text(r.team),
        location: text(r.location),
        start: text(r.start),
        end: text(r.end),
        achievements: strings(r.achievements)
          .map((v) => "• " + v)
          .join("\n"),
      };
      const lines = writeJob(
        [{ kind: "entry", text: "", aside: "" }],
        0,
        fields,
      );
      const check = readJob(parseLines(formatLines(lines)), 0);
      for (const key of Object.keys(fields) as (keyof typeof fields)[])
        if (fields[key] !== (check[key] ?? "")) invalid();
      jobs.push(formatLines(lines));
    }
  }
  add(core[1], jobs);
  add(
    core[2],
    list(data.education).map((item) => {
      const e = record(item, "school degree");
      return (
        "### " +
        text(e.degree, true) +
        ", " +
        text(e.school, true).replaceAll(", ", ",\u00a0")
      );
    }),
  );
  add(
    core[3],
    strings(data.skills).map((v) => "- " + v),
  );
  const titles = new Set<string>();
  for (const item of list(data.additional)) {
    const section = record(item, "title items");
    const title = text(section.title, true);
    if (
      category(title) ||
      /^basic information$/i.test(title) ||
      titles.has(title.toLowerCase()) ||
      !list(section.items).length
    )
      invalid();
    titles.add(title.toLowerCase());
    add(
      title,
      strings(section.items).map((v) => "- " + v),
    );
  }
  const body = rows.join("\n");
  if (body.length > 100000) invalid();
  return resumeDocument(parseLines(body)).doc;
}
