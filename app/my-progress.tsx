"use client";
// My progress, in three words everywhere (Dec 2026): Passed (80% or more on the current quiz), To review
// (below 80%, or the quiz changed since) and Not started. One page, top to bottom: the summary, what the
// manager asked for (with due dates), what to review, and every section with a bar that opens to its dishes.
// The Home card and the card after a quiz use the same summary.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, Check, ChevronDown, ChevronRight, FileText } from "lucide-react";
import type { MenuItem } from "@/lib/menu";
import { contentTypeOf, CONTENT_TYPES, categoryOf, type ContentType } from "@/lib/categories";
import { supabase } from "@/lib/supabase";
import { useTaxonomy } from "./taxonomy";
import type { ProgressRow } from "./quiz";

export type StudyState = "passed" | "review" | "new";
export function studyState(item: {id: string}, progress: readonly ProgressRow[]): StudyState {
  const row = progress.find(p => p.menu_item_id === item.id);
  if (!row || row.total <= 0) return "new";
  return !row.needs_review && row.correct / row.total >= 0.8 ? "passed" : "review";
}
function countStates(items: readonly MenuItem[], progress: readonly ProgressRow[]) {
  let passed = 0, review = 0;
  for (const item of items) { const s = studyState(item, progress); if (s === "passed") passed++; else if (s === "review") review++; }
  return {passed, review, fresh: items.length - passed - review, total: items.length};
}
const pct = (n: number, of: number) => of ? Math.min(100, Math.round(n / of * 100)) : 0;

// A bar: cobalt for passed, light cobalt for to review.
export function StudyBar({passed, review = 0, total, small}: {passed: number; review?: number; total: number; small?: boolean}) {
  return <span className={`mp-bar${small ? " sm" : ""}`} aria-hidden="true"><i className="p" style={{width: `${pct(passed, total)}%`}} /><i className="r" style={{width: `${pct(review, total)}%`}} /></span>;
}

// "32 of 60 passed", one bar, and the three counts (or one line of them when compact).
export function ProgressSummary({items, progress, compact, title, aside, footer}: {items: MenuItem[]; progress: ProgressRow[]; compact?: boolean; title?: ReactNode; aside?: ReactNode; footer?: ReactNode}) {
  const c = countStates(items, progress);
  return <section className="panel mp-card mp-summary" aria-label="My progress">
    {title && <div className="mp-head"><h2>{title}</h2>{aside}</div>}
    {/* One size for every number, each said once (Gaby, Dec 27; mockup knowledge-and-assistant.html, option A). */}
    <p className="mp-line"><span>{`${c.passed} of ${c.total} passed`}</span><b>{`${pct(c.passed, c.total)}%`}</b></p>
    <StudyBar passed={c.passed} review={c.review} total={c.total} />
    {compact ? <p className="muted text-xs">{`${c.review} to review · ${c.fresh} not started`}</p>
      : <p className="mp-legend">
        <span><i className="p" />Passed<b>{c.passed}</b></span>
        <span><i className="r" />To review<b>{c.review}</b></span>
        <span><i />Not started<b>{c.fresh}</b></span>
      </p>}
    {footer}
  </section>;
}

