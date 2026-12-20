import { moveGroup, parseLines, textOf, type Line } from "./lines.ts";

function rank(line: Line): number {
  const name = line.text.toLowerCase();
  if (name === "summary" || name === "profile") return 0;
  if (/experience|employment|work history/.test(name)) return 1;
  if (/education/.test(name)) return 2;
  if (/skills/.test(name)) return 3;
  return 4;
}

export function orderImportedSections(body: string): { text: string; moved: string[] } {
  let lines = parseLines(body);
  const moved = new Set<string>();
  for (;;) {
    const headings = lines.flatMap((line, index) => line.kind === "section" ? [index] : []);
    const outOfOrder = headings.findIndex((index, at) => at > 0 && rank(lines[headings[at - 1]!]!) > rank(lines[index]!));
    if (outOfOrder < 0) break;
    const index = headings[outOfOrder]!;
    moved.add(lines[index]!.text);
    lines = moveGroup(lines, index, -1);
  }
  return { text: textOf(lines), moved: [...moved] };
}
