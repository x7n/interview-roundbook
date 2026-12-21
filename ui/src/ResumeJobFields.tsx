import { useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { normalizePastedAchievements, type JobFields } from "../../shared/resumeJobs.ts";

export function ResumeJobFields({ job, onChange }: { job: JobFields; onChange: (job: JobFields) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!box.current) return;
    box.current.style.height = "auto";
    box.current.style.height = `${box.current.scrollHeight}px`;
  }, [job.achievements]);
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  const update = (change: Partial<JobFields>) => onChange({ ...job, ...change });
  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    const input = event.currentTarget;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const before = input.value.slice(0, start);
    const lineStart = before.lastIndexOf("\n") + 1;
    const line = before.slice(lineStart);
    event.preventDefault();
    if (/^\s*[•*\-]\s*$/.test(line) && start === end) {
      const removeFrom = lineStart > 0 ? lineStart - 1 : lineStart;
      const next = input.value.slice(0, removeFrom) + input.value.slice(end);
      caret.current = removeFrom;
      update({ achievements: next });
      return;
    }
    const next = before + "\n• " + input.value.slice(end);
    caret.current = start + 3;
    update({ achievements: next });
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    const input = event.currentTarget;
    const start = input.selectionStart;
    const text = normalizePastedAchievements(event.clipboardData.getData("text"));
    const lineStart = input.value.slice(0, start).lastIndexOf("\n") + 1;
    const markerOnly = /^\s*[•*\-]\s*$/.test(input.value.slice(lineStart, start)) && (start === input.value.length || input.value[start] === "\n");
    const from = text && markerOnly ? lineStart : start;
    caret.current = from + text.length;
    update({ achievements: input.value.slice(0, from) + text + input.value.slice(input.selectionEnd) });
  };
  const achievements = (value: string, at: number) => {
    const kept = new Set(job.achievements.split("\n"));
    const normalized = value.split("\n").map((line) => kept.has(line) ? line : line.replace(/^\s*(?:[-*•]\s+)+/, "• ").replace(/^\s*[-•]$/, "• ")).join("\n");
    const next = /^\s*[•*\-]?\s*$/.test(job.achievements) && normalized && !normalized.startsWith("• ") ? `• ${normalized}` : normalized;
    if (next !== value) caret.current = next.length - (value.length - at);
    update({ achievements: next });
  };
  return <div className="resume-job-fields">
    <label>Role<input value={job.role} onChange={(event) => update({ role: event.target.value })} /></label>
    <label>Company<input value={job.company} onChange={(event) => update({ company: event.target.value })} /></label>
    <label>Team<input value={job.team??""} onChange={event=>update({team:event.target.value})}/></label>
    <label>Location (optional)<input value={job.location} onChange={(event) => update({ location: event.target.value })} /></label>
    <label>Start<input value={job.start} onChange={(event) => update({ start: event.target.value })} /></label>
    <label>End<input value={job.end === "Present" ? "" : job.end} disabled={job.end === "Present"} onChange={(event) => update({ end: event.target.value })} /></label>
    <label className="resume-current"><input type="checkbox" checked={job.end === "Present"} onChange={(event) => update({ end: event.target.checked ? "Present" : "" })} /> Present · I work here now</label>
    <label className="resume-achievements">Achievements and responsibilities<textarea ref={box} rows={7} value={job.achievements} onFocus={(event) => { if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd && /^•\s*$/.test(event.currentTarget.value)) event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length); }} onChange={(event) => achievements(event.target.value, event.target.selectionStart)} onKeyDown={key} onPaste={paste} /></label>
  </div>;
}
