import { groupEnd, type Line } from "./lines.ts";

const show = (line: Line): string => line.kind === "bullet" ? `• ${line.text}` : line.text;

export function readSectionText(lines: Line[], index: number): string {
  if (lines[index]?.kind !== "section") throw new Error("Expected a section");
  return lines.slice(index + 1, groupEnd(lines, index) + 1).map(show).join("\n");
}

export function writeSectionText(lines: Line[], index: number, value: string): Line[] {
  if (lines[index]?.kind !== "section") throw new Error("Expected a section");
  const end = groupEnd(lines, index);
  const old = lines.slice(index + 1, end + 1);
  if (old.some((line) => line.kind === "entry")) throw new Error("A section with entries cannot be edited as one text box");
  let from = 0;
  const content: Line[] = value === "" ? [] : value.split("\n").map((row) => {
    const found = old.findIndex((line, at) => at >= from && show(line) === row);
    if (found >= 0) { from = found + 1; return old[found]!; }
    const bullet = /^\s*[•*\-](?:\s+(.*)|\s*)$/.exec(row);
    if (bullet) return { kind: "bullet", text: bullet[1] ?? "", aside: "" };
    return row === "" ? { kind: "blank", text: "", aside: "", raw: "" } : { kind: "text", text: row, aside: "" };
  });
  return [...lines.slice(0, index + 1), ...content, ...lines.slice(end + 1)];
}
