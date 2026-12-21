import {resumeBlocks,presentedResume} from "../shared/resumePresentation.ts";
import {skillCategory} from "../shared/resumeCategories.ts";
import {fieldText} from "../shared/resumeFields.ts";
import { prepareAssignments } from "../shared/resumeAssignments.ts";
import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import { create as readFont, type Font } from "fontkit";
import { readFileSync } from "node:fs";
import { boldRuns } from "../shared/resume.ts";
import { AppError } from "./errors.ts";
import { tidy } from "./discovery/text.ts";

const require = createRequire(import.meta.url);
const fontFile = (name: string) => readFileSync(require.resolve(`@expo-google-fonts/inter/${name}`));
const REGULAR = fontFile("400Regular/Inter_400Regular.ttf");
const BOLD = fontFile("600SemiBold/Inter_600SemiBold.ttf");
let glyphs: Font | undefined;

const INK = "#1c2024";
const MUTED = "#5b636b";
const MARGIN = 54;

/** Characters of the text that the PDF font has no drawing for, such as emoji. */
export function undrawable(text: string): string[] {
  glyphs ??= readFont(REGULAR) as Font;
  const missing = new Set<string>();
  for (const char of text) {
    if (!/\s/.test(char) && !glyphs.hasGlyphForCodePoint(char.codePointAt(0)!)) missing.add(char);
  }
  return [...missing];
}

/**
 * Draws a résumé version. The same text and save date always give the same
 * bytes, so the copy frozen with a submission equals the copy exported earlier.
 */
