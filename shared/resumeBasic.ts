import { type Line } from "./lines.ts";

export interface BasicFields {
  name: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string;
}
type ContactField = Exclude<keyof BasicFields, "name">;
interface Part {
  line: number;
  part: number;
  field: ContactField;
  value: string;
}

function classify(text: string, alone: boolean): ContactField {
  if (/\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(text)) return "email";
  if (/^(?:.*?\(https?:|https?:\/\/|www\.)|\.[a-z]{2,}(?:\/|$)/i.test(text)) return "links";
  if (/^(?=.*\d)[+()\d .-]{7,}$/.test(text)) return "phone";
  if (/^(?:remote|hybrid|on-site)$/i.test(text)) return "location";
  if (alone && !text.includes(",")) return "headline";
  return "location";
}

function splitContact(text: string): string[] {
  return text
    .replace(/\b(?:LinkedIn|GitHub|Portfolio|Website)\s*\((https?:\/\/[^)]+)\)/gi, " · $1 · ")
    .replace(/\b(?:e-?mail|contact|mail)\s*\(([^()\s]+@[^()\s]+)\)/gi, "$1")
    .replace(
      /(?:e-?mail(?: address)?\s*:\s*)?(?:mailto:)?[<(]?([\w.%+'-]+\s*@\s*[\w.-]+\s*\.\s*[a-z]{2,})(?:\?[^ )>]*)?[>)]?/gi,
      (_, email: string) => " · " + email.replace(/\s/g, "") + " · ",
    )
    .replace(/(?:phone|tel|mobile|location|links?)\s*:\s*/gi, "")
    .split(/\s*[|·•;]\s*/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function partsOf(lines: Line[]): Part[] {
  const end = lines.findIndex((line) => line.kind === "section" || line.kind === "entry");
  const parts: Part[] = [];
  lines.slice(0, end < 0 ? lines.length : end).forEach((line, index) => {
    if (line.kind !== "contact") return;
    const items = splitContact(line.text);
    const beginsWithHeadline = items.length > 1 && items.some((value) => /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/.test(value));
    items.forEach((value, part) =>
      parts.push({ line: index, part, field: classify(value, items.length === 1 || (beginsWithHeadline && part === 0)), value }),
    );
  });
  return parts;
}

export function readBasic(lines: Line[]): BasicFields {
  const parts = partsOf(lines);
  const field = (name: ContactField) =>
    parts
      .filter((part) => part.field === name)
      .map((part) => part.value)
      .join(" · ");
  return {
    name: lines.find((line) => line.kind === "name")?.text ?? "",
    headline: field("headline"),
    email: field("email"),
    phone: field("phone"),
    location: field("location"),
    links: field("links"),
  };
}

export function writeBasic(lines: Line[], next: BasicFields): Line[] {
  const before = readBasic(lines);
  const parts = partsOf(lines);
  const changed = (Object.keys(next) as (keyof BasicFields)[]).filter((field) => next[field] !== before[field]);
  if (!changed.length) return lines;
  const contactChanges = changed.filter((field): field is ContactField => field !== "name");
  const remaining = new Set(contactChanges);
  const result = lines.map((line, index) => {
    if (line.kind === "name" && changed.includes("name")) return { ...line, text: next.name, raw: undefined };
    const at = parts.filter((part) => part.line === index);
    if (!at.some((part) => contactChanges.includes(part.field))) return line;
    const rows = splitContact(line.text);
    for (const part of at) {
      if (!contactChanges.includes(part.field)) continue;
      rows[part.part] = remaining.has(part.field) ? next[part.field] : "";
      remaining.delete(part.field);
    }
    return { ...line, text: rows.filter(Boolean).join(" · "), raw: undefined };
  });
  const added = [...remaining].map((field) => next[field]).filter(Boolean);
  if (changed.includes("name") && !result.some((line) => line.kind === "name")) result.unshift({ kind: "name", text: next.name, aside: "" });
  if (!added.length) return result;
  const end = result.findIndex((line) => line.kind === "section" || line.kind === "entry");
  const insert = end < 0 ? result.length : end;
  result.splice(insert, 0, { kind: "contact", text: added.join(" · "), aside: "" });
  return result;
}
