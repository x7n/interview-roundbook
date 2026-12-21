import { repairAssignments, isJobTitle, workPeriod } from "./resumeAssignments.ts";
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

## Education

## Skills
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
  return text.replace(/__(.+?)__/g,"**$1**")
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
  /** Characters that reference definitions have added to the draft, which the file itself does not contain. */
  expanded: number;
}

/** A file the converter refuses, with a message fit to show. */
export class MarkdownRefused extends Error {}

// A reference can be used again and again, so the draft it expands to is capped well above any real résumé.
const EXPANSION_LIMIT = 1_000_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", middot: "·", bull: "•" };

function address(label: string, url: string): string {
  const shown = url.replace(/^(mailto|tel):/i, "");
  if (shown.startsWith("#") || label === shown || label === url) return label;
  return `${label} (${shown})`;
}

/** The next backtick at or after `from` that is not escaped by a backslash. */
function nextBacktick(text: string, from: number): number {
  for (let at = text.indexOf("`", from); at >= 0; at = text.indexOf("`", at + 1)) {
    let slashes = 0;
    while (at - 1 - slashes >= 0 && text[at - 1 - slashes] === "\\") slashes += 1;
    if (slashes % 2 === 0) return at;
  }
  return -1;
}

/** The next `ch` within `max` characters after `from`, so a delimiter that never comes costs a bounded look, not the rest of the line. */
function within(text: string, ch: string, from: number, max: number): number {
  const found = text.slice(from, from + max).indexOf(ch);
  return found < 0 ? -1 : from + found;
}

/**
 * Where the code span opened at `open` ends (after its closing run), or -1 when no run of the same length closes it
 * within SPAN characters after the opening run. One search window serves the whole lookup: it limits how far the search looks, not the length of the runs it reads.
 */
function spanEnd(text: string, open: number): number {
  let end = open;
  while (text[end] === "`") end += 1;
  const length = end - open;
  const limit = end + SPAN;
  let close = within(text, "`", end, limit - end + 1);
  while (close >= 0) {
    let stop = close;
    while (text[stop] === "`") stop += 1;
    if (stop - close === length) return close + length;
    close = stop > limit ? -1 : within(text, "`", stop, limit - stop + 1);
  }
  return -1;
}

/**
 * Walks a line once, handing each code span (with its backticks) to `visit` as code and the text between spans as
 * not code, so comments, line breaks and escapes all agree on where code is. A span closes on a run of the same
 * length within SPAN characters; a run with no closing run is plain text.
 */
function eachSegment(text: string, visit: (segment: string, code: boolean) => string): string {
  let result = "";
  let at = 0;
  let scan = 0;
  for (let open = nextBacktick(text, scan); open >= 0; open = nextBacktick(text, scan)) {
    const close = spanEnd(text, open);
    if (close < 0) {
      scan = open;
      while (text[scan] === "`") scan += 1;
      continue;
    }
    result += visit(text.slice(at, open), false) + visit(text.slice(open, close), true);
    at = scan = close;
  }
  return result + visit(text.slice(at), false);
}

/** Replaces each code span with `replace(its text)`. */
function codeSpans(text: string, replace: (code: string) => string): string {
  return eachSegment(text, (segment, code) => {
    if (!code) return segment;
    let ticks = 0;
    while (segment[ticks] === "`") ticks += 1;
    return replace(segment.slice(ticks, segment.length - ticks));
  });
}

/**
 * Finds the end of a link or image address that starts after its "(", by one scan. A link address stops at white
 * space (a quoted title may follow); an image address may hold spaces. Returns the position after the closing
 * parenthesis, or the position where the scan gave up as a negative number.
 */
function addressEnd(text: string, from: number, image: boolean): { end: number; url: string } | number {
  let at = from;
  let url = "";
  if (!image) while (at - from < 100 && /\s/.test(text[at] ?? "x")) at += 1;
  if (!image && text[at] === "<") {
    const close = within(text, ">", at + 1, 1000);
    if (close < 0) return -at;
    url = text.slice(at + 1, close);
    at = close + 1;
  } else {
    const start = at;
    let depth = 0;
    for (; at < text.length; at += 1) {
      const char = text[at]!;
      if (char === "(") depth += 1;
      else if (char === ")") {
        if (depth === 0) return { end: at + 1, url: image ? "" : text.slice(start, at) };
        depth -= 1;
      } else if (!image && /\s/.test(char)) break;
    }
    if (image || at >= text.length || depth > 0) return -at;
    url = text.slice(start, at);
  }
  while (at < text.length && /\s/.test(text[at]!)) at += 1;
  const quote = text[at];
  if (quote === '"' || quote === "'") {
    const close = within(text, quote, at + 1, SPAN);
    if (close < 0) return -at;
    at = close + 1;
    while (at < text.length && /\s/.test(text[at]!)) at += 1;
  }
  return text[at] === ")" ? { end: at + 1, url } : -at;
}

