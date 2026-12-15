import { useState } from "react";
import type { AiStatus, Criterion, MatchReview, PositionDetail, Resume } from "../../shared/types.ts";
import { api, useApi } from "./api.ts";
import { LocalModelNeeded, useInstruction } from "./ResumeEditor.tsx";
import { Button, day, Empty, Field, ResumeSheet, Segmented, Select, useAction } from "./ui.tsx";

type Draft = { name: string; detail: string; weight: number };
type SetPosition = (position: PositionDetail) => void;

export const versionOptions = (resumes: Resume[], positionId: string): [string, string][] =>
  resumes
    // Another position's tailored text would be a confusing starting point, so this role's versions and general ones come first.
    .toSorted((a, b) => Number(b.positionId === positionId) - Number(a.positionId === positionId) || Number(a.kind === "tailored") - Number(b.kind === "tailored"))
    .flatMap((resume) => resume.versions.toReversed().map((version) => [version.id, version.label] as [string, string]));

export function Match({ position, set, go }: { position: PositionDetail; set: SetPosition; go: (path: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [shownId, setShown] = useState("");
  const review = position.reviews.find((r) => r.id === shownId) ?? position.reviews[0];
  const resumes = useApi<Resume[]>("/api/resumes");

  if (position.criteria.length === 0 || editing) {
    return <CriteriaEditor position={position} onCancel={position.criteria.length > 0 ? () => setEditing(false) : undefined} onSaved={(next) => { set(next); setEditing(false); }} />;
  }
  if (!resumes.data) return null;
  if (resumes.data.length === 0) {
    return (
      <Empty title="Save a résumé first">
        <p>The match compares a saved résumé version with this posting.</p>
        <Button tone="primary" onClick={() => go("/resume")}>Create your general résumé</Button>
      </Empty>
    );
  }
  if (!review || scoring) {
    return (
      <Score
        position={position} resumes={resumes.data} onEditCriteria={() => { setScoring(false); setEditing(true); }}
        onCancel={review ? () => setScoring(false) : undefined} onSaved={(next) => { set(next); setScoring(false); setShown(""); }}
      />
    );
  }
  return (
    <section className="stack-lg">
      <div className="row between">
        <div>
          <p className="score-large"><b>{review.points}</b> of {review.outOf} points</p>
          <p className="muted">{review.version} · {review.method === "manual" ? "scored by you" : `scored by ${review.model} on this computer`} · {day(review.createdAt)}</p>
        </div>
        <div className="row">
          <Button onClick={() => setEditing(true)}>Edit criteria</Button>
          <Button onClick={() => setScoring(true)}>Score again</Button>
          <Button tone="primary" onClick={() => go(`/position/${position.id}/tailor`)}>Tailor the résumé</Button>
        </div>
      </div>
      <p className="muted small">Points show how much of this posting your résumé backs with a quoted passage. They do not predict an interview or an offer.</p>
      <Results review={review} />
      {position.reviews.length > 1 && (
        <Select
          label="Earlier scores" value={review.id} onChange={setShown}
          options={position.reviews.map((r) => [r.id, `${r.points}/${r.outOf} · ${r.version} · ${day(r.createdAt)}`] as [string, string])}
        />
      )}
    </section>
  );
}

function Results({ review }: { review: MatchReview }) {
  return (
    <ul className="results">
      {review.results.map((result) => (
        <li key={result.criterionId}>
          <div className="row between">
            <h3>{result.name}</h3>
            <span className="result-points">{result.points}/{result.weight}</span>
          </div>
          <div className="meter" aria-hidden="true"><i style={{ width: `${(result.points / result.weight) * 100}%` }} /></div>
          {result.evidence.map((quote, index) => <blockquote key={index}>{quote}</blockquote>)}
          {result.rejected.length > 0 && <p className="warning">Not found in {review.version}, so it earned nothing: {result.rejected.map((quote) => `“${quote}”`).join(", ")}</p>}
          {result.gap ? <p className="gap"><b>Gap</b> {result.gap}</p> : result.evidence.length === 0 && <p className="gap"><b>Gap</b> No passage supports this yet.</p>}
        </li>
      ))}
    </ul>
  );
}

function CriteriaEditor({ position, onSaved, onCancel }: { position: PositionDetail; onSaved: SetPosition; onCancel: (() => void) | undefined }) {
  const [rows, setRows] = useState<Draft[]>(position.criteria.map(({ name, detail, weight }) => ({ name, detail, weight })));
  const { busy, act } = useAction();
  const change = (index: number, part: Partial<Draft>) => setRows(rows.map((row, i) => (i === index ? { ...row, ...part } : row)));
  const total = rows.reduce((sum, row) => sum + (row.weight || 0), 0);
  const draft = () =>
    act("draft", async () => {
      const found = await api<Draft[]>("GET", `/api/positions/${position.id}/criteria/draft`);
      if (found.length === 0) throw new Error("The posting text has no clear list of requirements. Add the criteria yourself.");
      setRows(found);
    });
  return (
    <section className="stack-lg">
      <header>
        <h2>What this posting asks for</h2>
        <p className="muted">List what matters and how many points each is worth. The score shows which of them your résumé backs with evidence.</p>
      </header>
      {rows.length === 0 ? (
        <div className="row">
          <Button tone="primary" disabled={!!busy} onClick={draft}>Draft from the posting</Button>
          <Button onClick={() => setRows([{ name: "", detail: "", weight: 4 }])}>Start empty</Button>
        </div>
      ) : (
        <form className="stack" onSubmit={(event) => { event.preventDefault(); void act("save", async () => onSaved(await api("PUT", `/api/positions/${position.id}/criteria`, { criteria: rows }))); }}>
          <ul className="criteria">
            {rows.map((row, index) => (
              <li key={index}>
                <Field label={`Criterion ${index + 1}`}>{(id) => <input id={id} value={row.name} required onChange={(event) => change(index, { name: event.target.value })} />}</Field>
                <Field label="Points">{(id) => <input id={id} type="number" min={1} max={10} required value={row.weight || ""} onChange={(event) => change(index, { weight: Number(event.target.value) })} />}</Field>
                <Button tone="quiet" aria-label={`Remove criterion ${index + 1}`} onClick={() => setRows(rows.filter((_, i) => i !== index))}>Remove</Button>
                <Field label="Detail" className="criterion-detail">{(id) => <textarea id={id} rows={2} value={row.detail} onChange={(event) => change(index, { detail: event.target.value })} />}</Field>
              </li>
            ))}
          </ul>
          <div className="row">
            <Button onClick={() => setRows([...rows, { name: "", detail: "", weight: 2 }])}>Add criterion</Button>
            <Button tone="primary" type="submit" disabled={!!busy}>Save criteria</Button>
            {onCancel && <Button tone="quiet" onClick={onCancel}>Cancel</Button>}
            <span className="muted">{total} points in total</span>
          </div>
        </form>
      )}
    </section>
  );
}

function Score({ position, resumes, onEditCriteria, onCancel, onSaved }: {
  position: PositionDetail; resumes: Resume[]; onEditCriteria: () => void; onCancel: (() => void) | undefined; onSaved: SetPosition;
}) {
  const options = versionOptions(resumes, position.id);
  const [versionId, setVersion] = useState(options[0]![0]);
  const ai = useApi<AiStatus>("/api/ai");
  const [method, setMethod] = useState<"self" | "local">("self");
  const version = useApi<{ body: string; label: string }>(`/api/versions/${versionId}`);
  return (
    <section className="stack-lg">
      <div className="row between end">
        <div className="filters">
          <Select label="Résumé version" value={versionId} onChange={setVersion} options={options} />
          <Segmented label="Who scores" value={method} onChange={setMethod} options={[["self", "Score it yourself"], ["local", "Local model"]]} />
        </div>
        <div className="row">
          <Button onClick={onEditCriteria}>Edit criteria</Button>
          {onCancel && <Button tone="quiet" onClick={onCancel}>Cancel</Button>}
        </div>
      </div>
      {method === "local" ? (
        <LocalScore position={position} versionId={versionId} ai={ai.data} onSaved={onSaved} />
      ) : (
        <div className="editor">
          <SelfScore key={versionId} position={position} versionId={versionId} onSaved={onSaved} />
          <ResumeSheet body={version.data?.body ?? ""} />
        </div>
      )}
    </section>
  );
}

function LocalScore({ position, versionId, ai, onSaved }: { position: PositionDetail; versionId: string; ai: AiStatus | null; onSaved: SetPosition }) {
  const instruction = useInstruction("match");
  const { busy, act } = useAction();
  return (
    <div className="stack narrow">
      {instruction.fields}
      <LocalModelNeeded status={ai} />
      <div className="row">
        <Button
          tone="primary" disabled={!!busy || ai?.state !== "ready"}
          onClick={() => act("score", async () => onSaved(await api("POST", `/api/positions/${position.id}/reviews/local`, { resumeVersionId: versionId, instruction: instruction.text })))}
        >{busy ? "Scoring on this computer…" : "Score the match"}</Button>
        {busy && <span className="muted small">A local model can take a few minutes.</span>}
      </div>
    </div>
  );
}

type Mark = { points: number; evidence: string; gap: string };

function SelfScore({ position, versionId, onSaved }: { position: PositionDetail; versionId: string; onSaved: SetPosition }) {
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const { busy, act } = useAction();
  const mark = (criterion: Criterion): Mark => marks[criterion.id] ?? { points: 0, evidence: "", gap: "" };
  const change = (criterion: Criterion, part: Partial<Mark>) => setMarks({ ...marks, [criterion.id]: { ...mark(criterion), ...part } });
  const quote = (criterion: Criterion) => {
    const selected = window.getSelection()?.toString().trim().replace(/\s*\n+\s*/g, "\n");
    if (selected) change(criterion, { evidence: [mark(criterion).evidence, selected].filter(Boolean).join("\n") });
  };
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        void act("save", async () => onSaved(await api("POST", `/api/positions/${position.id}/reviews`, {
          resumeVersionId: versionId,
          assessments: position.criteria.map((criterion) => {
            const { points, evidence, gap } = mark(criterion);
            return { criterionId: criterion.id, points, evidence: evidence.split("\n"), gap };
          }),
        })));
      }}
    >
      <p className="muted">Select a passage in the résumé, then press Quote selection. Points count only with a quote that appears in this version.</p>
      <ul className="criteria">
        {position.criteria.map((criterion) => {
          const { points, evidence, gap } = mark(criterion);
          return (
            <li key={criterion.id} className="scoring">
              <div className="row between top-aligned">
                <div><h3>{criterion.name}</h3>{criterion.detail !== criterion.name && <p className="muted small">{criterion.detail}</p>}</div>
                <div className="points-entry">
                  <input type="number" min={0} max={criterion.weight} value={points} aria-label={`Points for ${criterion.name}`} onChange={(event) => change(criterion, { points: Number(event.target.value) })} />
                  <span>/ {criterion.weight}</span>
                </div>
              </div>
              <Field label="Evidence, one quote per line">{(id) => <textarea id={id} rows={2} value={evidence} onChange={(event) => change(criterion, { evidence: event.target.value })} />}</Field>
              <div>
                {/* Pressing the button must not clear the selection it is about to read. */}
                <Button small onMouseDown={(event) => event.preventDefault()} onClick={() => quote(criterion)}>Quote selection</Button>
              </div>
              <Field label="Gap">{(id) => <input id={id} value={gap} placeholder="What is missing or thin" onChange={(event) => change(criterion, { gap: event.target.value })} />}</Field>
            </li>
          );
        })}
      </ul>
      <div><Button tone="primary" type="submit" disabled={!!busy}>Save score</Button></div>
    </form>
  );
}
