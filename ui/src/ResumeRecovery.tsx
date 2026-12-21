import { useState } from "react";
import { groupEnd } from "../../shared/lines.ts";
import { fieldLines } from "../../shared/resumeFields.ts";
import { readJob } from "../../shared/resumeJobs.ts";
import { useApi } from "./api.ts";
import { Button, Dialog, Failed } from "./ui.tsx";

function work(body: string) {
  const lines = fieldLines(body);
  let section = -1;
  const jobs = lines.flatMap((line, i) => {
    if (line.kind === "section") section = /experience|employment|work history/i.test(line.text) ? i : -1;
    if (section < 0 || line.kind !== "entry") return [];
    const job = readJob(lines, i);
    if (!job.company || !job.role) return [];
    const end = groupEnd(lines, i);
    return [{ i, end, heading: [line.text, line.aside].filter(Boolean).join(" | "), details: lines.slice(i+1,end+1) }];
  });
  return { lines, jobs };
}

// Offer only insertions. Never infer a match from just a company or role.
function additions(body: string, original: string) {
  const { lines, jobs } = work(body);
  const source = work(original);
  const section = lines.findIndex(l=>l.kind==="section" && /experience|employment|work history/i.test(l.text));
  return source.jobs.flatMap(job=>{
    const matches = jobs.filter(j=>j.heading===job.heading);
    const match = matches.length===1 ? matches[0] : undefined;
    const seen = new Set(match?.details.map(l=>l.text.trim()));
    const details = job.details.filter(l=>l.text.trim() && !seen.has(l.text.trim()));
    if (match && !details.length) return [];
    const at = match ? match.end+1 : section<0 ? lines.length : groupEnd(lines,section)+1;
    const insert = match ? [] : [...(section<0 ? ["## Experience"] : []), source.lines[job.i]!.raw!];
    insert.push(...details.map(l=>l.raw!));
    return [{heading:job.heading, details:details.map(l=>l.text).join("\n"), existing:!!match, add(){
      const next=body.split("\n");
      next.splice(at,0,...insert);
      return next.join("\n");
    }}];
  });
}

type Props = {file:string;body:string;apply:(body:string)=>void};
export function ResumeRecovery(props:Props) {
  const [open,setOpen]=useState(false);
  return <>
    <Button small onClick={()=>setOpen(true)}>Review original assignments</Button>
    {open && <Dialog title="Review original assignments" onClose={()=>setOpen(false)}>
      <Review {...props} apply={value=>{props.apply(value);setOpen(false)}}/>
    </Dialog>}
  </>;
}
function Review({file,body,apply}:Props) {
  const {data,error}=useApi<{text:string}>("/api/files/"+file+"/assignments");
  if(error) return <Failed message={error}/>;
  if(!data) return <p>Reading original…</p>;
  const options=additions(body,data.text);
  return <div className="stack">
    <p>Compare with your edits before adding. Changed headings may appear as new assignments. Existing text stays in place. Remove any duplicates before saving a new version.</p>
    {!options.length && <p>No additional assignments detected in the original.</p>}
    {options.map((option,i)=><article key={i} style={{overflowWrap:"anywhere"}}>
      <strong>{option.heading}</strong>
      <p style={{whiteSpace:"pre-wrap"}}>{option.details}</p>
      <Button onClick={()=>apply(option.add())}>{option.existing?"Append details to draft":"Add assignment to draft"}</Button>
    </article>)}
  </div>;
}
