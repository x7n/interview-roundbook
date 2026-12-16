// The résumé page edits a version line by line. A version stays plain text (see resume.ts), so this reads it into
// lines, changes one, and writes it back; a line nobody touched is written exactly as it was read, until it is saved, when the ends of lines are trimmed.

export type LineKind = "name" | "contact" | "section" | "entry" | "bullet" | "text" | "blank";

export interface Line {
  kind: LineKind;
  text: string;
  /** Dates or place after the " | " of a job line. */
  aside: string;
  /** The line as read, kept until it is edited. */
  raw?: string;
}

/**
 * Text is read without trimming its end, so a space typed at the end of a box is still there on the next draw.
 * Only a line's first marker and the one space after it are dropped.
 */
const after = (line: string, mark: number): string => line.trimStart().slice(mark).replace(/^ /, "");

export function parseLines(body: string): Line[] {
  let inHeader = false;
  return body.replace(/\r\n?/g, "\n").split("\n").map((raw): Line => {
    const line = raw.trim();
    if (line === "") return { kind: "blank", text: "", aside: "", raw };
    // Not startsWith("### "): the empty job line the editor writes while a title is still being typed is "###".
    if (/^###(\s|$)/.test(line)) {
      const [text = "", ...aside] = after(raw, 3).split(" | ");
      inHeader = false;
      return { kind: "entry", text, aside: aside.join(" | "), raw };
    }
    if (/^##(\s|$)/.test(line)) { inHeader = false; return { kind: "section", text: after(raw, 2), aside: "", raw }; }
    if (/^#(\s|$)/.test(line)) { inHeader = true; return { kind: "name", text: after(raw, 1), aside: "", raw }; }
    if (line === "-" || /^[-•*] /.test(line)) { inHeader = false; return { kind: "bullet", text: after(raw, 1), aside: "", raw }; }
    return { kind: inHeader ? "contact" : "text", text: raw.trimStart(), aside: "", raw };
  });
}

export function formatLine(line: Line): string {
  if (line.raw !== undefined) return line.raw;
  switch (line.kind) {
    case "name": return `# ${line.text}`;
    case "section": return `## ${line.text}`;
    case "entry": return `### ${line.text}${line.aside ? ` | ${line.aside}` : ""}`;
    case "bullet": return `- ${line.text}`;
    default: return line.text;
  }
}

export const formatLines = (lines: Line[]): string => lines.map(formatLine).join("\n");

const isEmpty = (line: Line): boolean => line.kind !== "blank" && line.text.trim() === "" && line.aside.trim() === "";

/** What a draft saves as: lines a person added and never filled in are left out. */
export function cleaned(body: string): string {
  return formatLines(parseLines(body).filter((line) => !isEmpty(line))).split("\n").map((line) => line.trimEnd()).join("\n").trimEnd();
}

export function replaceLine(lines: Line[], index: number, change: Partial<Pick<Line, "text" | "aside">>): Line[] {
  return lines.map((line, at) => (at === index ? { ...line, ...change, raw: undefined } : line));
}

export function insertAfter(lines: Line[], index: number, added: Line[]): Line[] {
  return [...lines.slice(0, index + 1), ...added, ...lines.slice(index + 1)];
}

export function removeLines(lines: Line[], from: number, count = 1): Line[] {
  return [...lines.slice(0, from), ...lines.slice(from + count)];
}

/** The last line, before any blank ones, that belongs to the job or section starting at `index`. */
export function groupEnd(lines: Line[], index: number): number {
  const stops: LineKind[] = lines[index]?.kind === "entry" ? ["entry", "section", "name"] : lines[index]?.kind === "section" ? ["section", "name"] : ["name"];
  let end = index;
  for (let at = index + 1; at < lines.length && !stops.includes(lines[at]!.kind); at++) if (lines[at]!.kind !== "blank") end = at;
  return end;
}

export const blankLine = (kind: LineKind): Line => ({ kind, text: "", aside: "" });
