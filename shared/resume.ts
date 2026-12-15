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

/** Replaces each code span, found by one left-to-right scan, since a run of backticks must not be retried from every position. */
function codeSpans(text: string, replace: (code: string) => string): string {
  let result = "";
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf("`", at);
    if (open < 0) break;
    let end = open;
    while (text[end] === "`") end += 1;
    const length = end - open;
    let close = text.indexOf("`", end);
    while (close >= 0) {
      if (close - end > 250) {
        close = -1;
        break;
      }
      let stop = close;
      while (text[stop] === "`") stop += 1;
      if (stop - close === length) break;
      close = text.indexOf("`", stop);
    }
    if (close < 0) {
      result += text.slice(at, end);
      at = end;
      continue;
    }
    result += text.slice(at, open) + replace(text.slice(end, close));
    at = close + length;
  }
  return result + text.slice(at);
}

/** Marks that the résumé format has no use for are dropped; what carries meaning (bold, links, images' alt text) is kept as text. */
function inline(source: string, refs: Map<string, string>, counts: Counts): string {
  const kept: string[] = [];
  const keep = (text: string) => KEPT(kept.push(text) - 1);
  let text = codeSpans(source.replace(/\\([\\`*_{}[\]()#+\-.!|~<>&])/g, (_, char: string) => keep(char)), (code) => keep(code.trim()));
  // A line without a closing bracket has no link or image, and skipping the patterns keeps a run of brackets cheap.
  if (text.includes("]")) {
    text = text
      .replace(/!\[([^\]]{0,250})\](?:\((?:[^()]|\([^()]*\))*\)|\[[^\]]{0,250}\])?/g, (_, alt: string) => {
        counts.images += 1;
        return alt;
      })
      .replace(/\[([^\]]{1,250})\]\(\s{0,100}<?((?:[^()\s>]|\([^()\s]*\))*)>?(?:\s{1,100}(?:"[^"]{0,250}"|'[^']{0,250}'))?\s{0,100}\)/g, (_, label: string, url: string) => (url ? address(label, url) : label))
      .replace(/\[([^\]]{1,250})\]\[([^\]]{0,250})\]/g, (_, label: string, ref: string) => {
        const url = refs.get((ref || label).toLowerCase());
        return url ? address(label, url) : label;
      });
  }
  text = text
    .replace(/<((?:https?:\/\/|mailto:)[^>\s]{1,800}|[^>\s@]{1,200}@[^>\s]{1,200})>/g, (_, inner: string) => inner.replace(/^mailto:/i, ""))
    .replace(/<\/?[A-Za-z][^>]{0,250}>/g, "");
  text = text
    .replace(/(\*\*\*|___)(?=\S)(.{1,250}?)(?<=\S)\1/g, `${BOLD_OPEN}$2${BOLD_CLOSE}`)
    .replace(/\*\*(?=\S)(.{1,250}?)(?<=\S)\*\*/g, `${BOLD_OPEN}$1${BOLD_CLOSE}`)
    .replace(new RegExp(`${NOT_WORD}__(?=\\S)(.{1,250}?)(?<=\\S)__${NOT_WORD_AFTER}`, "gu"), `${BOLD_OPEN}$1${BOLD_CLOSE}`)
    .replace(/(?<![*\w])\*(?=[^\s*])([^*]{1,250}?)(?<=[^\s*])\*(?!\*)/g, "$1")
    .replace(new RegExp(`${NOT_WORD}_(?=[^\\s_])([^_]{1,250}?)(?<=[^\\s_])_${NOT_WORD_AFTER}`, "gu"), "$1")
    .replace(/~~(?=\S)(.{1,250}?)(?<=\S)~~/g, "$1")
    .replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|[a-z]{1,10});/gi, (whole, name: string) => {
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
    .replace(/[\u200b-\u200d\u2060\uFEFF]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

const FRONT_NAME = /^(name|full[ _-]?name)$/i;
const FRONT_LINE = /^(title|headline|role|position|label|tagline)$/i;
const FRONT_CONTACT: [RegExp, number][] = [
  [/^e-?mail$/i, 0], [/^(phone|tel|telephone|mobile)$/i, 1], [/^(location|city|address|based)$/i, 2],
  [/^(url|website|web|site|portfolio|linkedin|github|gitlab|twitter|mastodon|blog)$/i, 3],
];

/**
 * Between two rules, metadata is a mapping: keys with values, indented continuations, and list items only under a
 * key that has no value of its own. Headings, bullets and a labeled line such as "Email: …" in a résumé body fail this.
 */
function isMapping(lines: string[]): boolean {
  let keys = 0;
  let listOpen = false;
  for (const line of lines) {
    if (!line.trim() || /^\s/.test(line)) continue;
    const key = /^[A-Za-z_][\w -]{0,40}:(?:\s+(\S.*)?)?$/.exec(line);
    if (key) {
      keys += 1;
      listOpen = !key[1];
    } else if (!(/^-\s/.test(line) && listOpen)) return false;
  }
  return keys > 0;
}

function frontMatter(lines: string[]): { name: string; headline: string; contact: string[]; rest: string[] } {
  const none = { name: "", headline: "", contact: [], rest: lines };
  if (lines[0]?.trim() !== "---") return none;
  const close = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (close < 0 || !isMapping(lines.slice(1, close))) return none;
  let name = "";
  let headline = "";
  const contact: { order: number; text: string }[] = [];
  for (const line of lines.slice(1, close)) {
    const pair = line.length > 400 ? null : /^([A-Za-z][\w -]{0,40}?)\s*:\s*(.+?)\s*$/.exec(line);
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
interface Fence { mark: string; length: number }

/** A fence opens with three or more of one mark, and a backtick fence's own line holds no other backtick. */
function opensFence(line: string): Fence | null {
  const found = /^\s*(`{3,}|~{3,})/.exec(line);
  if (!found || (found[1]![0] === "`" && line.includes("`", found[0].length))) return null;
  return { mark: found[1]![0]!, length: found[1]!.length };
}

/** Only a line of at least as many of the same mark, with nothing after it, closes the fence. */
function closesFence(line: string, fence: Fence): boolean {
  const found = /^\s*(`{3,}|~{3,})\s*$/.exec(line);
  return !!found && found[1]![0] === fence.mark && found[1]!.length >= fence.length;
}
const DEFINITION = /^ {0,3}\[([^\]]{1,250})\]:\s*<?(\S{1,800}?)>?(?:\s+(?:"[^"]{0,250}"|'[^']{0,250}'))?\s*$/;
// Inline patterns look at most this far for a closing mark, so a long line cannot make them rescan it again and again.
const SPAN = 250;
const BREAK = "";

/** The marks that make a line a rule, divider or definition are short, so a longer line is never one. */
const small = (pattern: RegExp, line: string | undefined): boolean => line !== undefined && line.length <= SPAN && pattern.test(line);

function atxHeading(line: string): { level: number; text: string } | null {
  const mark = /^ {0,3}(#{1,6})(?=\s|$)/.exec(line);
  if (!mark) return null;
  let text = line.slice(mark[0].length).trim();
  const closing = /(?:^|\s)#+$/.exec(text);
  if (closing) text = text.slice(0, closing.index).trim();
  return { level: mark[1]!.length, text };
}

/** Whether a line starts a block of its own, which ends a table above it. */
const startsBlock = (line: string): boolean => !line.trim() || atxHeading(line) !== null || opensFence(line) !== null || LIST_ITEM.test(line) || small(RULE, line);

/**
 * Removes HTML comments, which may span lines, but not text inside a code span
 * or a fenced block. Everything after this reads the same cleaned lines.
 */
function cleanLines(lines: string[]): string[] {
  const token = /`[^`]{0,250}`|<!--/g;
  let open = false;
  let fence: Fence | null = null;
  return lines.map((line) => {
    if (fence) {
      if (closesFence(line, fence)) fence = null;
      return line;
    }
    if (!open) {
      fence = opensFence(line);
      if (fence) return line;
    }
    let result = "";
    let at = 0;
    while (at < line.length) {
      if (open) {
        const end = line.indexOf("-->", at);
        if (end < 0) return result;
        at = end + 3;
        open = false;
        continue;
      }
      token.lastIndex = at;
      const next = token.exec(line);
      if (!next) return result + line.slice(at);
      result += line.slice(at, next.index);
      at = next.index + next[0].length;
      if (next[0] === "<!--") open = true;
      else result += next[0];
    }
    return result;
  });
}

/** Strips block-quote marks by scanning, since a pattern for any number of them overflows the stack on a line of thousands. */
function unquote(line: string): string {
  let end = 0;
  for (let at = 0; at < line.length; at += 1) {
    if (line[at] === ">") end = at + 1;
    else if (line[at] !== " " && line[at] !== "\t") break;
  }
  return line.slice(line[end] === " " ? end + 1 : end);
}

function cells(row: string): string[] {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((cell) => cell.trim());
}

/**
 * Converts a Markdown résumé into the app's own format. It reads the common
 * shapes of a résumé, not all of Markdown, and never fetches an image.
 */
export function markdownToResume(markdown: string): MarkdownResume {
  const counts: Counts = { images: 0, tables: 0, deepHeadings: 0 };
  const source = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const front = frontMatter(source.split("\n"));
  const lines = cleanLines(front.rest);
  const refs = new Map<string, string>();
  let fenced: Fence | null = null;
  for (const line of lines) {
    if (fenced) {
      if (closesFence(line, fenced)) fenced = null;
    } else if ((fenced = opensFence(line))) {
      continue;
    } else {
      const definition = line.length <= SPAN * 3 ? DEFINITION.exec(line) : null;
      if (definition) refs.set(definition[1]!.toLowerCase(), definition[2]!);
    }
  }

  const out: string[] = [];
  let name = front.name;
  let header = false;
  let paragraph: { text: string; hard: boolean }[] = [];
  let bullet: string | null = null;
  const convert = (text: string) => inline(text, refs, counts);

  // The front matter's title and contact fields go under the name, wherever the name came from.
  let pending = [front.headline, front.contact.join(" · ")].map(convert).filter(Boolean);
  const emitName = (text: string) => {
    out.push(`# ${text}`, ...pending);
    pending = [];
    header = true;
  };
  if (name) emitName(convert(name));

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
      emitName(text);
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

  let fence: Fence | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const original = lines[index]!;
    if (fence) {
      if (closesFence(original, fence)) fence = null;
      else if (original.trim()) out.push(original.trim());
      continue;
    }
    fence = opensFence(original);
    if (fence) {
      flush();
      continue;
    }
    if (original.length <= SPAN * 3 && DEFINITION.test(original)) continue;
    const line = unquote(original);
    if (!line.trim()) {
      flush();
      continue;
    }
    const atx = atxHeading(line);
    if (atx) {
      heading(atx.level, atx.text);
      continue;
    }
    if (paragraph.length === 0 && bullet === null) {
      const underline = small(SETEXT, lines[index + 1]) ? SETEXT.exec(lines[index + 1]!)![1] : undefined;
      if (underline && !small(RULE, line) && !LIST_ITEM.test(line) && !line.includes("|")) {
        heading(underline[0] === "=" ? 1 : 2, line.trim());
        index += 1;
        continue;
      }
    }
    if (small(RULE, line)) {
      flush();
      continue;
    }
    if (line.includes("|") && small(TABLE_DIVIDER, lines[index + 1]) && /[|:]/.test(lines[index + 1]!)) {
      flush();
      counts.tables += 1;
      index += 2;
      for (; index < lines.length && lines[index]!.includes("|") && !startsBlock(lines[index]!); index += 1) {
        const row = cells(lines[index]!).map(convert).filter(Boolean);
        if (row.length === 2) out.push(`- ${row[0]}: ${row[1]}`);
        else if (row.length > 0) out.push(`- ${row.join(" · ")}`);
      }
      index -= 1;
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item) flush();
    const [first = "", ...breaks] = (item ? item[1]!.replace(/^\[[ xX]\]\s+/, "") : line)
      .replace(/`[^`]{0,250}`|<br\s*\/?>/gi, (found) => (found.startsWith("`") ? found : BREAK))
      .split(BREAK);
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
  // No name anywhere: the front matter's lines still lead the text.
  out.unshift(...pending);

  const text = out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const notes: string[] = [];
  if (text && !name) notes.push("No name was found. Add a line such as “# Your name” at the top.");
  if (counts.images > 0) notes.push(`${counts.images === 1 ? "An image was" : `${counts.images} images were`} replaced by its alt text. No image was fetched.`);
  if (counts.tables > 0) notes.push(`${counts.tables === 1 ? "A table was" : `${counts.tables} tables were`} turned into bullets, and its heading row was dropped.`);
  if (counts.deepHeadings > 0) notes.push("Headings below the third level became bold lines.");
  return { text, notes };
}
