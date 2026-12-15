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
