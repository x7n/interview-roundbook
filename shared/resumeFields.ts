import { formatLine, parseLines, type Line } from "./lines.ts";

// Keep the source on each row. Selection, grouping and editing use visible text.
const marks = /(\*\*|__)([^\n]+?)\1/g;
export const fieldText = (value: string) => value.replace(marks, "$2");
function visible(row: Line): Line {
  const text = fieldText(row.text),
    aside = fieldText(row.aside);
  return text === row.text && aside === row.aside ? row : { ...row, text, aside, raw: formatLine(row) };
}
export const fieldLines = (body: string) => parseLines(body).map(visible);

// Map the edited range back to its decorated source. An edit to one field
// must not erase emphasis on the rest of the line.
function retain(original: string, value: string) {
  const old = fieldText(original);
  if (old === original || fieldText(value) !== value) return value;
  if (old === value) return original;
  let left = 0,
    right = 0;
  while (left < Math.min(old.length, value.length) && old[left] === value[left]) left++;
  while (right < Math.min(old.length, value.length) - left && old.at(-1 - right) === value.at(-1 - right)) right++;
  let result = "",
    from = 0,
    removed = 0;
  for (const m of original.matchAll(marks)) {
    const start = m.index - removed,
      end = start + m[2]!.length;
    removed += 4;
    const delta = value.length - old.length;
    const shift = start >= old.length - right;
    const a = shift ? start + delta : start;
    const b = end <= left ? end : end + delta;
    if (!(shift || end <= left || (start <= left && end >= old.length - right)) || a < from || b <= a) continue;
    result += value.slice(from, a) + m[1] + value.slice(a, b) + m[1];
    from = b;
  }
  return result + value.slice(from);
}
export function editFields(previous: Line[], next: Line[]) {
  return next.map((row, i) => {
    const old = previous[i];
    if (row.raw !== undefined) return visible(row);
    if (old?.raw && (old.kind === row.kind || old.text === row.text) && fieldText(old.raw) !== old.raw) {
      const original = parseLines(old.raw)[0]!;
      const text = retain(original.text, row.text),
        aside = retain(original.aside, row.aside);
      if (text !== row.text || aside !== row.aside) return visible({ ...row, text, aside });
    }
    return visible(row);
  });
}