/**
 * Turns links and images into text with no pattern that can run away: labels and references are at most SPAN
 * long, and an address that fails to close stops later attempts inside the stretch it scanned.
 */
function bracketed(text: string, refs: Map<string, string>, counts: Counts, again = true): string {
  let nested = false;
  let result = "";
  let at = 0;
  let from = 0;
  let blocked = 0;
  for (let open = text.indexOf("[", from); open >= 0; open = text.indexOf("[", from)) {
    from = open + 1;
    const close = within(text, "]", from, SPAN);
    if (close < 0) continue;
    const image = open > at && text[open - 1] === "!";
    // A link label holding an image: leave the outer bracket for the second pass, so the inner image becomes its alt text first.
    if (!image && again && text.slice(from, close).includes("![")) {
      nested = true;
      continue;
    }
    const label = text.slice(open + 1, close);
    let end = -1;
    let replacement = label;
    if (text[close + 1] === "(") {
      if (close + 1 < blocked) continue;
      const found = addressEnd(text, close + 2, image);
      if (typeof found === "number") blocked = -found + 1;
      else {
        end = found.end;
        replacement = image || !found.url ? label : address(label, found.url);
      }
    } else if (text[close + 1] === "[") {
      const refEnd = within(text, "]", close + 2, SPAN);
      if (refEnd >= 0) {
        end = refEnd + 1;
        const url = refs.get((text.slice(close + 2, refEnd) || label).toLowerCase());
        replacement = image || !url ? label : address(label, url);
        counts.expanded += Math.max(0, replacement.length - label.length);
        if (counts.expanded > EXPANSION_LIMIT) throw new MarkdownRefused("That file reuses its link references so often that the converted text would be far larger than the file. Remove the repeats and import it again.");
      }
    } else if (image) end = close + 1;
    if (end < 0 || (!image && !label)) continue;
    if (image) counts.images += 1;
    result += text.slice(at, image ? open - 1 : open) + replacement;
    at = from = end;
  }
  result += text.slice(at);
  return nested ? bracketed(result, refs, counts, false) : result;
}

