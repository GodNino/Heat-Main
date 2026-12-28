"use client";

// Training > one person > Assign study (option A, Gaby, Dec 16). A manager ticks the dishes this person
// should study and assigns them with one button at the bottom, where the due date and note also sit.
// Each dish has one small tag (Quiz changed, a low score, New, Assigned) instead of a sentence and a button.
// The list starts on "To review", but every dish on the menu is reachable (New, All, or the search).
import { useState, type ReactNode } from "react";
import { DayPill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { Check, Search } from "lucide-react";
import type { MenuItem } from "@/lib/menu";
import { categoryOf, contentTypeOf } from "@/lib/categories";

export type DishGroup = {key: string; heading: string; items: MenuItem[]};
export type DishScore = {text: string; tone: "changed" | "practice" | "passed"};
// Standards and Our story topics can be assigned too (087): read once they're opened.
export type StudyPage = {id: string; name: string; section: string; tag?: DishScore; given?: boolean};
export type PickedPages = {sops: string[]; stories: string[]};
type Tab = "menu" | "standard" | "story";
// A section chip (Ceviches, Brasa…) shows only that section; its key is the library and the section name.
export type Show = "practice" | "new" | "all" | `section:${string}`;
// Past this many dishes at once, Assign asks once more, so a stray "Select all" cannot flood someone's phone.
const CONFIRM_FROM = 8;

const dishKey = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function AssignDishes({items, practiceIds, quizzedIds, scores, assignedIds, busy, group, onAssign, onNext, newLabel = "New", start = "practice", pages, title = "Assign study"}: {title?: ReactNode; 
  items: MenuItem[];
  practiceIds: ReadonlySet<string>;
  quizzedIds: ReadonlySet<string>;
  scores: ReadonlyMap<string, DishScore>;
  assignedIds: ReadonlySet<string>;
  busy: boolean;
  group: (list: MenuItem[]) => DishGroup[];
  onAssign: (ids: string[], note: string, due: string, pages: PickedPages) => Promise<void>;
  // For the whole team (Dashboard › Training): the bar's button goes on to choosing who, and the due date
  // and note are asked there instead.
  onNext?: (ids: string[], pages: PickedPages) => void;
  // Standards and Our story, for their own tabs; left out, only the menu shows.
  pages?: {standard: StudyPage[]; story: StudyPage[]};
  newLabel?: string;
  start?: Show;
}) {
  const [show, setShow] = useState<Show>(start);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [extras, setExtras] = useState(false);
  const [note, setNote] = useState("");
  const [due, setDue] = useState("");
  const [sure, setSure] = useState(false);
  const [tab, setTab] = useState<Tab>("menu");
  const [pickedPages, setPickedPages] = useState<ReadonlySet<string>>(new Set());
  const newCount = items.filter(item => !quizzedIds.has(item.id)).length;
  const practiceCount = items.filter(item => practiceIds.has(item.id)).length;
  const needle = dishKey(search);
  // Typing in the search looks at the whole menu, whichever chip is lit, so no dish can be hidden by a filter.
  const sectionKey = (item: MenuItem) => `section:${contentTypeOf(item)}\u0000${categoryOf(item)}`;
  // Every section on the menu, in menu order (the groups already are), with how many of its dishes can still be given.
  const sections: {key: Show; name: string; ids: string[]}[] = [];
  for (const g of group(items)) for (const item of g.items) {
    const key = sectionKey(item) as Show;
    let s = sections.find(x => x.key === key);
    if (!s) { s = {key, name: categoryOf(item), ids: []}; sections.push(s); }
    if (!assignedIds.has(item.id)) s.ids.push(item.id);
  }
  const shown = items.filter(item => needle ? dishKey(item.name).includes(needle) : show === "all" ? true : show === "new" ? !quizzedIds.has(item.id) : show === "practice" ? practiceIds.has(item.id) : sectionKey(item) === show);
  const groups = group(shown);
  const open = shown.filter(item => !assignedIds.has(item.id));
  const allPicked = open.length > 0 && open.every(item => picked.has(item.id));
  const chips: [Show, string][] = [...(onNext ? [] : [["practice", `To review · ${practiceCount}`]] as [Show, string][]), ["new", `${newLabel} · ${newCount}`], ["all", "All"]];
  const pagePicks = (): PickedPages => ({sops: [...pickedPages].filter(k => k.startsWith("standard:")).map(k => k.slice(9)), stories: [...pickedPages].filter(k => k.startsWith("story:")).map(k => k.slice(6))});
  const count = picked.size + pickedPages.size;
  // "3 dishes selected", or "4 selected" once standards or story topics are in.
  const countText = pickedPages.size ? `${count} selected` : count === 1 ? "1 dish selected" : `${count} dishes selected`;
  function togglePage(key: string) {
    setSure(false);
    setPickedPages(current => {const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next;});
  }
  function toggle(id: string) {
    setSure(false);
    setPicked(current => {const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next;});
  }
  function pickAll() {
    setSure(false);
    setPicked(current => {const next = new Set(current); for (const item of open) if (allPicked) next.delete(item.id); else next.add(item.id); return next;});
  }
  // Tap a section: show it and tick every dish in it that isn't assigned yet. Tap it again with all ticked: untick them.
  function pickSection(section: {key: Show; ids: string[]}) {
    setSearch(""); setSure(false);
    const all = section.ids.length > 0 && section.ids.every(id => picked.has(id));
    setPicked(current => {const next = new Set(current); for (const id of section.ids) if (all && show === section.key) next.delete(id); else next.add(id); return next;});
    setShow(section.key);
  }
  async function give() {
    setSure(false);
    await onAssign([...picked], note, due, pagePicks());
    setPicked(new Set()); setPickedPages(new Set()); setNote(""); setDue(""); setExtras(false);
  }
  const tag = (item: MenuItem) => {
    if (assignedIds.has(item.id)) return <span className="ad-tag assigned">Assigned</span>;
    const score = scores.get(item.id);
    if (score) return <span className={`ad-tag ${score.tone}`}>{score.text}</span>;
    return <span className="ad-tag new">New</span>;
  };
  return <section className="panel assign-dishes" aria-label="Assign study">
    <h2 className="assign-dishes-title">{title}</h2>
    {pages && (pages.standard.length > 0 || pages.story.length > 0) && <div className="category-tabs ad-tabs" role="group" aria-label="What to study">
      {([["menu", "Menu"], ...(pages.standard.length ? [["standard", "Standards"]] : []), ...(pages.story.length ? [["story", "Our story"]] : [])] as [Tab, string][]).map(([key, text]) => {
        const n = key === "menu" ? picked.size : [...pickedPages].filter(k => k.startsWith(`${key}:`)).length;
        return <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{n ? `${text} · ${n}` : text}</button>;
      })}
    </div>}
    {tab !== "menu" && pages ? <PageList list={pages[tab]} kind={tab} picked={pickedPages} busy={busy} onToggle={togglePage} /> : <>
    <div className="dish-picker-field">
      <Search size={18} aria-hidden="true" className="dish-picker-lens" />
      <input type="search" autoComplete="off" aria-label="Search menu items to assign" placeholder="Search dishes" value={search} style={{paddingLeft: 44}} onChange={event => setSearch(event.target.value)} onKeyDown={event => {if (event.key === "Enter") event.preventDefault();}} />
    </div>
    <div className="category-tabs" role="group" aria-label="Show">
      {chips.map(([key, text]) => <button key={key} type="button" aria-pressed={!needle && show === key} onClick={() => {setSearch(""); setSure(false); setShow(key);}}>{text}</button>)}
    </div>
    {sections.length > 1 && <div className="ad-sections" role="group" aria-label="Pick a whole section">
      <p className="muted">Pick a section to tick all of it:</p>
      <div className="ad-sections-row">{sections.map(section => {
        const all = section.ids.length > 0 && section.ids.every(id => picked.has(id));
        return <button key={section.key} type="button" className="word-chip" aria-pressed={!needle && show === section.key} disabled={busy || !section.ids.length} onClick={() => pickSection(section)}>{all ? <Check size={14} strokeWidth={3} aria-hidden="true" /> : null}{`${section.name} · ${section.ids.length}`}</button>;
      })}</div>
    </div>}
    {groups.length ? <div className="assign-dishes-list">{groups.map((section, index) => <div key={section.key}>
      <div className="ad-head"><p className="eyebrow muted">{section.heading}</p>{index === 0 && open.length > 1 && <button type="button" className="ad-all" disabled={busy} onClick={pickAll}>{allPicked ? "Unselect all" : `Select all ${open.length}`}</button>}</div>
      <ul>{section.items.map(item => {
        const given = assignedIds.has(item.id);
        const on = picked.has(item.id);
        return <li key={item.id}>
          <label className={`ad-row${given ? " given" : ""}`}>
            <input type="checkbox" className="ad-check" checked={on} disabled={busy || given} onChange={() => toggle(item.id)} aria-label={given ? `${item.name}, already assigned` : `Assign ${item.name}`} />
            <span className="ad-box" aria-hidden="true">{on && <Check size={14} strokeWidth={3} />}</span>
            <b>{item.name}</b>
            {tag(item)}
          </label>
        </li>;
      })}</ul>
    </div>)}</div> : <p className="muted assign-dishes-empty">{needle ? `No dish called “${search.trim()}”.` : show === "new" ? "Every menu item has a completed quiz." : show === "practice" ? "Nothing needs practice." : "No dishes on this menu yet."}</p>}
    </>}
    <div className={`ad-bar${count ? " on" : ""}`}>
      {count > 0 && extras && <div className="ad-extras">
        <label>Due date (optional)<DayPill label="Due date (optional)" value={due} blank="No due date" choices={daysAhead(due, 120)} onChange={setDue} /></label>
        <label>Note (optional)<input maxLength={200} value={note} onChange={event => setNote(event.target.value)} /></label>
      </div>}
      {onNext ? !count ? <p className="muted ad-hint">Tick the dishes your team should study.</p>
        : <div className="ad-line">
          <span className="ad-count"><b>{countText}</b><small>Choose who next</small></span>
          <button type="button" className="btn" disabled={busy} onClick={() => onNext([...picked], pagePicks())}>Next: who?</button>
        </div>
      : !count ? <p className="muted ad-hint">Tick the dishes you want this person to study.</p>
        : sure ? <div className="ad-line">
          <span className="ad-count">{pickedPages.size ? `Assign ${count} to this person?` : `Assign ${count} dishes to this person?`}</span>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => setSure(false)}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void give()}>Yes, assign</button>
        </div>
        : <div className="ad-line">
          <span className="ad-count"><b>{countText}</b>{(due || note) && <small>{[due && `Due ${new Date(`${due}T12:00:00`).toLocaleDateString(undefined, {month: "short", day: "numeric"})}`, note && "Note added"].filter(Boolean).join(" · ")}</small>}</span>
          <button type="button" className="btn secondary" aria-expanded={extras} onClick={() => setExtras(!extras)}>Due date · note</button>
          <button type="button" className="btn" disabled={busy} onClick={() => count >= CONFIRM_FROM ? setSure(true) : void give()}>{`Assign ${count}`}</button>
        </div>}
    </div>
  </section>;
}

