import {plainToMarkdown} from "../../shared/resumeSchema.ts";
import {presentedResume} from "../../shared/resumePresentation.ts";
import { useEffect, useState } from "react";
import { api, useApi } from "./api.ts";
import { Button, Dialog } from "./ui.tsx";

export function Original({fileId,source}:{fileId?:string|null;source?:string}){
  const [open,setOpen]=useState(false);
  const original=useApi<{text:string}>(open&&!source&&fileId?`/api/files/${fileId}/source`:null);
  if(!fileId&&!source)return null;
  return <div><Button small aria-expanded={open} onClick={()=>setOpen(!open)}>{open?"Hide original":"Show original"}</Button>
    {open&&<pre className="resume-source">{source??original.data?.text??original.error??"Reading original…"}</pre>}</div>
}

export function exportMarkdown(text:string,name:string){
  const link=document.createElement("a");
  link.href=URL.createObjectURL(new Blob([presentedResume(text)],{type:"text/markdown;charset=utf-8"}));
  link.download=name+".md";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export const SAVE_LIMIT = 100_000;

export interface Imported { original:string; kind: "pdf" | "markdown"; text: string; pages: number; name: string; fileId: string; notes: string[]; missing: string[] }

/**
 * Checks the exact draft before it can be saved, since a replacement character can be as undrawable as the one it
 * replaced. Only a Markdown draft is checked: a PDF's text came out of a font that drew it.
 */
export function useGlyphCheck(body: string, active: boolean) {
  const [check, setCheck] = useState<{ body: string; missing: string[] | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const tooLong = active && body.length > SAVE_LIMIT;
  useEffect(() => {
    if (!active || tooLong || (check?.body === body && check.missing)) return;
    let current = true;
    const timer = setTimeout(() => {
      api<{ missing: string[] }>("POST", "/api/resumes/glyphs", { text: body })
        .then((answer) => { if (current) setCheck({ body, missing: answer.missing }); })
        .catch(() => { if (current) setCheck({ body, missing: null }); });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [body, active, tooLong, attempt]);
  const checked = active && !tooLong && check?.body === body;
  const checking = active && !tooLong && !checked;
  const failed = checked && check.missing === null;
  const lacking = (checked && check.missing) || [];
  return {
    tooLong, checking, failed, lacking,
    blocked: tooLong || checking || failed,
    retry: () => setAttempt(attempt + 1),
    seed: (text: string, missing: string[]) => setCheck({ body: text, missing }),
  };
}

/** What the conversion did and what is wrong with the text, shown beside the draft to check. */
export function ImportNotes({ imported, glyphs, body }: { imported: Imported | null; glyphs: ReturnType<typeof useGlyphCheck>; body: string }) {
  return (
    <>
      {imported && (
        <p className="note">
          {imported.kind === "markdown"
            ? `Converted ${imported.name} on this computer.`
            : `Read ${imported.pages} ${imported.pages === 1 ? "page" : "pages"} of ${imported.name} on this computer.`}{" "}
          Check the text below. The original file is kept with this version.
        </p>
      )}
      {imported?.notes.map((note) => <p className="note" key={note}>{note}</p>)}
      {glyphs.tooLong && (
        <p className="warning" role="alert">
          The text is {body.length.toLocaleString()} characters, and a version holds at most {SAVE_LIMIT.toLocaleString()}. Trim it before saving.
        </p>
      )}
      {glyphs.checking && <p className="note">Checking the text for characters the PDF font cannot draw…</p>}
      {glyphs.failed && (
        <p className="warning" role="alert">
          The text could not be checked for characters the PDF font cannot draw. <Button small onClick={glyphs.retry}>Check again</Button>
        </p>
      )}
      {glyphs.lacking.length > 0 && (
        <p className="warning" role="alert">
          The PDF font cannot draw {glyphs.lacking.join(" ")}. The version will save, but its PDF will not export until you remove {glyphs.lacking.length === 1 ? "it" : "them"}.
        </p>
      )}
    </>
  );
}

// Use the same import, original-file storage and unsaved draft guard as an upload.
export function PasteResume({accept,disabled}:{accept:(file:File)=>void;disabled?:boolean}){
  const [text,setText]=useState<string|null>(null);
  return <>
    <Button small disabled={disabled} onClick={()=>setText("")}>Paste résumé</Button>
    {text!==null&&<Dialog title="Paste résumé" onClose={()=>setText(null)}>
      <div className="stack">
        <label>Plain text or Markdown<textarea autoFocus rows={12} value={text} onChange={e=>setText(e.target.value)}/></label>
        {text.length>SAVE_LIMIT&&<p role="alert">Shorten the text to 100,000 characters or fewer.</p>}
        <Button tone="primary" disabled={!text.trim()||text.length>SAVE_LIMIT} onClick={()=>{
          accept(new File([text],"Pasted résumé.md",{type:"text/markdown"}));
          setText(null);
        }}>Review pasted résumé</Button>
      </div>
    </Dialog>}
  </>;
}

// Preserve ordinary inline clipboard edits. Whole documents use file review.
export function pasteDocument(accept:(file:File)=>void){
  return (event:React.ClipboardEvent<HTMLTextAreaElement>)=>{
    const target=event.currentTarget;
    if(target.selectionStart!==0||target.selectionEnd!==target.value.length)return;
    const text=event.clipboardData.getData("text/plain");
    if(!/^##\s/m.test(text)&&plainToMarkdown(text)===text)return;
    event.preventDefault();
    accept(new File([text],"Pasted résumé.md",{type:"text/markdown"}));
  };
}