/** Marks that the résumé format has no use for are dropped; what carries meaning (bold, links, images' alt text) is kept as text. */
function inline(source: string, refs: Map<string, string>, counts: Counts): string {
  const kept: string[] = [];
  const keep = (text: string) => KEPT(kept.push(text) - 1);
  let text = codeSpans(source, (code) => keep(code.trim())).replace(/\\([\\`*_{}[\]()#+\-.!|~<>&])/g, (_, char: string) => keep(char));
  if (text.includes("]")) text = bracketed(text, refs, counts);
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
 * key that has no value of its own, and YAML comments. A bullet or a labeled line such as "Email: …" in a résumé body
 * next to a heading fails this, and so does a block with no key at all.
 */
function isMapping(lines: string[]): boolean {
  let keys = 0;
  let listOpen = false;
  for (const line of lines) {
    if (!line.trim() || /^\s/.test(line) || /^#(\s|$)/.test(line)) continue;
    const key = /^[A-Za-z_][\w -]{0,40}:(?:\s+(\S.*)?)?$/.exec(line);
    if (key) {
      keys += 1;
      listOpen = !key[1];
    } else if (!(/^-\s/.test(line) && listOpen)) return false;
  }
  return keys > 0;
}

/** A YAML value: a quoted one ends at its real closing quote (with `\\"` or `''` inside), and a comment follows only after that or after white space. */
function frontValue(raw: string): string {
  const double = /^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/.exec(raw);
  if (double) return double[1]!.replace(/\\(?:u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(["\\/]))/g, (_, unicode?: string, hex?: string, plain?: string) => plain ?? String.fromCharCode(parseInt((unicode ?? hex)!, 16))).trim();
  const single = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(raw);
  if (single) return single[1]!.replace(/''/g, "'").trim();
  return raw.replace(/(^|\s)#.*$/, "").replace(/^\[(.*)\]$/, "$1").trim();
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
    const value = frontValue(pair[2]!);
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
  const found = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  if (!found || (found[1]![0] === "`" && line.includes("`", found[0].length))) return null;
  return { mark: found[1]![0]!, length: found[1]!.length };
}

/** Only a line of at least as many of the same mark, with nothing after it, closes the fence. */
function closesFence(line: string, fence: Fence): boolean {
  const found = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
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
    // An open comment ends at the first "-->" whatever it holds; only outside one do backticks start code.
    let result = "";
    let at = 0;
    let comment = -2;
    let tick = -2;
    while (at < line.length) {
      if (open) {
        const end = line.indexOf("-->", at);
        if (end < 0) break;
        at = end + 3;
        open = false;
        continue;
      }
      if (comment !== -1 && comment < at) comment = line.indexOf("<!--", at);
      if (tick !== -1 && tick < at) tick = nextBacktick(line, at);
      if (comment < 0 && tick < 0) {
        result += line.slice(at);
        break;
      }
      if (comment >= 0 && (tick < 0 || comment < tick)) {
        result += line.slice(at, comment);
        at = comment + 4;
        open = true;
        continue;
      }
      let end = spanEnd(line, tick);
      if (end < 0) {
        end = tick;
        while (line[end] === "`") end += 1;
      }
      result += line.slice(at, end);
      at = end;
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
  const counts: Counts = { images: 0, tables: 0, deepHeadings: 0, expanded: 0 };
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

  // A headline followed by peer third-level sections is distinct from the canonical
  // second-level sections with third-level entries. Require multiple familiar sections.
  const headings: { level: number; text: string }[] = [];
  let scanFence: Fence | null = null;
  for (const line of lines) {
    if (scanFence) {
      if (closesFence(line, scanFence)) scanFence = null;
    } else if ((scanFence = opensFence(line))) {
      continue;
    } else {
      const found = atxHeading(unquote(line));
      if (found) headings.push(found);
    }
  }
  const second = headings.filter((item) => item.level === 2);
  const familiar = headings.filter((item) => item.level === 3 && /^(summary|(?:professional |work )?experience|employment|work history|education|(?:technical )?skills)$/i.test(item.text.trim()));
  const headlineLayout = headings[0]?.level === 1 && second.length === 1 && headings.indexOf(second[0]!) === 1 && familiar.length >= 2;

  const out: string[] = [];
  let section = "";
  let employer = "";
  const workSection = /^(?:(?:professional |work )?experience|employment|work history)$/i;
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
    if (headlineLayout && level === 2) {
      out.push(text);
      return;
    }
    if (headlineLayout && level === 3) {
      section = text;
      employer = "";
      header = false;
      out.push("", `## ${text}`);
      return;
    }
    if (headlineLayout && level === 4 && workSection.test(section)) {
      // Even an unfamiliar job layout must end the preceding employer.
      employer = text.replaceAll(", ", ",\u00a0");
      out.push("### Employer: " + employer);
      return;
    }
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
    if (headlineLayout && employer && workSection.test(section)) {
      // Resolve on physical rows before folding prose into the preceding bullet.
      const label = (row:string) => {
        const text=row.trim();
        const decorated=/^(?:\*\*_?(.+?)_?\*\*|#{5,6}\s+(.+)|__(.+)__)$/.exec(text);
        return decorated?.slice(1).find(Boolean) ?? (isJobTitle(text) ? text : "");
      };
      const next = (i:number) => { while (i<lines.length && !lines[i]!.trim()) i++; return i };
      const here=label(line);
      if(here){
        const following=next(index+1);
        const direct=workPeriod(lines[following]??"");
        const role=direct ? here : label(lines[following]??"");
        const dateIndex=direct ? following : next(following+1);
        const dates=direct ?? workPeriod(lines[dateIndex]??"");
        if(dates && role && !/[|,]/.test(role) && !employer.includes(" | ")){
          flush();
          if (out.at(-1)==="### Employer: "+employer) out.pop();
          const team=direct ? "" : "Team: "+convert(here).replaceAll("**","");
          const aside=[team,dates.place,dates.start+"–"+dates.end].filter(Boolean).join(" | ");
          out.push("### "+convert(role)+", "+employer+" | "+aside);
          index=dateIndex;
          continue;
        }
      }
    }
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
    const source = item ? item[1]!.replace(/^\[[ xX]\]\s+/, "") : line;
    const [first = "", ...breaks] = eachSegment(source, (segment, code) => (code ? segment : segment.replace(/<br\s*\/?>/gi, BREAK))).split(BREAK);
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
  return { text:repairAssignments(text).text, notes };
}
