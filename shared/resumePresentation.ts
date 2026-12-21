import { parseResume } from "./resume.ts";
import { splitTitle } from "./resumeJobs.ts";
import { resumeDocument, template, storedSource } from "./resumeSchema.ts";
import { parseLines, formatLine, type Line } from "./lines.ts";
import { skillCategory } from "./resumeCategories.ts";
import { fieldText } from "./resumeFields.ts";

const degree =
  /^(?:degree|bachelor|master|doctor|associate|diploma|certificate|b\.?\s?(?:sc|s|a|eng|tech)|m\.?\s?(?:sc|s|a|eng|ba|tech)|ph\.?d)\b/i;
const school =
  /\b(?:university|college|school|institute|academy|polytechnic)\b/i;
const suffix =
  /(?:^|[\s,|(;–—-]+)(?:(?:class of|graduated|expected)\s+)?(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+)?(?:19|20)\d\d\b.*$/i;
const clean = (s: string) => fieldText(s).trim();
const label = (s: string) => s.replace(/^(?:school|degree):\s*/i, "");

// Keep original raw rows for storage. Only an explicit field edit replaces a
// heading. Dates stay in its aside and all following notes stay in the draft.
export function editorRows(lines: Line[], includeEmpty = false) {
  lines = template(resumeDocument(lines).doc, includeEmpty);
  let education = false,
    skills = false,
    started = false;
  const result: Line[] = [];
  const normalized = lines.map((line) => {
    if (line.kind === "section" || line.kind === "name") {
      education =
        line.kind === "section" && /^education$/i.test(clean(line.text));
      skills = line.kind === "section" && skillCategory.test(clean(line.text));
      started = false;
      return line;
    }
    if (line.kind === "blank") return line;
    if (skills)
      return {
        ...line,
        kind: "bullet" as const,
        text: [line.text, line.aside].filter(Boolean).join(" | "),
        aside: "",
      };
    if (!education) return line;
    // Dates can also arrive as a bold heading in an older import.
    if (
      /^(?:19|20)\d{2}\b/.test(clean(line.text)) &&
      !school.test(line.text) &&
      !degree.test(line.text)
    )
      return { ...line, kind: "text" as const };
    const text = line.text.replace(suffix, "").trim();
    const info = clean(text);
    if (
      !info ||
      (line.kind !== "entry" &&
        !degree.test(info) &&
        !school.test(info) &&
        (started || !info.includes(", ")))
    )
      return line;
    started = true;
    let title = label(text);
    let aside = [
      line.text.slice(text.length).replace(/^[\s,|(–—-]+|\)$/g, ""),
      line.aside,
    ]
      .filter(Boolean)
      .join(" | ");
    const other = aside.split(" | ")[0] ?? "";
    if (
      !title.includes(", ") &&
      ((school.test(info) && degree.test(clean(other))) ||
        (degree.test(info) && school.test(clean(other))))
    ) {
      title += ", " + label(other);
      aside = aside.slice(other.length).replace(/^ \| /, "");
    }
    const split = title.indexOf(", ");
    if (
      split > 0 &&
      school.test(title.slice(0, split)) &&
      degree.test(clean(title.slice(split + 2)))
    )
      title = title.slice(split + 2) + ", " + title.slice(0, split);
    if (
      !title.startsWith("Employer: ") &&
      !title.includes(", ") &&
      school.test(info) &&
      !degree.test(info)
    )
      title = "Employer: " + title;
    return { ...line, kind: "entry" as const, text: title, aside };
  });
  // Selectable PDFs often have a school and degree on adjacent rows.
  // Combine only complementary rows. Keep both originals until edited.
  education = false;
  for (const row of normalized) {
    if (row.kind === "section" || row.kind === "name")
      education =
        row.kind === "section" && /^education$/i.test(clean(row.text));
    const prev = result.at(-1);
    if (
      education &&
      row.kind === "entry" &&
      prev?.kind === "entry" &&
      !prev.text.includes(", ") &&
      !row.text.includes(", ")
    ) {
      const pair = [prev, row];
      const institution = pair.find((l) => l.text.startsWith("Employer: "));
      const course = pair.find((l) => degree.test(clean(l.text)));
      if (institution && course && institution !== course) {
        result[result.length - 1] = {
          kind: "entry",
          text: course.text + ", " + institution.text.slice(10),
          aside: [prev.aside, row.aside].filter(Boolean).join(" | "),
          raw: formatLine(prev) + "\n" + formatLine(row),
        };
        continue;
      }
    }
    result.push(row);
  }
  return result;
}

// Shared by the sheet and both download formats. Originals, history and
// frozen submissions are never rewritten.
export function presentedResume(body: string) {
  let education = false,
    skills = false;
  return editorRows(parseLines(storedSource(body)))
    .flatMap((line) => {
      if (line.kind === "section" || line.kind === "name") {
        education =
          line.kind === "section" && /^education$/i.test(clean(line.text));
        skills =
          line.kind === "section" && skillCategory.test(clean(line.text));
        return [line.kind === "section" ? "## " + line.text : formatLine(line)];
      }
      if (education)
        return line.kind === "entry" && line.text
          ? ["### " + line.text.replace(/^Employer: /, "")]
          : [];
      if (skills && line.kind === "bullet")
        return line.text.trim() ? ["- " + line.text] : [];
      return [formatLine(line)];
    })
    .join("\n");
}

// Visual hierarchy shared by the browser and PDF. Markdown keeps the employer
// on each role so copying an assignment cannot detach it from its company.
export function resumeBlocks(body: string) {
  const blocks = parseResume(presentedResume(body));
  let work = false;
  const counts = new Map<string, number>();
  const entries = blocks.map((block) => {
    if (block.kind === "section") work = block.text === "Experience";
    if (!work || block.kind !== "entry") return;
    const [role, company] = splitTitle(block.text);
    if (!company) return;
    const key = fieldText(company).trim().toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return { role, company, key };
  });
  let last = "";
  return blocks.map((block, index) => {
    const entry = entries[index];
    if (block.kind === "section") last = "";
    if (
      block.kind !== "entry" ||
      !entry ||
      (!block.aside.startsWith("Team: ") && counts.get(entry.key) === 1)
    )
      return block;
    const first = last !== entry.key;
    last = entry.key;
    return {
      ...block,
      kind: "assignment" as const,
      text: entry.role,
      company: entry.company,
      first,
    };
  });
}
