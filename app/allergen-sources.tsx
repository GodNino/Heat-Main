"use client";
// Where an allergen comes from (Dec 2026): on the dish card, each allergen with a confirmed source shows
// "from Snow crab" and opens to say whether it can be left out; in the dish editor, a manager confirms the
// sources HEAT suggests. The rules live in lib/allergen-sources.ts.
import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { allergenBadge } from "@/lib/menu-summary";
import { fromLine, leaveOutLine, readSources, sourceChoices, sourceOf, suggestSources, type AllergenSource, type AllergenSources, type LeaveOut } from "@/lib/allergen-sources";
import { isCC } from "@/lib/allergies";
import type { MenuItem } from "@/lib/menu";

/** The allergen list on the dish card. Without any confirmed source it is the list it always was. */
export function AllergenList({item}: {item: MenuItem}) {
  const sources = useMemo(() => readSources(item.details, item.allergens), [item.details, item.allergens]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  if (!sources.list.length) return <ul>{item.allergens.map((note, i) => { const badge = allergenBadge(note); return <li key={i} className={badge.cc ? "cross-contact" : ""}><strong>{badge.code}</strong><span aria-hidden="true"> · </span>{badge.text}</li>; })}</ul>;
  const flip = (i: number) => setOpen(now => { const next = new Set(now); if (next.has(i)) next.delete(i); else next.add(i); return next; });
  return <div className="as-list">
    {item.allergens.map((note, i) => {
      const badge = allergenBadge(note), source = sourceOf(sources, note), from = fromLine(source);
      const head = <><strong className={`as-code${badge.cc ? " cc" : ""}`}>{badge.code}</strong><span className="as-what">{badge.text}</span>{from && <span className={`as-from${source?.from.length ? "" : " as-from-why"}`}>{source?.from.length ? <><span>from </span><span data-no-translate>{source.from.join(", ")}</span></> : <span data-no-translate>{from}</span>}</span>}</>;
      if (!source) return <div key={i} className="as-row as-still">{head}</div>;
      const out = leaveOutLine(source);
      return <div key={i}>
        <button type="button" className="as-row" aria-expanded={open.has(i)} onClick={() => flip(i)}>{head}<ChevronRight size={14} className="as-chev" aria-hidden="true" /></button>
        {open.has(i) && <div className="as-detail">
          {source.from.map(f => <p key={f} className="as-line"><b data-no-translate>{f}</b></p>)}
          {source.why && <p className="as-line">{source.why}</p>}
          {out && <p className={`as-verdict ${source.out}`}>{out}</p>}
        </div>}
      </div>;
    })}
    {sources.by && <p className="as-by">Sources confirmed by <span data-no-translate>{sources.by}</span>{sources.on ? ` · ${new Date(`${sources.on}T12:00:00`).toLocaleDateString(undefined, {month: "short", day: "numeric"})}` : ""}</p>}
  </div>;
}

/** The ingredients line with the ones that carry a confirmed allergen underlined in lime. */
export function IngredientsLine({item}: {item: MenuItem}) {
  const hits = useMemo(() => new Set(readSources(item.details, item.allergens).list.flatMap(s => s.from.map(f => f.toLowerCase()))), [item.details, item.allergens]);
  const end = item.ingredients.length && !/[.!?]$/.test(item.ingredients.at(-1)!) ? "." : "";
  if (!hits.size) return <>{item.ingredients.join(", ")}{end}</>;
  return <>{item.ingredients.map((name, i) => <span key={i}>{i > 0 && ", "}{hits.has(name.trim().toLowerCase()) ? <mark className="as-hit">{name}</mark> : name}</span>)}{end}</>;
}

type Draft = {from: string[]; out: LeaveOut | ""; why: string};

/**
 * The editor's "Where each allergen comes from": one block per allergen note. HEAT's suggestions are picked to
 * start with, but a block is only saved once someone answers "Can it be left out?" (or, for cross-contact,
 * says where it comes from), so a guess is never shown to the team as if the kitchen had confirmed it.
 */
export function AllergenSourcesEditor({notes, ingredients, description, initial, onChange}: {
  notes: string[]; ingredients: string[]; description: string; initial: AllergenSources; onChange: (list: AllergenSource[]) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => Object.fromEntries(initial.list.map(s => [s.note.toLowerCase(), {from: s.from, out: s.out, why: s.why}])));
  const choices = sourceChoices(ingredients, description);
  const draftOf = (note: string): Draft => drafts[note.toLowerCase()] ?? {from: suggestSources(note, ingredients, description), out: "", why: ""};
  const [touched, setTouched] = useState(false);
  const set = (note: string, change: Partial<Draft>) => {
    setTouched(true);
    setDrafts(now => ({...now, [note.toLowerCase()]: {...(now[note.toLowerCase()] ?? {from: suggestSources(note, ingredients, description), out: "", why: ""}), ...change}}));
  };
  // What would be saved, sent up whenever an answer or the allergen list changes (only once someone answered).
  const key = notes.join("\n");
  useEffect(() => {
    if (!touched) return;
    onChange(notes.map(n => ({note: n, ...draftOf(n)})).filter(s => s.out || (isCC(s.note) && s.why.trim())));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, touched, key]);
  if (!notes.length) return null;
  return <section className="panel mb-5 p-4 as-editor" aria-label="Where each allergen comes from">
    <p className="eyebrow muted mb-1">Where each allergen comes from</p>
    <p className="muted mb-4 text-xs">HEAT picks what it finds in the ingredients and sauces. Check it, then answer “Can it be left out?”. Only answered allergens are shown to the team.</p>
    {notes.map(note => {
      const badge = allergenBadge(note), draft = draftOf(note), suggested = suggestSources(note, ingredients, description);
      const options = [...new Set([...choices, ...draft.from])];
      return <div key={note} className="as-block">
        <p className="as-block-head"><strong className={`as-code${badge.cc ? " cc" : ""}`}>{badge.code}</strong><span>{badge.text}</span></p>
        {!isCC(note) && <p className="muted text-xs">{suggested.length ? <>HEAT found it in: <b data-no-translate>{suggested.join(", ")}</b></> : "HEAT didn't find it in the ingredients. Pick what it comes from."}</p>}
        {!isCC(note) && <div className="as-pills" role="group" aria-label={`What ${badge.text} comes from`}>
          {options.map(option => <button key={option} type="button" className="as-pill" aria-pressed={draft.from.includes(option)} onClick={() => set(note, {from: draft.from.includes(option) ? draft.from.filter(f => f !== option) : [...draft.from, option]})}><span data-no-translate>{option}</span></button>)}
        </div>}
        {(isCC(note) || draft.why) && <input className="as-why" value={draft.why} maxLength={200} placeholder={isCC(note) ? "Where it comes from, e.g. Fried in the same oil as the shrimp tempura" : "Anything else, e.g. In the marinade"} onChange={e => set(note, {why: e.target.value})} />}
        {!isCC(note) && !draft.why && <button type="button" className="as-add-why" onClick={() => set(note, {why: " "})}>+ Something not in the list</button>}
        <p className="as-q">Can it be left out?</p>
        <div className="category-tabs as-seg" role="group" aria-label={`Can ${badge.text} be left out?`}>
          {([["yes", "Yes"], ["no", "No"], ["ask", "Ask the kitchen"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={draft.out === value} onClick={() => set(note, {out: draft.out === value ? "" : value})}>{label}</button>)}
        </div>
      </div>;
    })}
  </section>;
}
