import type { JobFields } from "../../shared/resumeJobs.ts";

export function ResumeEducationFields({ entry, onChange }: { entry: JobFields; onChange: (entry: JobFields) => void }) {
  const update = (change: Partial<JobFields>) => onChange({ ...entry, ...change });
  return <div className="resume-job-fields">
    <label>School<input value={entry.company} onChange={(event) => update({ company: event.target.value })} /></label>
    <label>Degree<input value={entry.role} onChange={(event) => update({ role: event.target.value })} /></label>
  </div>;
}