// The manager's view of one person, under their Menu knowledge (Gaby, Dec 28): every section, the ones furthest behind
// first. A tap shows its dishes; Assign opens Assign study on that section.
export function SectionProgress({items, progress, assignedIds, busy, onOpen, onAssign}: {items: MenuItem[]; progress: ProgressRow[]; assignedIds: ReadonlySet<string>; busy: boolean; onOpen: (item: MenuItem) => void; onAssign: (key: `section:${string}`) => void}) {
  const {namesFor} = useTaxonomy();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState("");
  const sections = CONTENT_TYPES.flatMap(type => {
    const inType = items.filter(i => contentTypeOf(i) === type), order = namesFor(type);
    return [...new Set(inType.map(i => categoryOf(i)))].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999))
      .map(name => {
        const list = inType.filter(i => categoryOf(i) === name);
        return {key: `section:${type}\u0000${name}` as const, name, list, c: countStates(list, progress)};
      });
  }).sort((a, b) => a.c.passed / a.c.total - b.c.passed / b.c.total);
  if (!sections.length) return null;
  return <div className="tmd-sections">
    <ul className="mp-list">{(all ? sections : sections.slice(0, 4)).map(({key, name, list, c}) => {
      const isOpen = open === key;
      const left = list.some(i => studyState(i, progress) !== "passed" && !assignedIds.has(i.id));
      return <li key={key}>
        <div className="tmd-section"><button type="button" className="mp-row mp-section" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? "" : key)}>
          {isOpen ? <ChevronDown size={16} className="muted" aria-hidden="true" /> : <ChevronRight size={16} className="muted" aria-hidden="true" />}
          <span className="mp-text"><b>{name}</b><StudyBar passed={c.passed} review={c.review} total={c.total} small /></span>
          {c.passed === c.total ? <span className="mp-tag ok">All passed</span> : <small className="mp-of">{`${c.passed} of ${c.total}`}</small>}
        </button>{c.passed < c.total && (left ? <button type="button" className="btn secondary" aria-label={`Assign ${name}`} disabled={busy} onClick={() => onAssign(key)}>Assign</button> : <span className="mp-tag">Assigned</span>)}</div>
        {isOpen && <ul className="mp-dishes">{list.map(item => {
          const s = studyState(item, progress);
          return <li key={item.id}><button type="button" className="mp-row" onClick={() => onOpen(item)}>
            <Photo item={item} /><span className="mp-text"><b>{item.name}</b></span>
            {s === "passed" ? <span className="mp-tag ok">Passed</span> : s === "review" ? <span className="mp-tag">To review</span> : <span className="tm-meta">Not started</span>}
          </button></li>;
        })}</ul>}
      </li>;
    })}</ul>
    {sections.length > 4 && <button type="button" className="mp-more" onClick={() => setAll(v => !v)}>{all ? "Show fewer" : `See all ${sections.length} sections`}</button>}
  </div>;
}

// ---- What the manager asked for ----
export type MyAssignment = {id: string; menu_item_id: string; item_name: string; note: string; due_on: string | null; created_at: string};
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const dueDate = (due: string) => new Date(`${due}T12:00:00`).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
// Days from today to the due day: negative is overdue.
export const daysUntil = (due: string) => Math.round((dayStart(new Date(`${due}T12:00:00`)) - dayStart(new Date())) / 86400000);
// A pass only counts if it came after the dish was assigned, so a dish can be asked for again.
export function assignmentDone(a: {menu_item_id: string; created_at: string}, progress: readonly ProgressRow[]) {
  const row = progress.find(p => p.menu_item_id === a.menu_item_id);
  return !!row && studyState({id: a.menu_item_id}, progress) === "passed" && new Date(row.created_at).getTime() >= new Date(a.created_at).getTime();
}
// Passed in the last week: still counted in "2 of 5 done", then it drops off.
const doneLately = (a: MyAssignment, progress: readonly ProgressRow[]) => {
  const row = progress.find(p => p.menu_item_id === a.menu_item_id);
  return !!row && Date.now() - new Date(row.created_at).getTime() < 7 * 86400000;
};
export function DueTag({due, done}: {due: string | null; done?: boolean}) {
  if (done) return <span className="mp-tag ok">Done</span>;
  if (!due) return null;
  const d = daysUntil(due);
  return d < 0 ? <span className="mp-tag late">Overdue</span> : d === 0 ? <span className="mp-tag">Today</span> : d === 1 ? <span className="mp-tag">Tomorrow</span> : null;
}

function Photo({item}: {item?: MenuItem}) {
  return item?.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="mp-photo" /> : <span className="mp-photo none"><BookOpen size={18} aria-hidden="true" /></span>;
}

// Standards and Our story assigned to read (087): done once opened.
export type MyReading = {id: string; kind: "standard" | "story"; ref_id: string; title: string; note: string; due_on: string | null; created_at: string; read_at: string | null};
export type PageKind = MyReading["kind"];
// One line of the list: a dish or a page.
type Entry = {id: string; name: string; note: string; due_on: string | null; done: boolean; recent: boolean; item?: MenuItem; page?: {kind: PageKind; id: string}};

