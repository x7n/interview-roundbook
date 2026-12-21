import { parseLines, formatLine } from "./lines.ts";
import { presentedResume } from "./resumePresentation.ts";

// Drop the identity block before sending a draft to the selected provider.
// Redaction is best effort for free text. Keep employer and team evidence.
export function reviewText(body: string, individual: boolean) {
  const lines = parseLines(individual ? body : presentedResume(body));
  if (
    individual &&
    (lines[0]?.kind !== "entry" ||
      !lines[0].text.trim() ||
      lines.slice(1).some((l) => ["entry", "section", "name"].includes(l.kind)))
  )
    return "";
  let education = false;
  const firstSection = lines.findIndex(
    (l) => l.kind === "section" || l.kind === "entry",
  );

  const evidence = lines
    .flatMap((l, i) => {
      if (!individual && i < firstSection) return [];
      if (l.kind === "name" || l.kind === "contact") return [];
      if (l.kind === "section") education = /^education\b/i.test(l.text);
      if (education && l.kind === "entry")
        return [
          "### " +
            (l.text.includes(", ") ? l.text.split(", ")[0] : "[education]"),
        ];
      return [formatLine(l)];
    })
    .join("\n")
    .trim();
  return evidence
    .replace(/\b[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/https?:\/\/\S+/gi, "[link]")
    .replace(/(?:\+?\d[(). -]*){10,15}/g, "[phone]");
}
