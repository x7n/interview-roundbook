// The résumé page edits a version line by line. A version stays plain text (see resume.ts), so this reads it into
// lines, changes one, and writes it back. A line is read the way parseResume reads it, so the page and the PDF
// agree on what each line is, and a line nobody touched is written exactly as it was read. A line the editor added
// or a person emptied is a placeholder: it lives in the editor and is left out of the text until it holds something.

export type LineKind = "name" | "contact" | "section" | "entry" | "bullet" | "text" | "blank";

export interface Line {
  kind: LineKind;
  text: string;
  /** Dates or place after the " | " of a job line. */
  aside: string;
  /** The line as read, kept until it is edited. */
  raw?: string;
  virtual?: boolean;
}

const HEADINGS: LineKind[] = ["name", "section", "entry"];

/**
 * A draft marker, never saved. An untitled job or section that has text under it is written with this as its title, and
 * a plain-text line that starts with a heading, name or bullet mark is written with this in front. The first stays a
 * heading to the preview and the PDF, so its text stays with it; the second stays plain text. Both are read back
 * without it, so the draft still knows what needs fixing after the editor is closed and opened again.
 */
export const UNTITLED = "\u200b";
/** Only the one the editor puts first in a title or line; a zero-width space the person wrote elsewhere stays. */
const plain = (text: string): string => (text.startsWith(UNTITLED) ? text.slice(UNTITLED.length) : text);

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
    if (line.startsWith("### ")) {
      const [text = "", ...aside] = after(raw, 3).split(" | ");
      inHeader = false;
      return { kind: "entry", text: plain(text), aside: aside.join(" | "), raw };
    }
    if (line.startsWith("## ")) { inHeader = false; return { kind: "section", text: plain(after(raw, 2)), aside: "", raw }; }
    if (line.startsWith("# ")) { inHeader = true; return { kind: "name", text: plain(after(raw, 1)), aside: "", raw }; }
    if (line === "-" || /^[-•*] /.test(line)) { inHeader = false; return { kind: "bullet", text: after(raw, 1), aside: "", raw }; }
    return { kind: inHeader ? "contact" : "text", text: plain(raw.trimStart()), aside: "", raw };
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

export const isEmpty = (line: Line): boolean => line.kind !== "blank" && line.text.trim() === "" && line.aside.trim() === "";

const carries = (lines: Line[], heading: number): boolean =>
  lines.slice(heading + 1, groupEnd(lines, heading) + 1).some((line) => line.kind !== "blank" && !isEmpty(line));

/** Headings without a title that have text under them; dropping one would hand those lines to the group before it. */
export function unnamed(lines: Line[]): number[] {
  return lines.flatMap((line, index) => (HEADINGS.includes(line.kind) && isEmpty(line) && carries(lines, index) ? [index] : []));
}

/** Plain-text lines whose text starts with a mark that would read back as a name, heading or bullet. */
export function ambiguous(lines: Line[]): number[] {
  return lines.flatMap((line, index) => ((line.kind === "text" || line.kind === "contact") && line.text.trim() !== "" && !["text", "contact"].includes(parseLines(line.text)[0]!.kind) ? [index] : []));
}

/** The text of a draft. Placeholders are left out, and the draft markers are put where a line needs one. */
export function textOf(lines: Line[]): string {
  return formatLines(lines.flatMap((read, index) => {
    // A marker the person has made unneeded, by giving the line its title or text, is dropped; nothing else in the line is touched.
    const line = !isEmpty(read) && ambiguous([read]).length === 0 && read.raw !== undefined && read.kind !== "bullet"
      ? { ...read, raw: read.raw.replace(/^(\s*(?:#{1,3} |))\u200b/, "$1") }
      : read;
    const heading = HEADINGS.includes(line.kind) && isEmpty(line);
    if (!heading) {
      if (line.raw === undefined && isEmpty(line)) return [];
      return [line.raw === undefined && ambiguous([line]).length > 0 ? { ...line, text: UNTITLED + line.text } : line];
    }
    return carries(lines, index) ? [line.raw !== undefined ? line : { ...line, text: UNTITLED }] : [];
  }));
}

/** What a version is saved as: the draft without a title-less job or section that holds nothing, with the ends of its lines trimmed. */
export function cleaned(body: string): string {
  return textOf(parseLines(body)).split("\n").map((line) => line.trimEnd()).join("\n").trimEnd();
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

export function moveGroup(lines: Line[], index: number, direction: -1 | 1): Line[] {
  const kind = lines[index]?.kind;
  if (kind !== "section" && kind !== "entry") return lines;
  const sectionStart = kind === "entry" ? lines.findLastIndex((line, at) => at < index && line.kind === "section") : -1;
  const sectionEnd = kind === "entry" ? lines.findIndex((line, at) => at > index && (line.kind === "section" || line.kind === "name")) : -1;
  const peers = lines.flatMap((line, at) => line.kind === kind && (kind === "section" || (at > sectionStart && (sectionEnd < 0 || at < sectionEnd))) ? [at] : []);
  const at = peers.indexOf(index);
  const other = peers[at + direction];
  if (other === undefined) return lines;
  const first = Math.min(index, other);
  const second = Math.max(index, other);
  const firstEnd = groupEnd(lines, first) + 1;
  const secondEnd = groupEnd(lines, second) + 1;
  return [...lines.slice(0, first), ...lines.slice(second, secondEnd), ...lines.slice(firstEnd, second), ...lines.slice(first, firstEnd), ...lines.slice(secondEnd)];
}
