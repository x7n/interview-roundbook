import { useEffect, useId, useRef, useState } from "react";
import { companyName, companyNameKey } from "../../shared/company-name.ts";
import { companySuggestions, type CompanyChoice } from "./companySuggestions.ts";

export function CompanyCombobox({ id: inputId, value, onChange, onChoose, saved, offerEmpty = false, disabled, autoFocus = false }: {
  id?: string; value: string; onChange: (value: string) => void; onChoose: (choice: { id?: string; name: string }) => void;
  saved: { id: string; name: string }[]; offerEmpty?: boolean; disabled?: boolean; autoFocus?: boolean;
}) {
  const generated = useId();
  const id = inputId ?? generated;
  const listId = `${generated}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const tabbing = useRef(false);
  const closeOnClick = useRef<(() => void) | null>(null);
  const typed = companyName(value);
  const exact = typed ? saved.filter((company) => companyNameKey(company.name) === companyNameKey(typed)) : [];
  const choices: (CompanyChoice | { name: string; source: "typed" })[] = companySuggestions(saved, value, offerEmpty);
  if (typed && !exact.length) choices.push({ name: typed, source: "typed" });
  const choose = (choice: (typeof choices)[number]) => {
    onChoose({ ...(choice.source === "saved" && choice.id ? { id: choice.id } : {}), name: choice.name });
    setOpen(false); setActive(-1);
  };
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId, open]);
  useEffect(() => () => { if (closeOnClick.current) document.removeEventListener("click", closeOnClick.current); }, []);
  return <div className="company-combobox">
    <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open && choices.length > 0} aria-controls={listId} aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
      value={value} disabled={disabled} autoFocus={autoFocus} placeholder="Company name" autoComplete="off"
      onFocus={() => setOpen(true)} onBlur={(event) => {
        if (!tabbing.current && event.relatedTarget instanceof HTMLButtonElement) {
          // Keep the button in place until its click completes when the list occupies layout space.
          if (closeOnClick.current) document.removeEventListener("click", closeOnClick.current);
          closeOnClick.current = () => { setOpen(false); setActive(-1); closeOnClick.current = null; };
          document.addEventListener("click", closeOnClick.current, { once: true });
        } else { setOpen(false); setActive(-1); }
        tabbing.current = false;
      }}
      onChange={(event) => { onChange(event.target.value); setOpen(true); setActive(-1); }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); setOpen(true);
          setActive((index) => choices.length ? (event.key === "ArrowDown" ? Math.min(index + 1, choices.length - 1) : index <= 0 ? choices.length - 1 : index - 1) : -1);
        } else if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape" && open && choices.length > 0) event.preventDefault();
          tabbing.current = event.key === "Tab"; setOpen(false); setActive(-1);
        }
        else if (event.key === "Enter") {
          if (open && active >= 0 && choices[active]) { event.preventDefault(); choose(choices[active]!); }
          else if (offerEmpty) {
            event.preventDefault();
            if (typed && exact.length === 1) choose({ ...exact[0]!, source: "saved" });
            else if (typed && exact.length === 0) choose({ name: typed, source: "typed" });
          }
        }
      }} />
    {open && choices.length > 0 && <ul id={listId} role="listbox" className="company-suggestions">
      {choices.map((choice, index) => <li id={`${listId}-${index}`} role="option" aria-selected={active === index} key={`${choice.source}-${choice.source === "saved" ? choice.id : choice.name}`}
        onMouseDown={(event) => event.preventDefault()} onClick={() => choose(choice)}>
        <span>{choice.source === "typed" ? `Use “${choice.name}” as typed` : choice.name}</span>
        {choice.source !== "typed" && <small>{choice.source === "saved" ? `Saved${saved.filter((item) => companyNameKey(item.name) === companyNameKey(choice.name)).length > 1 ? ` · ${choice.id}` : ""}` : "Suggested"}</small>}
      </li>)}
    </ul>}
    <span className="sr" role="status" aria-live="polite">{open ? `${choices.filter((choice) => choice.source !== "typed").length ? `${choices.filter((choice) => choice.source !== "typed").length} matching companies` : "No matching companies"}${exact.length ? `, ${exact.length} already saved` : ""}` : ""}</span>
  </div>;
}
