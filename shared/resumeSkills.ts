import type { Line } from "./lines.ts";

export interface SkillFields { group: string; skills: string }

export function readSkill(line: Line): SkillFields {
  if (line.kind !== "text" && line.kind !== "bullet") throw new Error("Expected a skill line");
  const at = line.text.indexOf(": ");
  return at < 0 ? { group: "", skills: line.text } : { group: line.text.slice(0, at), skills: line.text.slice(at + 2) };
}

export function writeSkill(line: Line, fields: SkillFields): Line {
  const before = readSkill(line);
  if (before.group === fields.group && before.skills === fields.skills) return line;
  return { ...line, text: fields.group ? `${fields.group}: ${fields.skills}` : fields.skills, raw: undefined };
}
