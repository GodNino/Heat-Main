"use client";
// The Binder (mockup docs/mockups/paginas-al-dia.html, Dec 2026): Our story, Standards and the Glossary in one
// place, named after the restaurant ("Osaka Binder"). One menu entry, chips to move between the parts, and a
// home with what was assigned to read, the three parts, and one search across all of them.
import { BadgeCheck, BookOpen, ChevronRight, Languages, Search } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import type { CustomTerm } from "@/lib/glossary";

export type BinderPart = "home" | "story" | "standards" | "words" | "guides";
export type BinderOpen = {part: BinderPart; id?: string; term?: string};
type Topic = {id: string; title: string; body: string; section: string};
type Sop = {id: string; name: string; why: string; steps: string[]; section: string};
type Reading = {kind: "standard" | "story"; ref_id: string; read_at: string | null};

// "Osaka - Miami" → "Osaka Binder". The first word of the restaurant's name.
export const binderName = (restaurant: string) => `${(restaurant.trim().split(/[\s\-–·|,]+/)[0] || "HEAT")} Binder`;

// The title, the (i) and the chips, the same on every part of the Binder.
export function BinderBar({restaurantName, part, counts, onPart, info, action}: {
  restaurantName: string; part: BinderPart; counts: Partial<Record<BinderPart, number>>; onPart: (part: BinderPart) => void; info: ReactNode; action?: ReactNode;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const chips: [BinderPart, string][] = [["home", "All"], ["story", "Our story"], ["standards", "Standards"], ["words", "Words"], ["guides", "Guides"]];
  return <div className="binder-bar">
    <p className="eyebrow muted">Menu &amp; training</p>
    <div className="binder-title">
      <h1 className="text-2xl font-semibold tracking-tight" data-no-translate>{binderName(restaurantName)}</h1>
      <button type="button" className="count-info-btn" aria-label="What is this screen for?" title="What is this screen for?" aria-expanded={infoOpen} onClick={() => setInfoOpen(v => !v)}><span className="count-info-i" aria-hidden="true">i</span></button>
      <span className="binder-grow" />
      {action}
    </div>
    {infoOpen && <p className="count-info-text">{info}</p>}
    <div className="binder-chips" role="group" aria-label="Parts of the binder">
      {chips.map(([key, label]) => <button key={key} type="button" className="binder-chip" aria-pressed={part === key} onClick={() => onPart(key)}>
        <span>{label}</span>{key !== "home" && counts[key] !== undefined && <span className="binder-n">{counts[key]}</span>}
      </button>)}
    </div>
  </div>;
}

// Counts for the chips, read once per restaurant. Quietly empty before the tables exist.
export function useBinderCounts(restaurantId: string, terms: CustomTerm[]) {
  const [counts, setCounts] = useState<{story?: number; standards?: number}>({});
  useEffect(() => {
    if (!supabase || !restaurantId) return;
    let live = true;
    void Promise.all([
      supabase.from("story_topics").select("id", {count: "exact", head: true}).eq("restaurant_id", restaurantId),
      supabase.from("sops").select("id", {count: "exact", head: true}).eq("restaurant_id", restaurantId),
    ]).then(([story, sops]) => { if (live) setCounts({story: story.count ?? undefined, standards: sops.count ?? undefined}); });
    return () => { live = false; };
  }, [restaurantId]);
  const shown = terms.filter(t => !t.hidden);
  return {...counts, words: shown.length, guides: shown.filter(t => (t.story ?? "").trim()).length} as Partial<Record<BinderPart, number>>;
}

const has = (text: string, q: string) => text.toLowerCase().includes(q);
// A short piece of text around the first match, so a result says why it was found.
function around(text: string, q: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(q);
  if (at < 0) return flat.slice(0, 90);
  const start = Math.max(0, at - 30);
  return `${start ? "…" : ""}${flat.slice(start, at + q.length + 50)}${at + q.length + 50 < flat.length ? "…" : ""}`;
}

// The Binder's home: one search across everything, what you were asked to read, and the three parts.
export function BinderHome({restaurantId, terms, onOpen}: {restaurantId: string; terms: CustomTerm[]; onOpen: (open: BinderOpen) => void}) {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [sops, setSops] = useState<Sop[]>([]);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void Promise.all([
      supabase.from("story_topics").select("id,title,body,section").eq("restaurant_id", restaurantId).order("sort_order"),
      supabase.from("sops").select("id,name,why,steps,section").eq("restaurant_id", restaurantId).order("sort_order"),
      supabase.rpc("my_readings", {rid: restaurantId}),
    ]).then(([t, s, r]) => {
      if (!live) return;
      setTopics((t.data ?? []) as Topic[]); setSops((s.data ?? []) as Sop[]);
      setReadings(((r.data ?? []) as Reading[]).filter(x => !x.read_at && (x.kind === "standard" || x.kind === "story")));
    });
    return () => { live = false; };
  }, [restaurantId]);
  const words = useMemo(() => terms.filter(t => !t.hidden), [terms]);
  const guides = words.filter(t => (t.story ?? "").trim());
  const q = query.trim().toLowerCase();
  const results = useMemo(() => !q ? [] : [
    ...words.filter(t => has(`${t.term} ${t.say ?? ""} ${t.means ?? ""} ${t.story ?? ""}`, q)).map(t => ({key: `w-${t.term}`, kind: (t.story ?? "").trim() ? "Guide" : "Word", title: t.term, line: around(`${t.say ? `${t.say} · ` : ""}${t.means ?? ""} ${t.story ?? ""}`, q), open: {part: ((t.story ?? "").trim() ? "guides" : "words") as BinderPart, term: t.term}})),
    ...sops.filter(s => has(`${s.name} ${s.why} ${s.steps.join(" ")}`, q)).map(s => ({key: `s-${s.id}`, kind: "Standard", title: s.name, line: around(`${s.why} ${s.steps.join(" ")}`, q), open: {part: "standards" as BinderPart, id: s.id}})),
    ...topics.filter(t => has(`${t.title} ${t.body}`, q)).map(t => ({key: `t-${t.id}`, kind: "Our story", title: t.title, line: around(t.body, q), open: {part: "story" as BinderPart, id: t.id}})),
  ], [q, words, sops, topics]);
  const toRead = readings.map(r => r.kind === "standard"
    ? (() => { const s = sops.find(x => x.id === r.ref_id); return s && {key: r.ref_id, title: s.name, kind: "Standard", open: {part: "standards" as BinderPart, id: s.id}}; })()
    : (() => { const t = topics.find(x => x.id === r.ref_id); return t && {key: r.ref_id, title: t.title, kind: "Our story", open: {part: "story" as BinderPart, id: t.id}}; })()).filter(Boolean) as {key: string; title: string; kind: string; open: BinderOpen}[];
  const shelf: {part: BinderPart; icon: ReactNode; title: string; line: string}[] = [
    {part: "story", icon: <BookOpen size={20} />, title: "Our story", line: topics.length === 1 ? "Who we are and how we serve · 1 topic" : `Who we are and how we serve · ${topics.length} topics`},
    {part: "standards", icon: <BadgeCheck size={20} />, title: "Standards", line: sops.length === 1 ? "How we do things · 1 procedure" : `How we do things · ${sops.length} procedures`},
    {part: "words", icon: <Languages size={20} />, title: "Glossary", line: `${words.length === 1 ? "1 word" : `${words.length} words`} · ${guides.length === 1 ? "1 guide" : `${guides.length} guides`}`},
  ];
  return <div className="binder-home">
    <label className="binder-search"><Search size={16} aria-hidden="true" /><span className="sr-only">Search the whole binder</span>
      <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search the whole binder…" /></label>
    {q ? <>
      <span className="section-chip">{results.length === 1 ? "1 result" : `${results.length} results`}</span>
      {results.length ? <ul className="panel binder-results">{results.map(r => <li key={r.key}><button type="button" onClick={() => onOpen(r.open)}>
        <span className="min-w-0 flex-1"><span className="binder-kind">{r.kind}</span><b data-no-translate>{r.title}</b><small data-no-translate>{r.line}</small></span><ChevronRight size={16} aria-hidden="true" />
      </button></li>)}</ul> : <p className="panel sched-empty muted">Nothing in the binder matches that. Try a shorter word.</p>}
    </> : <>
      {toRead.length > 0 && <>
        <span className="section-chip">{`To read · ${toRead.length}`}</span>
        <ul className="panel binder-results">{toRead.map(r => <li key={r.key}><button type="button" onClick={() => onOpen(r.open)}>
          <span className="binder-tile" aria-hidden="true">{r.kind === "Standard" ? <BadgeCheck size={18} /> : <BookOpen size={18} />}</span>
          <span className="min-w-0 flex-1"><b data-no-translate>{r.title}</b><small>{`${r.kind} · assigned to you`}</small></span><ChevronRight size={16} aria-hidden="true" />
        </button></li>)}</ul>
      </>}
      <span className="section-chip">In the binder</span>
      <div className="binder-shelf">{shelf.map(s => <button key={s.part} type="button" className="panel binder-book" onClick={() => onOpen({part: s.part})}>
        <span className="binder-tile" aria-hidden="true">{s.icon}</span>
        <span className="min-w-0 flex-1"><b>{s.title}</b><small>{s.line}</small></span><ChevronRight size={16} aria-hidden="true" />
      </button>)}</div>
    </>}
  </div>;
}
