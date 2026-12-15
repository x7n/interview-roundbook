// A résumé is kept as plain text with a few marks, so any version can be read,
// compared and quoted without a special editor:
//   # Name        ## Section        ### Title, Company | 2021–2024        - bullet        **bold**

export type ResumeBlock =
  | { kind: "name" | "contact" | "section" | "bullet" | "text"; text: string }
  | { kind: "entry"; text: string; aside: string };

export const BLANK_RESUME = `# Your name
email · phone · city · link

## Summary

## Experience
### Title, Company | Start–End
- 

## Projects

## Skills

## Education
`;

export function parseResume(body: string): ResumeBlock[] {
  const blocks: ResumeBlock[] = [];
  let inHeader = false;
  for (const raw of body.split("\n")) {
    const line = raw.trim();
    if (line === "" || line === "-") continue;
    if (line.startsWith("### ")) {
      const [text = "", ...aside] = line.slice(4).split(" | ");
      blocks.push({ kind: "entry", text: text.trim(), aside: aside.join(" | ").trim() });
      inHeader = false;
    } else if (line.startsWith("## ")) {
      blocks.push({ kind: "section", text: line.slice(3).trim() });
      inHeader = false;
    } else if (line.startsWith("# ")) {
      blocks.push({ kind: "name", text: line.slice(2).trim() });
      inHeader = true;
    } else if (/^[-•*] /.test(line)) {
      blocks.push({ kind: "bullet", text: line.slice(2).trim() });
      inHeader = false;
    } else {
      blocks.push({ kind: inHeader ? "contact" : "text", text: line });
    }
  }
  return blocks;
}