// One tab of Standards or Our story: by section, a box each, and a tag (Read / Not read / Assigned).
function PageList({list, kind, picked, busy, onToggle}: {list: StudyPage[]; kind: Tab; picked: ReadonlySet<string>; busy: boolean; onToggle: (key: string) => void}) {
  const sections = [...new Set(list.map(p => p.section.trim()))];
  return <div className="assign-dishes-list">{sections.map(name => <div key={name || "-"}>
    <div className="ad-head"><p className="eyebrow muted">{name || (kind === "standard" ? "Everything else" : "Our story")}</p></div>
    <ul>{list.filter(p => p.section.trim() === name).map(p => {
      const key = `${kind}:${p.id}`, on = picked.has(key);
      return <li key={p.id}><label className={`ad-row${p.given ? " given" : ""}`}>
        <input type="checkbox" className="ad-check" checked={on} disabled={busy || p.given} onChange={() => onToggle(key)} aria-label={p.given ? `${p.name}, already assigned` : `Assign ${p.name}`} />
        <span className="ad-box" aria-hidden="true">{on && <Check size={14} strokeWidth={3} />}</span>
        <b>{p.name}</b>
        {p.given ? <span className="ad-tag assigned">Assigned</span> : p.tag ? <span className={`ad-tag ${p.tag.tone}`}>{p.tag.text}</span> : null}
      </label></li>;
    })}</ul>
  </div>)}</div>;
}