export async function renderResume(body: string, title: string, savedAt: string): Promise<Buffer> {
  const missing = undrawable(presentedResume(body));
  if (missing.length > 0) {
    throw new AppError(
      422,
      `The PDF font has no drawing for ${missing.slice(0, 8).join(" ")}. Remove those characters, or finish the PDF elsewhere and attach that file to the submission.`,
    );
  }
  const doc = new PDFDocument({
    size: "LETTER",
    margin: MARGIN,
    info: { Title: title, Creator: "Interview Roundbook", Producer: "Interview Roundbook", CreationDate: new Date(savedAt) },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<void>((resolve, reject) => {
    doc.on("end", resolve);
    doc.on("error", reject);
  });
  doc.registerFont("regular", REGULAR);
  doc.registerFont("bold", BOLD);
  const width = doc.page.width - MARGIN * 2;

  const runs = (text: string, x: number, size: number, color: string, available: number) => {
    const parts = boldRuns(text);
    parts.forEach((part, index) => {
      const options = { width: available, lineGap: 2, continued: index < parts.length - 1 };
      doc.font(part.bold ? "bold" : "regular").fontSize(size).fillColor(color);
      if (index === 0) doc.text(part.text, x, doc.y, options);
      else doc.text(part.text, options);
    });
  };
  const keepRoom = (height: number) => {
    if (doc.y + height > doc.page.height - MARGIN) doc.addPage();
  };

  for (const block of resumeBlocks(body)) {
    if (block.kind === "name") {
      doc.font("bold").fontSize(21).fillColor(INK).text(fieldText(block.text), MARGIN, doc.y, { width });
      doc.moveDown(0.15);
    } else if (block.kind === "contact") {
      runs(block.text, MARGIN, 9.5, MUTED, width);
    } else if (block.kind === "section") {
      keepRoom(60);
      doc.y += 13;
      doc.font("bold").fontSize(11).fillColor(INK).text(fieldText(block.text), MARGIN, doc.y, { width });
      const rule = doc.y + 2;
      doc.moveTo(MARGIN, rule).lineTo(MARGIN + width, rule).lineWidth(0.6).strokeColor("#c9ced3").stroke();
      doc.y = rule + 7;
    } else if(block.kind==="assignment"){
      keepRoom(block.first?68:48);
      doc.y+=3;
      if(block.first)doc.font("bold").fontSize(11).fillColor(INK).text("Employer: "+fieldText(block.company), MARGIN, doc.y, {width});
      doc.font("bold").fontSize(10.5).fillColor(INK).text("Role: "+fieldText(block.text), MARGIN, doc.y, {width});
      if(block.aside)doc.font("regular").fontSize(9.5).fillColor(MUTED).text(fieldText(block.aside), MARGIN, doc.y, {width});
    } else if (block.kind === "entry") {
      keepRoom(34);
      doc.y += 3;
      // Long assignments need a second line. Never squeeze the title into
      // the space left by a team, location and two dates.
      if (block.aside.startsWith("Team: ") || doc.font("bold").fontSize(10.5).widthOfString(block.text) + doc.font("regular").fontSize(9.5).widthOfString(block.aside) > width - 15) {
        doc.font("bold").fontSize(10.5).fillColor(INK).text(fieldText(block.text), MARGIN, doc.y, {width});
        if (block.aside) doc.font("regular").fontSize(9.5).fillColor(MUTED).text(fieldText(block.aside), MARGIN, doc.y, {width});
        continue;
      }
      const top = doc.y;
      const asideWidth = block.aside ? doc.font("regular").fontSize(9.5).widthOfString(block.aside) + 2 : 0;
      // The title is written first so software that reads the file in order meets it before its dates.
      doc.font("bold").fontSize(10.5).fillColor(INK).text(fieldText(block.text), MARGIN, top, { width: width - asideWidth - 10, lineGap: 1 });
      const bottom = doc.y + 2;
      if (block.aside) doc.font("regular").fontSize(9.5).fillColor(MUTED).text(fieldText(block.aside), MARGIN + width - asideWidth, top + 1, { lineBreak: false });
      doc.y = bottom;
    } else if (block.kind === "bullet") {
      keepRoom(16);
      const top = doc.y;
      doc.font("regular").fontSize(10).fillColor(MUTED).text("•", MARGIN + 3, top, { lineBreak: false });
      doc.y = top;
      runs(block.text, MARGIN + 15, 10, INK, width - 15);
      doc.y += 2;
    } else {
      runs(block.text, MARGIN, 10, INK, width);
      doc.y += 2;
    }
  }
  doc.end();
  await finished;
  return Buffer.concat(chunks);
}

const SECTION = /^(professional |work |technical |relevant )?(summary|profile|objective|experience|employment|projects?|skills|education|certifications?|publications|awards|volunteering|languages|interests)( history| and .+)?:?$/i;

interface TextItem {
  str: string;
  transform: number[];
  width: number;
}

async function openPdf(bytes: Uint8Array) {
  const { getDocument, GlobalWorkerOptions, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // PDF.js sets no Node worker default in Electron's utility process.
  // A local module URL lets its in-process fallback load the matching worker.
  GlobalWorkerOptions.workerSrc ||= import.meta.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs");
  // pdf.js takes ownership of the buffer it is given, so it gets a copy.
  return getDocument({ data: new Uint8Array(bytes), verbosity: VerbosityLevel.ERRORS });
}

/** Refuses bytes that only carry a PDF signature. A password-protected PDF is still a PDF, and no text is needed. */
export async function assertPdf(bytes: Uint8Array): Promise<void> {
  if (Buffer.from(bytes.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new AppError(415, "That file is not a PDF.");
  const loading = await openPdf(bytes);
  try {
    await loading.promise;
  } catch (error) {
    if (!(error instanceof Error && error.name === "PasswordException")) throw new AppError(415, "That file is not a PDF.");
  } finally {
    await loading.destroy();
  }
}

/** Reads the text of a PDF back into résumé form. The result is a starting point the person checks before saving. */
export async function readResumePdf(bytes: Uint8Array): Promise<{ text: string; pages: number; original:string; notes:string[] }> {
  if (Buffer.from(bytes.subarray(0, 1024)).indexOf("%PDF-") < 0) throw new AppError(415, "That file is not a PDF.");
  const loading = await openPdf(bytes);
  let pdf;
  try {
    pdf = await loading.promise;
  } catch (error) {
    const locked = error instanceof Error && error.name === "PasswordException";
    throw new AppError(422, locked ? "That PDF is protected by a password. Save a copy without one, then import it." : "That PDF is damaged and could not be read.");
  }
  const { numPages } = pdf;
  const lines: string[] = [];
  for (let number = 1; number <= numPages; number += 1) {
    const content = await (await pdf.getPage(number)).getTextContent();
    let line = "";
    let y: number | null = null;
    let end = 0;
    const flush = () => {
      if (line.trim()) lines.push(line.trim());
      line = "";
    };
    for (const item of content.items as TextItem[]) {
      if (item.str === undefined) continue;
      const [x, top] = [item.transform[4]!, item.transform[5]!];
      if (y !== null && Math.abs(top - y) > 3) flush();
      // A wide gap on one line is a right-aligned date or place.
      if (line && x - end > 40 && item.str.trim()) line = `${line.trimEnd()} | `;
      else if (line && x - end > 1 && !line.endsWith(" ")) line += " ";
      line += item.str;
      if (item.str.trim()) {
        y = top;
        end = x + item.width;
      }
    }
    flush();
  }
  await loading.destroy();
  if (lines.join("").replace(/\s/g, "").length < 20) {
    throw new AppError(422, "That PDF has no selectable text, so it is probably a scan. Paste the résumé's text instead.");
  }
  const original=lines.join("\n");
  // Recover explicit employer groups in our PDF before applying import heuristics.
  let company="";
  const expanded=lines.flatMap((line,i)=>{
    if(line.startsWith("Employer: ")&&lines[i+1]?.startsWith("Role: ")){
      company=line.slice(10);return [];
    }
    if(company&&line.startsWith("Role: "))return [line.slice(6)+", "+company];
    if(SECTION.test(line))company="";
    return [line];
  });
  const prepared=prepareAssignments(expanded.join("\n"),true);
  return { text: tidy(markResume(prepared.text.split("\n"))), pages: numPages, original, notes: prepared.notes };
}

function markResume(lines: string[]): string {
  const marked: string[] = [];
  let inSection = false, skills=false;
  lines.forEach((raw, index) => {
    const line = raw.replace(/\s+/g, " ");
    const bullet = /^[•●▪◦‣·*–-]\s*(.+)$/.exec(line)?.[1];
    const capitals = line.length <= 40 && /^[\p{Lu}\s&/]{4,}$/u.test(line);
    if (index === 0) marked.push(`# ${line}`);
    else if(line.startsWith("## ")){marked.push("",line);inSection=true;skills=skillCategory.test(line.slice(3));}
    else if(line.startsWith("### "))marked.push(line);
    else if (bullet) marked.push(`- ${bullet}`);
    else if(skills && !SECTION.test(line) && !(capitals && line.includes(" "))) {
      const previous=marked.at(-1)??"";
      if(previous.startsWith("- ") && (previous.endsWith(",") || (previous.includes("(") && !previous.includes(")"))) && !line.includes(":")) marked[marked.length-1]+=" "+line;
      else marked.push(line);
    }
    else if (SECTION.test(line) || (capitals && index > 1)) {
      marked.push("", `## ${line.replace(/:$/, "")}`);
      inSection = true; skills=false;
    } else if (line.includes(" | ") && inSection) marked.push(`### ${line}`);
    else if (continues(lines[index - 1], line, marked.at(-1))) marked[marked.length - 1] += ` ${line}`;
    else marked.push(line);
  });
  return marked.join("\n");
}

/** A wrapped line: the one above ran most of the way across and did not end a sentence, or this one starts in lower case. */
function continues(above: string | undefined, line: string, last: string | undefined): boolean {
  if (!above || !last || last.startsWith("#") || last === "") return false;
  return /^\p{Ll}/u.test(line) || (last.startsWith("- ") && above.length > 70 && !/[.:;]$/.test(above));
}