export function boldRuns(text: string): { text: string; bold: boolean }[] {
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((part, index) => ({ text: part, bold: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}

export interface MarkdownResume {
  text: string;
  /** Plain sentences about what the conversion set aside, shown beside the text to check. */
  notes: string[];
}

const BOLD_OPEN = "";
const BOLD_CLOSE = "";
const KEPT = (index: number) => `${index}`;
const KEPT_PATTERN = /(\d+)/g;
const NOT_WORD = String.raw`(?<![\p{L}\p{N}])`;
const NOT_WORD_AFTER = String.raw`(?![\p{L}\p{N}])`;

interface Counts {
  images: number;
  tables: number;
  deepHeadings: number;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", middot: "·", bull: "•" };

function address(label: string, url: string): string {
  const shown = url.replace(/^(mailto|tel):/i, "");
  if (shown.startsWith("#") || label === shown || label === url) return label;
  return `${label} (${shown})`;
}

/** Marks that the résumé format has no use for are dropped; what carries meaning (bold, links, images' alt text) is kept as text. */
function inline(source: string, refs: Map<string, string>, counts: Counts): string {
  const kept: string[] = [];
  const keep = (text: string) => KEPT(kept.push(text) - 1);
  let text = source
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>&])/g, (_, char: string) => keep(char))
    .replace(/`+([^`]+?)`+/g, (_, code: string) => keep(code.trim()))
    .replace(/!\[([^\]]*)\](?:\([^)]*\)|\[[^\]]*\])/g, (_, alt: string) => {
      counts.images += 1;
      return alt;
    })
    .replace(/\[([^\]]+)\]\(\s*<?([^)\s>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g, (_, label: string, url: string) => (url ? address(label, url) : label))
    .replace(/\[([^\]]+)\]\[([^\]]*)\]/g, (_, label: string, ref: string) => {
      const url = refs.get((ref || label).toLowerCase());
      return url ? address(label, url) : label;
    })
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]+|[^>\s@]+@[^>\s]+)>/g, (_, inner: string) => inner.replace(/^mailto:/i, ""))
    .replace(/<\/?[A-Za-z][^>]*>/g, "");
  text = text
    .replace(/(\*\*\*|___)(?=\S)(.+?)(?<=\S)\1/g, `${BOLD_OPEN}$2${BOLD_CLOSE}`)
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, `${BOLD_OPEN}$1${BOLD_CLOSE}`)
    .replace(new RegExp(`${NOT_WORD}__(?=\\S)(.+?)(?<=\\S)__${NOT_WORD_AFTER}`, "gu"), `${BOLD_OPEN}$1${BOLD_CLOSE}`)
    .replace(/(?<![*\w])\*(?=[^\s*])([^*]+?)(?<=[^\s*])\*(?!\*)/g, "$1")
    .replace(new RegExp(`${NOT_WORD}_(?=[^\\s_])([^_]+?)(?<=[^\\s_])_${NOT_WORD_AFTER}`, "gu"), "$1")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name[0] === "#") {
        const code = name[1]!.toLowerCase() === "x" ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    });
  return text
    .replace(KEPT_PATTERN, (_, index: string) => kept[Number(index)]!)
    .replaceAll(BOLD_OPEN, "**")
    .replaceAll(BOLD_CLOSE, "**")
    .replace(/[   \t]/g, " ")
    .replace(/[​-‍⁠﻿]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

const FRONT_NAME = /^(name|full[ _-]?name)$/i;
const FRONT_LINE = /^(title|headline|role|position|label|tagline)$/i;
const FRONT_CONTACT: [RegExp, number][] = [
  [/^e-?mail$/i, 0], [/^(phone|tel|telephone|mobile)$/i, 1], [/^(location|city|address|based)$/i, 2],
  [/^(url|website|web|site|portfolio|linkedin|github|gitlab|twitter|mastodon|blog)$/i, 3],
];

function frontMatter(lines: string[]): { name: string; headline: string; contact: string[]; rest: string[] } {
  const none = { name: "", headline: "", contact: [], rest: lines };
  if (lines[0]?.trim() !== "---") return none;
  const close = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (close < 0) return none;
  let name = "";
  let headline = "";
  const contact: { order: number; text: string }[] = [];
  for (const line of lines.slice(1, close)) {
    const pair = /^([A-Za-z][\w -]*?)\s*:\s*(.+?)\s*$/.exec(line);
    if (!pair) continue;
    const value = pair[2]!.replace(/^(["'])(.*)\1$/, "$2").replace(/^\[(.*)\]$/, "$1").trim();
    if (!value) continue;
    if (FRONT_NAME.test(pair[1]!)) name = value;
    else if (FRONT_LINE.test(pair[1]!)) headline = value;
    else {
      const order = FRONT_CONTACT.find(([pattern]) => pattern.test(pair[1]!))?.[1];
      if (order !== undefined) contact.push({ order, text: value });
    }
  }
  contact.sort((a, b) => a.order - b.order);
  return { name, headline, contact: contact.map((item) => item.text), rest: lines.slice(close + 1) };
}

const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const SETEXT = /^ {0,3}(=+|-+)\s*$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(.*)$/;
const ATX = /^ {0,3}(#{1,6})(?:\s+(.*?))?(?:\s+#+)?\s*$/;
const FENCE = /^\s*(```|~~~)/;

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
}

/**
 * Converts a Markdown résumé into the app's own format. It reads the common
 * shapes of a résumé, not all of Markdown, and never fetches an image.
 */