// The employee's assigned study: dishes, standards and story topics. On Home it's the card "Your manager asked
// you to study"; on My progress, "From your manager". Finishing the last one shows "All done!" once.
export function AssignedStudy({restaurantId, items, progress, onOpen, onOpenPage, page}: {restaurantId: string; items: MenuItem[]; progress: ProgressRow[]; onOpen: (item: MenuItem) => void; onOpenPage?: (kind: PageKind, id: string) => void; page?: boolean}) {
  const [rows, setRows] = useState<MyAssignment[] | null>(null);
  const [reads, setReads] = useState<MyReading[]>([]);
  const [error, setError] = useState(false);
  const [cheered, setCheered] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!supabase) return;
    const n = ++seq.current;
    const [r, p] = await Promise.all([supabase.rpc("my_assignments", {rid: restaurantId}), supabase.rpc("my_readings", {rid: restaurantId})]);
    if (n !== seq.current) return;
    if (r.error) { setError(true); return; }
    setRows((r.data ?? []) as MyAssignment[]); setError(false);
    // Before database update 087 there are no readings: the dishes still show.
    setReads(p.error ? [] : (p.data ?? []) as MyReading[]);
  }, [restaurantId]);
  useEffect(() => {
    void load();
    const again = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(again, 60000);
    document.addEventListener("visibilitychange", again);
    return () => { seq.current++; window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [load]);

  const week = Date.now() - 7 * 86400000;
  const entries: Entry[] = [
    ...(rows ?? []).map(a => ({id: a.id, name: a.item_name, note: a.note, due_on: a.due_on, done: assignmentDone(a, progress), recent: doneLately(a, progress), item: items.find(x => x.id === a.menu_item_id)})),
    ...reads.map(r => ({id: r.id, name: r.title, note: r.note, due_on: r.due_on, done: !!r.read_at, recent: !!r.read_at && new Date(r.read_at).getTime() > week, page: {kind: r.kind, id: r.ref_id}})),
  ];
  const open = entries.filter(e => !e.done).sort((a, b) => (a.due_on ?? "9999").localeCompare(b.due_on ?? "9999"));
  const done = entries.filter(e => e.done && e.recent);
  const key = `heat-study-done-${restaurantId}-${done.map(a => a.id).sort().join(".")}`;
  useEffect(() => { if (!done.length || open.length) return; try { setCheered(!!window.localStorage.getItem(key)); } catch { setCheered(true); } }, [key, open.length, done.length]);

  if (error) return <section className="panel mp-card"><p role="alert">Your study assignments could not load.</p><button type="button" className="mt-3 underline" onClick={() => void load()}>Try again</button></section>;
  if (!rows) return null;
  const total = open.length + done.length;
  const onlyDishes = !reads.length;
  if (!open.length) {
    if (!done.length) return null;
    // Everything asked for is done: a short "All done!" once on Home; My progress just says so.
    if (page) return <section className="panel mp-card"><div className="mp-head"><h2>From your manager</h2><span className="mp-tag ok">{`All done · ${total} of ${total}`}</span></div></section>;
    if (cheered) return null;
    return <section className="panel mp-card mp-done" aria-label="Study assignments">
      <p className="mp-cheer" aria-hidden="true"><Check size={20} strokeWidth={3} /></p>
      <h2>All done!</h2>
      <p className="muted text-sm">{onlyDishes ? `You finished the ${total === 1 ? "dish" : `${total} dishes`} your manager asked for.` : "You finished everything your manager asked for."}</p>
      <button type="button" className="btn secondary" onClick={() => { try { window.localStorage.setItem(key, "1"); } catch { /* private mode */ } setCheered(true); }}>Close</button>
    </section>;
  }
  const next = open.map(a => a.due_on).filter((d): d is string => !!d).sort()[0];
  // The one Study button goes on the first thing that isn't overdue (an overdue one shows its red tag).
  const first = open.findIndex(a => !a.due_on || daysUntil(a.due_on) >= 0);
  const go = (e: Entry) => e.item ? onOpen(e.item) : e.page && onOpenPage?.(e.page.kind, e.page.id);
  return <section className="panel mp-card" aria-label="Study assignments">
    <div className="mp-head"><h2>{page ? "From your manager" : "Your manager asked you to study"}</h2></div>
    <p className="muted text-xs">{[`${done.length} of ${total} done`, next ? `next due ${dueDate(next)}` : ""].filter(Boolean).join(" · ")}</p>
    <StudyBar passed={done.length} total={total} small />
    <ul className="mp-list">{open.map((e, i) => {
      const overdue = !!e.due_on && daysUntil(e.due_on) < 0;
      const kind = e.page?.kind === "standard" ? "Standard" : e.page?.kind === "story" ? "Our story" : "";
      return <li key={e.id}><button type="button" className="mp-row" disabled={e.page ? !onOpenPage : !e.item} onClick={() => go(e)}>
        {e.page ? <span className="mp-photo none"><FileText size={18} aria-hidden="true" /></span> : <Photo item={e.item} />}
        <span className="mp-text"><b>{e.name}</b><small>{[kind, e.due_on ? `Due ${dueDate(e.due_on)}` : "", e.note ? `“${e.note}”` : ""].filter(Boolean).join(" · ")}</small></span>
        {overdue ? <DueTag due={e.due_on} /> : i === first ? <span className={page ? "btn mp-go" : "btn secondary mp-go"}>{e.page ? "Read" : "Study"}</span> : <><DueTag due={e.due_on} /><ChevronRight size={16} className="muted" aria-hidden="true" /></>}
      </button></li>;
    })}</ul>
  </section>;
}

// ---- The page ----
export function MyProgressPage({restaurantId, items, progress, loading, error, onRetry, onOpen, onOpenPage, tutor}: {restaurantId?: string; items: MenuItem[]; progress: ProgressRow[]; loading: boolean; error: string; onRetry: () => void; onOpen: (item: MenuItem) => void; onOpenPage?: (kind: PageKind, id: string) => void; tutor?: ReactNode}) {
  const {namesFor, labelFor} = useTaxonomy();
  const types = CONTENT_TYPES.filter(t => items.some(i => contentTypeOf(i) === t));
  const [type, setType] = useState<ContentType>("food");
  const [openSection, setOpenSection] = useState("");
  const [allReview, setAllReview] = useState(false);
  const shown = types.includes(type) ? type : types[0];
  if (loading) return <p role="status" className="muted py-6">Loading progress…</p>;
  if (error) return <p role="alert" className="panel mp-card">Progress could not load. <button type="button" className="underline" onClick={onRetry}>Try again</button></p>;

  const review = items.filter(i => studyState(i, progress) === "review");
  const scoreLine = (item: MenuItem) => {
    const row = progress.find(p => p.menu_item_id === item.id);
    return !row ? "Not started" : row.needs_review ? "Quiz changed by your manager" : `${row.correct} of ${row.total} right`;
  };
  const inType = items.filter(i => contentTypeOf(i) === shown);
  const order = shown ? namesFor(shown) : [];
  const sections = [...new Set(inType.map(i => categoryOf(i)))].sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));

  return <div className="mp mt-5">
    <ProgressSummary items={items} progress={progress} />
    {restaurantId && <AssignedStudy restaurantId={restaurantId} items={items} progress={progress} onOpen={onOpen} onOpenPage={onOpenPage} page />}
    {review.length > 0 && <section className="panel mp-card" aria-label="To review">
      <div className="mp-head"><h2>To review</h2><span className="muted text-xs">{review.length}</span></div>
      <ul className="mp-list">{(allReview ? review : review.slice(0, 3)).map(item => <li key={item.id}><button type="button" className="mp-row" onClick={() => onOpen(item)}>
        <Photo item={item} /><span className="mp-text"><b>{item.name}</b><small>{scoreLine(item)}</small></span><ChevronRight size={16} className="muted" aria-hidden="true" />
      </button></li>)}</ul>
      {review.length > 3 && <button type="button" className="mp-more" onClick={() => setAllReview(v => !v)}>{allReview ? "Show fewer" : `See all ${review.length}`}</button>}
    </section>}
    {shown && <section className="panel mp-card" aria-label="By section">
      <div className="mp-head"><h2>By section</h2></div>
      {types.length > 1 && <div className="category-tabs mp-types" role="group" aria-label="Library">
        {types.map(t => <button key={t} type="button" aria-pressed={shown === t} onClick={() => {setType(t); setOpenSection("");}}>{labelFor(t).name}</button>)}
      </div>}
      <ul className="mp-list">{sections.map(name => {
        const list = inType.filter(i => categoryOf(i) === name);
        const c = countStates(list, progress);
        const isOpen = openSection === name;
        return <li key={name}>
          <button type="button" className="mp-row mp-section" aria-expanded={isOpen} onClick={() => setOpenSection(isOpen ? "" : name)}>
            <span className="mp-text"><b>{name}</b><StudyBar passed={c.passed} review={c.review} total={c.total} small /></span>
            {c.passed === c.total ? <span className="mp-tag ok">All passed</span> : <small className="mp-of">{`${c.passed} of ${c.total}`}</small>}
            {isOpen ? <ChevronDown size={16} className="muted" aria-hidden="true" /> : <ChevronRight size={16} className="muted" aria-hidden="true" />}
          </button>
          {isOpen && <ul className="mp-dishes">{list.map(item => {
            const s = studyState(item, progress);
            return <li key={item.id}><button type="button" className="mp-row" onClick={() => onOpen(item)}>
              <Photo item={item} /><span className="mp-text"><b>{item.name}</b><small>{scoreLine(item)}</small></span>
              {s === "passed" ? <span className="mp-tag ok">Passed</span> : s === "review" ? <span className="mp-tag">To review</span> : <ChevronRight size={16} className="muted" aria-hidden="true" />}
            </button></li>;
          })}</ul>}
        </li>;
      })}</ul>
    </section>}
    {tutor}
  </div>;
}
