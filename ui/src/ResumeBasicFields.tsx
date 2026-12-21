import { useState } from "react";
import type { BasicFields } from "../../shared/resumeBasic.ts";

const linkNames = ["LinkedIn", "GitHub", "Website / portfolio", "Additional links"];
function categorize(value: string) {
  const parts = ["", "", "", ""];
  for (const item of value.split(" · ").filter(Boolean)) {
    const category = /linkedin\.com\//i.test(item) ? 0 : /github\.com\//i.test(item) ? 1 : 2;
    const index = parts[category] ? 3 : category;
    parts[index] = [parts[index], item].filter(Boolean).join(" · ");
  }
  return parts;
}

export function ResumeBasicFields({ basic, onChange }: { basic: BasicFields; onChange: (basic: BasicFields) => void }) {
  const [links, setLinks] = useState(() => ({ source: basic.links, parts: categorize(basic.links) }));
  if (links.source !== basic.links) setLinks({ source: basic.links, parts: categorize(basic.links) });
  const update = (change: Partial<BasicFields>) => onChange({ ...basic, ...change });
  return (
    <section className="resume-basic">
      <h2>Basic information</h2>
      <div className="resume-job-fields">
        <label>
          Name
          <input value={basic.name} onChange={(event) => update({ name: event.target.value })} />
        </label>
        <label>
          Headline
          <input value={basic.headline} onChange={(event) => update({ headline: event.target.value })} />
        </label>
        <label>
          Email
          <input value={basic.email} onChange={(event) => update({ email: event.target.value })} />
        </label>
        <label>
          Phone
          <input value={basic.phone} onChange={(event) => update({ phone: event.target.value })} />
        </label>
        <label>
          Location
          <input value={basic.location} onChange={(event) => update({ location: event.target.value })} />
        </label>
        {linkNames.map((label, i) => (
          <label key={label}>
            {label}
            <input
              value={links.parts[i]}
              onChange={(event) => {
                const parts = links.parts.with(i, event.target.value);
                const source = parts.filter(Boolean).join(" · ");
                setLinks({ source, parts });
                update({ links: source });
              }}
            />
          </label>
        ))}
      </div>
    </section>
  );
}