export function markdownToResume(markdown: string): MarkdownResume {
  const counts: Counts = { images: 0, tables: 0, deepHeadings: 0 };
  const source = markdown.replace(/^﻿/, "").replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  const front = frontMatter(source.split("\n"));
  const refs = new Map<string, string>();
  const lines = front.rest.filter((line) => {
    const definition = /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*$/.exec(line);
    if (definition) refs.set(definition[1]!.toLowerCase(), definition[2]!);
    return !definition;
  });

  const out: string[] = [];
  let name = front.name;
  let header = false;
  let paragraph: { text: string; hard: boolean }[] = [];
  let bullet: string | null = null;
  const convert = (text: string) => inline(text, refs, counts);

  if (name) {
    out.push(`# ${convert(name)}`);
    header = true;
    if (front.headline) out.push(convert(front.headline));
    if (front.contact.length > 0) out.push(front.contact.map(convert).join(" · "));
  }

  const flushBullet = () => {
    if (bullet) out.push(`- ${bullet}`);
    bullet = null;
  };
  const flushParagraph = () => {
    if (header) {
      // Contact details sit one per line under the name, so a line is never joined to the next.
      for (const line of paragraph) out.push(line.text);
    } else {
      let current = "";
      for (const line of paragraph) {
        current = current ? `${current} ${line.text}` : line.text;
        if (line.hard) {
          out.push(current);
          current = "";
        }
      }
      if (current) out.push(current);
    }
    paragraph = [];
  };
  const flush = () => {
    flushParagraph();
    flushBullet();
  };

  const heading = (level: number, raw: string) => {
    flush();
    const text = convert(raw).replaceAll("**", "");
    if (!text) return;
    if (level === 1 && !name) {
      name = text;
      out.push(`# ${text}`);
      header = true;
      return;
    }
    if (level === 1 && text.toLowerCase() === name.toLowerCase()) return;
    header = false;
    if (level <= 2) out.push("", `## ${text}`);
    else if (level === 3) out.push(`### ${text}`);
    else {
      counts.deepHeadings += 1;
      out.push(`**${text}**`);
    }
  };

  let fence: string | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const original = lines[index]!;
    const marker = FENCE.exec(original)?.[1];
    if (fence) {
      if (marker === fence) fence = null;
      else if (original.trim()) out.push(original.trim());
      continue;
    }
    if (marker) {
      flush();
      fence = marker;
      continue;
    }
    const line = original.replace(/^(?:\s*>)+ ?/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      heading(atx[1]!.length, atx[2] ?? "");
      continue;
    }
    if (paragraph.length === 0 && bullet === null) {
      const underline = SETEXT.exec(lines[index + 1] ?? "")?.[1];
      if (underline && !RULE.test(line) && !LIST_ITEM.test(line) && !line.includes("|")) {
        heading(underline[0] === "=" ? 1 : 2, line.trim());
        index += 1;
        continue;
      }
    }
    if (RULE.test(line)) {
      flush();
      continue;
    }
    if (line.includes("|") && TABLE_DIVIDER.test(lines[index + 1] ?? "") && /[|:]/.test(lines[index + 1]!)) {
      flush();
      counts.tables += 1;
      index += 2;
      for (; index < lines.length && lines[index]!.includes("|") && lines[index]!.trim(); index += 1) {
        const row = cells(lines[index]!).map(convert).filter(Boolean);
        if (row.length === 2) out.push(`- ${row[0]}: ${row[1]}`);
        else if (row.length > 0) out.push(`- ${row.join(" · ")}`);
      }
      index -= 1;
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) flush();
    const [first = "", ...breaks] = (item ? item[1]!.replace(/^\[[ xX]\]\s+/, "") : line).split(/<br\s*\/?>/i);
    const pieces = [first, ...breaks];
    pieces.forEach((piece, at) => {
      const text = convert(piece);
      const hard = at < pieces.length - 1 || / {2}$|\\$/.test(piece);
      if (item && at === 0) bullet = text || null;
      else if (text && bullet !== null) bullet += ` ${text}`;
      else if (text) paragraph.push({ text: text.replace(/\\$/, "").trim(), hard });
      if (hard && bullet !== null) flushBullet();
    });
  }
  flush();

  const text = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const notes: string[] = [];
  if (text && !name) notes.push("No name was found. Add a line such as “# Your name” at the top.");
  if (counts.images > 0) notes.push(`${counts.images === 1 ? "An image was" : `${counts.images} images were`} replaced by its alt text. No image was fetched.`);
  if (counts.tables > 0) notes.push(`${counts.tables === 1 ? "A table was" : `${counts.tables} tables were`} turned into bullets, and its heading row was dropped.`);
  if (counts.deepHeadings > 0) notes.push("Headings below the third level became bold lines.");
  return { text, notes };
}
