import type { JobFields } from "../../shared/resumeJobs.ts";

export function ResumeEducationFields({ entry, onChange }: { entry: JobFields; onChange: (entry: JobFields) => void }) {
  const update = (change: Partial<JobFields>) => onChange({ ...entry, ...change });
  return <div className="resume-job-fields">
    <label>Degree<input value={entry.role} onChange={(event) => update({ role: event.target.value })} /></label>
    <label>School<input value={entry.company} onChange={(event) => update({ company: event.target.value })} /></label>
    <label>Start<input value={entry.start} onChange={(event) => update({ start: event.target.value })} /></label>
    <label>End<input value={entry.end} onChange={(event) => update({ end: event.target.value })} /></label>
    <label className="resume-achievements">Details<textarea rows={4} value={entry.achievements} onChange={(event) => update({ achievements: event.target.value })} /></label>
  </div>;
}
