"use client";
// Where an allergen comes from (Dec 2026): on the dish card, each allergen with a confirmed source shows
// opens to say where it comes from and whether it can be left out; in the dish editor, a manager confirms the
// sources HEAT suggests. The rules live in lib/allergen-sources.ts.
import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { allergenBadge } from "@/lib/menu-summary";
import { leaveOutLine, readSources, same, uniqueNames, sourceChoices, sourceOf, suggestSources, type AllergenSource, type AllergenSources, type LeaveOut } from "@/lib/allergen-sources";
import { isCC } from "@/lib/allergies";
import type { MenuItem } from "@/lib/menu";

/**
 * The allergen list on the dish card. Without any confirmed source it is the list it always was. With sources,
 * every row is just the code and the allergen; a tap opens where it comes from and whether it can be left out
 * (or says it isn't confirmed yet).
 */
export function AllergenList({item}: {item: MenuItem}) {
  const sources = useMemo(() => readSources(item.details, item.allergens), [item.details, item.allergens]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  if (!sources.list.length) return <ul>{item.allergens.map((note, i) => { const badge = allergenBadge(note); return <li key={i} className={badge.cc ? "cross-contact" : ""}><strong>{badge.code}</strong><span aria-hidden="true"> · </span>{badge.text}</li>; })}</ul>;
  const flip = (i: number) => setOpen(now => { const next = new Set(now); if (next.has(i)) next.delete(i); else next.add(i); return next; });
  return <div className="as-list">
    {item.allergens.map((note, i) => {
      const badge = allergenBadge(note), source = sourceOf(sources, note), out = source ? leaveOutLine(source) : "";
      return <div key={i}>
        <button type="button" className="as-row" aria-expanded={open.has(i)} onClick={() => flip(i)}><strong className={`as-code${badge.cc ? " cc" : ""}`}>{badge.code}</strong><span className="as-what">{badge.text}</span><ChevronRight size={14} className="as-chev" aria-hidden="true" /></button>
        {open.has(i) && <div className="as-detail">
          {source?.from.length ? <p className="as-line"><span>Comes from</span> <b data-no-translate>{source.from.join(", ")}</b></p> : null}
          {source?.why.trim() ? <p className="as-line" data-no-translate>{source.why}</p> : null}
          {source ? (out && <p className={`as-verdict ${source.out}`}>{out}</p>) : <p className="as-verdict ask">Where it comes from isn't confirmed yet. Ask the kitchen.</p>}
        </div>}
      </div>;
    })}
    <p className="as-by">{sources.by && <><span>Confirmed by</span> <span data-no-translate>{sources.by}</span>{sources.on ? ` · ${new Date(`${sources.on}T12:00:00`).toLocaleDateString(undefined, {month: "short", day: "numeric"})}` : ""}. </>}<span>Always confirm with the kitchen before answering a guest.</span></p>
  </div>;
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
      const options = uniqueNames([...choices, ...draft.from]);
      const picked = (option: string) => draft.from.some(f => same(f, option));
      return <div key={note} className="as-block">
        <p className="as-block-head"><strong className={`as-code${badge.cc ? " cc" : ""}`}>{badge.code}</strong><span>{badge.text}</span></p>
        {!isCC(note) && <p className="muted text-xs">{suggested.length ? <>HEAT found it in: <b data-no-translate>{suggested.join(", ")}</b></> : "HEAT didn't find it in the ingredients. Pick what it comes from."}</p>}
        {!isCC(note) && <div className="as-pills" role="group" aria-label={`What ${badge.text} comes from`}>
          {options.map(option => <button key={option} type="button" className="as-pill" aria-pressed={picked(option)} onClick={() => set(note, {from: picked(option) ? draft.from.filter(f => !same(f, option)) : [...draft.from, option]})}><span data-no-translate>{option}</span></button>)}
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
