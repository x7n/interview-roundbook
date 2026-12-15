import type { Stage } from "../../shared/types.ts";

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", bull: "•",
  rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", middot: "·",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code.toLowerCase()] ?? whole;
    const point = code[1]?.toLowerCase() === "x" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

/** Keeps the paragraphs, headings and lists of a posting as plain text. */
export function htmlToText(html: string): string {
  // Greenhouse and Arbeitnow escape the whole description once more.
  const markup = /&lt;\/?(p|div|ul|li|h\d|strong|br)\b/i.test(html) ? decodeEntities(html) : html;
  const text = markup
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<(h[1-6])\b[^>]*>/gi, "\n\n")
    .replace(/<\/(p|div|ul|ol|h[1-6]|tr)>/gi, "\n\n")
    .replace(/<br\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return tidy(decodeEntities(text));
}

export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[   ]/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/^- *\n+(?=\S)/gm, "- ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const HEADING = /\b(interview|hiring|recruitment|selection) (process|stages|steps|loop|rounds)\b|\bwhat to expect\b.*\binterview/i;
const ROUND_WORDS =
  /\b(screen|call|chat|interview|round|on-?site|exercise|assignment|take-?home|panel|design|technical|coding|conversation|presentation|pair(ing)?|deep dive|meet|challenge|assessment|debrief)\b/i;

/**
 * Reads interview rounds an employer listed in the posting: a short heading
 * about the interview process followed by a list in which most entries read
 * like rounds. Anything looser is left to the role template.
 */
export function employerRounds(description: string): string[] {
  const lines = description.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const heading = lines[i]!.trim();
    if (heading.length > 80 || /^(-|\d+[.)])\s/.test(heading) || !HEADING.test(heading)) continue;
    const names: string[] = [];
    let prose = 0;
    for (const raw of lines.slice(i + 1)) {
      const line = raw.trim();
      if (line === "") continue;
      const item = /^(?:[-•*]|\d+[.)])\s+(.+)$/.exec(line)?.[1];
      if (item) {
        const name = roundName(item);
        if (name) names.push(name);
        continue;
      }
      if (names.length > 0) break;
      // A sentence or two may introduce the list; more means there is no list.
      prose += 1;
      if (prose > 3) break;
    }
    const likely = names.filter((name) => ROUND_WORDS.test(name)).length;
    if (names.length >= 2 && names.length <= 10 && likely >= names.length / 2) return names;
  }
  return [];
}

function roundName(item: string): string {
  return item
    .split(/\s[-–—]\s|\s*\(|:\s/)[0]!
    .replace(/\b\d+\s*(m|min|mins|minutes|h|hr|hrs|hours?)\b.*$/i, "")
    .replace(/[\s.,;]+$/, "")
    .trim()
    .slice(0, 60);
}

const STAGE_WORDS: [RegExp, Stage][] = [
  [/take-?home|assignment|written|case study/i, "take-home"],
  [/system design|architecture|technical design|\bdesign (round|interview|session)/i, "system-design"],
  [/data model|sql/i, "data-modeling"],
  [/present|demo|mock/i, "presentation"],
  [/coding|technical|pair|programming|algorithm|challenge|exercise/i, "coding"],
  [/behaviou?r|culture|values|team|collab|peer|cross-functional/i, "behavioral"],
  [/manager|deep dive|experience|role|skills|panel/i, "role-depth"],
  [/recruit|intro|screen|call|phone|chat|talent/i, "screen"],
  [/final|founder|ceo|cto|executive|leadership|offer|debrief/i, "final"],
];

export function stageForRound(name: string): Stage {
  return STAGE_WORDS.find(([pattern]) => pattern.test(name))?.[1] ?? "role-depth";
}
