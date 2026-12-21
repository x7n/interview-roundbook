import { groupEnd, parseLines, textOf, type Line } from "./lines.ts";

export interface JobFields {
  role: string;
  company: string;
  team?: string;
  location: string;
  start: string;
  end: string;
  achievements: string;
}

const display = (line: Line): string => line.kind === "bullet" ? `• ${line.text}` : line.text;

export function normalizePastedAchievements(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/^\s*[-*•]\s+/, "• ")).join("\n");
}

export function splitTitle(title: string): [string, string] {
  const parts = title.split(/, /);
  if (parts.length < 2) return [title, ""];
  let split = parts.length - 1;
  while (split > 1 && /^(?:inc\.?|llc|ltd\.?|corp\.?|co\.?)$/i.test(parts[split]!.trim())) split--;
  return [parts.slice(0, split).join(", "), parts.slice(split).join(", ").replaceAll("\u00a0", " ")];
}

export function readJob(lines: Line[], index: number): JobFields {
  const line = lines[index];
  if (!line || line.kind !== "entry") throw new Error("Expected a job entry");
  const [role, company] = line.text.startsWith("Employer: ") ? ["",line.text.slice(10)] : splitTitle(line.text);
  const aside = line.aside.split(" | ");
  const team = aside[0]?.startsWith("Team: ") ? aside.shift()!.slice(6) : "";
  const dates = aside.pop() ?? "";
  const match = /^(.*?)\s*[–—]\s*(.*)$/.exec(dates);
  return {
    role, company, ...(team ? {team}:{}), location: dates.startsWith("Location: ") ? dates.slice(10) : aside.join(" | "),
    start: dates.startsWith("Location: ") ? "" : match ? match[1]! : dates, end: match ? match[2]! : "",
    achievements: lines.slice(index + 1, groupEnd(lines, index) + 1).map(display).join("\n"),
  };
}

export function writeJob(lines: Line[], index: number, fields: JobFields): Line[] {
  const original = readJob(lines, index);
  const head = lines[index]!;
  const titleChanged = fields.role !== original.role || fields.company !== original.company;
  const datesChanged = fields.team !== original.team || fields.location !== original.location || fields.start !== original.start || fields.end !== original.end;
  const title = !fields.role && fields.company ? "Employer: "+fields.company : [fields.role, fields.company.replaceAll(", ", ",\u00a0")].filter(Boolean).join(", ");
  const dates = fields.end ? `${fields.start}–${fields.end}` : fields.start;
  const aside = [fields.team && "Team: "+fields.team, fields.location && !dates ? "Location: "+fields.location : fields.location, dates].filter(Boolean).join(" | ");
  const header = titleChanged || datesChanged ? { ...head, text: titleChanged ? title : head.text, aside: datesChanged ? aside : head.aside, raw: undefined } : head;
  // Header edits must leave every body row and later assignment index intact.
  if(fields.achievements===original.achievements) return lines.map((line,i)=>i===index?header:line);
  const end = groupEnd(lines, index);
  const old = lines.slice(index + 1, end + 1);
  let from = 0;
  const body: Line[] = fields.achievements === "" ? [] : fields.achievements.split("\n").map((row) => {
    const found = old.findIndex((line, at) => at >= from && display(line) === row);
    if (found >= 0) { from = found + 1; return old[found]!; }
    const bullet = /^\s*(?:[•*\-]\s+(.*)|[•\-])$/.exec(row);
    if (bullet) return { kind: "bullet", text: bullet[1] ?? "", aside: "" };
    return row === "" ? { kind: "blank", text: "", aside: "", raw: "" } : { kind: "text", text: row, aside: "" };
  });
  return [...lines.slice(0, index), header, ...body, ...lines.slice(end + 1)];
}

export function updateJobText(body: string, index: number, fields: JobFields): string {
  return textOf(writeJob(parseLines(body), index, fields));
}
