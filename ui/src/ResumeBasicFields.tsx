import type { BasicFields } from "../../shared/resumeBasic.ts";

export function ResumeBasicFields({ basic, onChange }: { basic: BasicFields; onChange: (basic: BasicFields) => void }) {
  const update = (change: Partial<BasicFields>) => onChange({ ...basic, ...change });
  return <section className="resume-basic">
    <h2>Basic information</h2>
    <div className="resume-job-fields">
      <label>Name<input value={basic.name} onChange={(event) => update({ name: event.target.value })} /></label>
      <label>Headline<input value={basic.headline} onChange={(event) => update({ headline: event.target.value })} /></label>
      <label>Email<input value={basic.email} onChange={(event) => update({ email: event.target.value })} /></label>
      <label>Phone<input value={basic.phone} onChange={(event) => update({ phone: event.target.value })} /></label>
      <label>Location<input value={basic.location} onChange={(event) => update({ location: event.target.value })} /></label>
      <label>Links<input value={basic.links} onChange={(event) => update({ links: event.target.value })} /></label>
    </div>
  </section>;
}
