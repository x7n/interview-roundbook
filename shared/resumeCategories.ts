// Recognize standalone categories and explicit labels, never a keyword in prose.
// PDF extraction retains physical rows but loses heading depth and emphasis.
const named =
  /^(?:(?:technical|professional|additional|core|key|software|programming) skills|skills|technical (?:expertise|proficiencies|competencies)|technologies|tech stack|tools and technologies|core competencies|certifications?|licenses(?: and certifications)?|publications|awards(?: and honors)?|honors|interests|projects|selected projects|volunteering|community service|patents|training|professional development|additional information|languages)$/i;
export const skillCategory =
  /^(?:(?:technical|professional|additional|core|key|software|programming) )?skills$|^(?:technical (?:expertise|proficiencies|competencies)|technologies|tech stack|tools and technologies|core competencies)$/i;
const group =
  /^(?:programming languages|frameworks|cloud platforms|databases|developer tools|devops|infrastructure|platforms|tools|libraries|languages):\s*\S/i;
const tech =
  /^(?:python|java|go|typescript|javascript|rust|ruby|c\+\+|c#|sql|kubernetes|docker|react|aws|gcp|azure|scala|swift|kotlin|node\.?js|postgresql|linux)$/i;
export function categoryRows(source: string, pdf: boolean) {
  const prefix =
    !pdf &&
    /^### (?:(?:work |professional )?experience|summary|education)$/im.test(
      source,
    ) &&
    source.match(/^## .+/gm)?.length === 1
      ? "### "
      : "## ";
  let skills = false,
    fence = "";
  const rows = source.split("\n");
  const output: string[] = [];
  const skillItem = (line: string | undefined) =>
    tech.test((line ?? "").replace(/^\s*[-+*•▪●]\s+/, "").trim());

  for (const [i, row] of rows.entries()) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(row)?.[1];
    if (!pdf && (marker || fence)) {
      if (!fence) fence = marker!;
      else if (marker?.startsWith(fence)) fence = "";
      output.push(row);
      continue;
    }
    if(skills && !pdf && /^\s+\S/.test(row) && !/^\s*[-+*•] /.test(row) && /^\s*[-+*•] /.test(output.at(-1)??"")){
      output.push(row);
      continue;
    }
    const raw = row.trim().replace(/^#{1,6}\s+/, "");
    const text = raw.replace(/\*\*|__/g, "").trim();
    const name = text.split(":")[0]!.trim();
    const heading = row.trim().startsWith(prefix);
    const inline = raw.includes(":")
      ? raw
          .slice(raw.indexOf(":") + 1)
          .replace(/^(?:\*\*|__)(?=\s|$)/, "")
          .trim()
      : "";
    const subgroup =
      skills &&
      /^(?:languages|tools|technologies|frameworks|platforms|databases)$/i.test(
        name,
      ) &&
      !heading;
    if (
      named.test(name) &&
      !subgroup &&
      !/^[-•*+] /.test(row) &&
      !(row.startsWith("# ") && !i)
    ) {
      output.push(prefix + name);
      skills = skillCategory.test(name);
      if (inline) output.push(inline);
      continue;
    }
    if (
      heading ||
      (pdf &&
        /^(?:summary|(?:work |professional )?experience|education|employment|work history)$/i.test(
          text,
        ))
    )
      skills = false;
    const tokens = text.replace(/^[-+*•▪●]\s+/, "").split(/\s*[,;|·]\s*/);
    const list =
      skillItem(row) && skillItem(rows[i + 1]) && skillItem(rows[i + 2]);
    if (
      !skills &&
      i > 0 &&
      !heading &&
      (group.test(text) ||
        list ||
        (tokens.length >= 3 && tokens.every((word) => tech.test(word))))
    ) {
      output.push(prefix + "Technical Skills");
      skills = true;
    }
    if (
      skills &&
      !heading &&
      text &&
      !/^\|/.test(text) &&
      !/^[-:| ]+$/.test(text) &&
      !/^\s*\|?[-:]+\s*\|/.test(rows[i + 1] ?? "") &&
      !/^[-+*•] /.test(text)
    ) {
      if (!pdf && output.length && output.at(-1)?.trim()) output.push("");
      output.push(raw);
    } else output.push(row);
  }
  return output.join("\n");
}
