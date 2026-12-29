"use client";
// Add an allergen in the dish editor (Diego, Dec 29): type to search HEAT's one list and tap the right one, so a
// dish never gets "shellfish", "SHELLFISH" and "shelfish" as three things. What isn't on the list can still be
// added as typed: a real allergy must never be left off because HEAT doesn't know the word.
import { useId, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { allergenCode } from "@/lib/allergies";
import { allergenNote, hasAllergen, searchAllergens } from "@/lib/allergen-search";

export function AllergenPicker({notes, text, onText, onAdd, onDone}: {notes: string[]; text: string; onText: (text: string) => void; onAdd: (note: string) => void; onDone: () => void}) {
  const [cross, setCross] = useState(false);
  const [at, setAt] = useState(0);
  const list = useId();
  const found = searchAllergens(text), typed = text.trim();
  const add = (note: string) => { onAdd(note); onText(""); setAt(0); };
  const pick = (name: string) => { if (!hasAllergen(notes, name, cross)) add(allergenNote(name, cross)); };
  const own = typed && !found.some(m => !m.guess) ? typed.charAt(0).toUpperCase() + typed.slice(1) : "";
  return <div className="ap">
    <div className="fs-chips" role="group" aria-label="How it gets in the dish">
      <button type="button" className="fs-chip" aria-pressed={!cross} onClick={() => setCross(false)}>In the dish</button>
      <button type="button" className="fs-chip" aria-pressed={cross} onClick={() => setCross(true)}>Cross-contamination</button>
    </div>
    <label className="ap-box"><Search size={16} aria-hidden="true" />
      <input autoFocus role="combobox" aria-expanded="true" aria-controls={list} aria-activedescendant={found[at] ? `${list}-${at}` : undefined} aria-label="Search allergens" autoComplete="off" autoCorrect="off" spellCheck={false}
        value={text} maxLength={60} placeholder="Search, e.g. shellfish" onChange={e => { onText(e.target.value); setAt(0); }}
        onKeyDown={e => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const next = Math.max(0, Math.min(found.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))); setAt(next); document.getElementById(`${list}-${next}`)?.scrollIntoView({block: "nearest"}); }
          else if (e.key === "Enter") { e.preventDefault(); if (typed && found[at]) pick(found[at].name); }
          else if (e.key === "Escape") { e.stopPropagation(); onDone(); }
        }} /></label>
    {found[0]?.guess && <p className="muted text-xs">Did you mean one of these?</p>}
    {found.length > 0 && <ul id={list} role="listbox" aria-label="Allergens" className="ap-list">
      {found.map((m, i) => { const have = hasAllergen(notes, m.name, cross);
        return <li key={m.name} id={`${list}-${i}`} role="option" aria-selected={!!typed && i === at} aria-disabled={have} onClick={() => pick(m.name)}>
          <strong className="as-code" data-no-translate>{allergenCode(m.name)}</strong><b>{m.name}</b>{m.word && <small data-no-translate>{m.word}</small>}
          {have ? <span className="ap-have"><Check size={14} aria-hidden="true" /><span>Already added</span></span> : <Plus size={16} aria-hidden="true" className="ap-plus" />}</li>; })}
    </ul>}
    {own && <div className="ap-own"><p className="muted text-xs">{found.length ? "None of these?" : "It isn't on the list. Check the spelling first."}</p>
      <button type="button" className="btn secondary" onClick={() => add(cross ? `${own} (cross-contamination)` : own)}><Plus size={14} aria-hidden="true" /><span>Add as written:</span><span data-no-translate>{own}</span></button></div>}
    <div><button type="button" className="btn secondary" onClick={onDone}>Done</button></div>
  </div>;
}
