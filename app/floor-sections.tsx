"use client";
// Tonight: one screen for the night, with two views. Sections is the floor map, each section's tables in its
// own soft colour (tables in no section stay grey). Tap free tables and a card opens for the new section, or tap a
// section's table and the same card opens: its server, its S.A.s and Delete, all in one place. An S.A. can cover two sections ("1/2"). Beside
// the map: who isn't on it yet, tonight's sections, and the posts without tables (hot and cold runner). One Send
// gives the team both the sections and the side work.
// The card opens beside the map, never on top of it (under it where there's one column).
// The map zooms (− 100% + in its head, pinch, or Ctrl + scroll) from 50% (smaller, centred) to 300%; drag to move.
// On a phone the whole floor fits the screen width and the card sits under the map, covering nothing.
// Side work has its own view (app/sidework-board.tsx): each job once, in the order of the shift, with who has it
// or "Give to…", and everyone on tonight with how many jobs they have.
//
// The map is the restaurant's floor_maps row (058). Sections are saved, on every change, as the rows
// of that service's floor plan (050), which My shift already shows to each server and S.A.
import { TrainingTag, useTraining } from "./training";
import { inTraining } from "@/lib/training";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Bell, Check, Copy, MessageCircle, Minus, MoreHorizontal, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { Notice } from "./ui";
import { SideworkBoard } from "./sidework-board";
import { isKitchen } from "@/lib/schedule";
import { untilText } from "@/lib/sidework-times";
import { closers, nightRole, type OnShift, type Phase, type Role, type SideRoles } from "@/lib/sidework-plan";
import { WHOLE_FLOOR, swapServer, byTableNumber, firstName, freeTablesText, PHASES, progressOf, sectionTone, tagText } from "@/lib/tonight-team";
import { useLiveTable } from "./live";
import { localDate, type FloorRow } from "./floor-plan";
import { DownloadSheet } from "./sheet-download";
import { photoLinks, shrinkPhoto } from "./photos";
import { notify } from "./notifications";
import { printDate, sectionsSheet, sideworkSheet } from "@/lib/sheets";
import { PHASE_TITLES, clockOf, dueAt, isLate, ownTime, phaseTime } from "@/lib/sidework-times";

// Shapes: r round, s square, w long (a booth or a long table), c a seat at a counter; and two things on the
// floor that aren't tables, bar and host (the host stand), drawn for reference and never in a section.
// turned stands a long shape on end.
type Table = {id: string; label: string; x: number; y: number; shape: "r" | "s" | "w" | "c" | "bar" | "host"; group?: string; turned?: boolean};
// The map's zoom steps: smaller (50%, 75%), the whole floor at the card's width (FIT, 100%), then 150%, 200%, 300%.
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];
const FIT = 2;
// The smaller step (50% or 75%) this device last picked, kept so a big screen opens the map at that size.
const ZOOM_KEY = "heat-map-zoom";
// background: a photo of the restaurant's own floor plan (menu-photos/<restaurant>/floor/...), shown faintly
// behind the tables in Edit map so the manager can place them over it, like tracing.
export type FloorLayout = {width: number; height: number; walls: string[]; labels: {x: number; y: number; text: string}[]; tables: Table[]; spots?: [number, number][]; background?: string};
type Person = {id: string; name: string};
// A section on the map (n is its number) or a post without tables (n is 0, name says what it is).
type Section = {n: number; name: string; tables: string[]; server: Person | null; sas: Person[]};

// WHOLE_FLOOR is an S.A. who helps every section (a quiet morning with one or two S.A.s): one row for the night
// instead of a name in each section, so sections drawn later are covered too.
const POSTS = [WHOLE_FLOOR, "Hot runner", "Cold runner"];
const isPost = (s: Section) => s.n === 0;
const isFloor = (s: Section) => isPost(s) && s.name === WHOLE_FLOOR;
// Half the width and half the height of each shape.
const dims = (shape: Table["shape"]): [number, number] => shape === "c" ? [15, 15] : shape === "r" ? [26, 26] : shape === "w" ? [50, 28] : shape === "bar" ? [110, 22] : shape === "host" ? [36, 20] : [30, 30];
const dimsOf = (t: Pick<Table, "shape" | "turned">): [number, number] => { const [w, h] = dims(t.shape); return t.turned ? [h, w] : [w, h]; };
const isFixture = (t: Pick<Table, "shape">) => t.shape === "bar" || t.shape === "host";
const isRound = (t: Pick<Table, "shape">) => t.shape === "r" || t.shape === "c";
const EMPTY_MAP: FloorLayout = {width: 1000, height: 640, walls: [], labels: [], tables: []};

// One table on the map: its shape and its number.
function TableMark({t}: {t: Table}) {
  const [w, h] = dimsOf(t);
  if (isFixture(t)) return <g className="fs-fixture"><rect x={t.x - w} y={t.y - h} width={w * 2} height={h * 2} rx={4} />
    <text x={t.x} y={t.y} transform={t.turned ? `rotate(-90 ${t.x} ${t.y})` : undefined}>{t.label || (t.shape === "bar" ? "BAR" : "HOST")}</text></g>;
  return <>{isRound(t) ? <circle cx={t.x} cy={t.y} r={w} /> : <rect x={t.x - w} y={t.y - h} width={w * 2} height={h * 2} rx={6} />}
    {t.label && <text x={t.x} y={t.y}>{t.label}</text>}</>;
}

// Where a section's tag goes: the place nearest the middle of its tables that covers no table number, no
// section badge and no other tag (it may cover the edge of a table).
function placeTag(layout: FloorLayout, ts: Table[], w: number, taken: [number, number, number, number][], others: Table[] = []): [number, number] {
  const cx = ts.reduce((a, t) => a + t.x, 0) / ts.length, cy = ts.reduce((a, t) => a + t.y, 0) / ts.length;
  const boxes: [number, number, number, number][] = [...layout.tables.flatMap(t => {
    const [hw, hh] = dimsOf(t), c = isRound(t) ? 0.7 : 1, bx = t.x + hw * c, by = t.y - hh * c;
    if (isFixture(t)) return [[t.x - hw - 4, t.y - hh - 4, t.x + hw + 4, t.y + hh + 4] as [number, number, number, number]];
    const number: [number, number, number, number] = t.shape === "c" ? [t.x - hw, t.y - hh, t.x + hw, t.y + hh] : [t.x - 16, t.y - 10, t.x + 16, t.y + 10];
    return [number, [bx - 11, by - 11, bx + 11, by + 11] as [number, number, number, number]];
  }), ...taken];
  const free = (x: number, y: number) => x - w / 2 >= 0 && x + w / 2 <= layout.width && y - 13 >= 0 && y + 13 <= layout.height
    && boxes.every(([a, b, c, d]) => x + w / 2 < a || x - w / 2 > c || y + 13 < b || y - 13 > d);
  // ...and closer to one of its own tables than to any other table, so it reads as theirs.
  const near = (x: number, y: number, list: Table[]) => Math.min(...list.map(t => (t.x - x) ** 2 + (t.y - y) ** 2));
  const ours = (x: number, y: number) => !others.length || near(x, y, ts) < near(x, y, others);
  let best: [number, number] = [cx, cy], bestD = Infinity;
  for (let dx = -200; dx <= 200; dx += 10) for (let dy = -160; dy <= 160; dy += 10) {
    const d = dx * dx + dy * dy;
    if (d < bestD && free(cx + dx, cy + dy) && ours(cx + dx, cy + dy)) { bestD = d; best = [cx + dx, cy + dy]; }
  }
  return best;
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, {hour: "numeric", minute: "2-digit"});
const dayBefore = (day: string, days: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - days); return localDate(d); };

// Where a section's tables are, in words: their numbers, then the counters by name.
function whereOf(layout: FloorLayout, ids: string[]) {
  const tables = ids.map(id => layout.tables.find(t => t.id === id)).filter((t): t is Table => !!t && !isFixture(t));
  const numbers = tables.filter(t => t.label).map(t => t.label).sort(byTableNumber);
  const groups = [...new Set(tables.filter(t => !t.label && t.group).map(t => t.group!))];
  return [...numbers, ...groups].join(", ");
}

// The floor plan rows <-> sections. Rows keep the names, so the plan reads the same to everyone.
function toRows(layout: FloorLayout, sections: Section[]): FloorRow[] {
  return sections.filter(s => !isPost(s) || s.sas.length).map(s => ({
    server_id: s.server?.id ?? null, server_name: s.server?.name ?? (isPost(s) ? "" : "Pick-up"), sa: s.sas, section: isPost(s) ? s.name : String(s.n), task: "",
    tables: s.tables, where: whereOf(layout, s.tables),
  }));
}
function fromRows(rows: FloorRow[]): Section[] {
  const sections: Section[] = rows.map(r => /^\d+$/.test(r.section)
    ? {n: Number(r.section), name: "", tables: r.tables ?? [], server: r.server_id ? {id: r.server_id, name: r.server_name} : null, sas: r.sa}
    : {n: 0, name: r.section, tables: [], server: null, sas: r.sa});
  for (const name of POSTS) if (!sections.some(s => isPost(s) && s.name === name)) sections.push({n: 0, name, tables: [], server: null, sas: []});
  return sections;
}

// What Tonight (app/sidework-tonight.tsx) hands this screen about side work: the jobs a person can be given,
// the ones they have, a tap to give or take one, and the send. Side work stays Tonight's; this only shows it
// on each person's row, so a manager sees and changes someone's whole night in one place.
// dueBy: a Before service job's own Due by time from Setup ("17:30:00", 082), or none.
export type TonightJob = {key: string; title: string; phase: Phase; dueBy?: string | null};
// One job on tonight's board: who can do it (servers, S.A.s or both) and how many steps it has.
export type BoardJob = TonightJob & {who: "server" | "sa" | "both"; steps: number; oneOff?: boolean};
// One person on a job, and how far they are (after sending).
export type BoardHolder = {user_id: string; done: boolean; stepsDone: number};
export type TonightSidework = {
  // Every job tonight, in the order of the shift and of Setup.
  cards: BoardJob[];
  holders: (key: string) => BoardHolder[];
  // Who had this job on the same service a week ago (a suggestion in the picker).
  lastWeek: (key: string) => string[];
  // Sent to the team: the board shows how far each job is.
  sent: boolean;
  // When the doors open for this service and day, in minutes after midnight (Services, 078), or null.
  opens: number | null;
  jobsFor: (userId: string) => TonightJob[];
  given: (userId: string) => TonightJob[];
  // Give a job or take it off. A job they already started or finished is only taken off with remove: then
  // it's kept for the record as removed by this manager (082) and drops off their list.
  toggle: (job: TonightJob, userId: string, remove?: boolean) => Promise<void>;
  // The jobs nobody has yet, and who can do each: servers, S.A.s or both (during the shift).
  open: (TonightJob & {who: "server" | "sa" | "both"})[];
  // Give tonight's free jobs to whoever had them on the same service a week ago, if they work tonight.
  // Says how many were given.
  copyLastWeek: () => Promise<number>;
  // Give every free job to someone on tonight who can do it, following Setup (fewest jobs first). Says who
  // got what, so the board can undo it.
  handOut: () => Promise<{key: string; user_id: string}[]>;
  // Make a new job for this part of the shift and give it to them: just tonight (not saved anywhere), or every
  // day (saved in Setup for "role"). Says what went wrong, or "" when it worked.
  addJob: (title: string, phase: Phase, userId: string, keep?: {role: Role}) => Promise<string>;
  // People who don't usually get side work but are on for now (Team › Side work, 081): user id → last day, or
  // null for always. Only those on for this day.
  extras: Record<string, string | null>;
  // How many jobs there are tonight in all.
  total: number;
  // Side work ready on this screen that isn't approved and posted yet.
  waiting: boolean;
  // Tonight or later: a night that's over is only looked at.
  upcoming: boolean;
  // When it was posted ("4:12 PM"), or "".
  postedAt: string;
  // The manager changed what HEAT prepared; startOver goes back to that.
  changed: boolean;
  startOver: () => void;
  // One sentence about side work for the line under the screen ("4 of 9 jobs named, not sent yet.").
  status: string;
  // Said after it when some jobs in Setup have no time of the shift, so they are not on the board, or "".
  note: string;
  send: () => Promise<boolean>;
};

export function FloorSections({menuSlot, restaurantId, day, service, people, roles = {}, onOpenSchedule, onOpenSetup, onMessage, toolbar, sidework, view: shownView, onView}: {menuSlot: HTMLElement | null; restaurantId: string; day: string; service: string; people: OnShift[]; roles?: SideRoles; onOpenSchedule?: () => void; onOpenSetup?: () => void; onMessage?: (userId: string) => void; toolbar?: ReactNode; sidework?: TonightSidework; view?: "sidework" | "sections"; onView?: (v: "sidework" | "sections") => void}) {
  // New hires in training (089): a tag by their name tonight.
  const {training} = useTraining(restaurantId);
  const [layout, setLayout] = useState<FloorLayout | null>(null);
  const [sections, setSections] = useState<Section[]>([]);
  const [drawing, setDrawing] = useState<Set<string>>(new Set());
  // What's open under the list: a section ("3"), a post ("post-Hot runner"), a server with no section
  // ("srv-<id>") or an S.A. ("sa-<id>").
  const [selected, setSelected] = useState<string | null>(null);
  // The S.A.s picked for the section being drawn; they're saved with it when it's created.
  const [drawingSAs, setDrawingSAs] = useState<Person[]>([]);
  useEffect(() => { if (!drawing.size) setDrawingSAs([]); }, [drawing]);
  // A runner post's "+ Not a runner? Add someone else" opened.
  const [postOthers, setPostOthers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  // True while the manager is moving and adding tables (Edit map).
  const [editing, setEditing] = useState(false);
  // When tonight's sections were sent to the team (059); until then nobody sees them in My shift.
  const [postedAt, setPostedAt] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Tonight shows side work (the grid) or sections (the map and Tonight's team), one at a time.
  // Tonight keeps it (view, onView) so it stays put when the day or service changes.
  const [ownView, setOwnView] = useState<"sidework" | "sections">("sidework");
  const view = shownView ?? ownView, setView = onView ?? setOwnView;
  // The + that's open in the side work grid: "<userId>|<phase>".
  const [menu, setMenu] = useState<string | null>(null);
  // The section whose Delete was tapped once: it asks again before anything is deleted.
  const [confirming, setConfirming] = useState<number | null>(null);
  // The section opened in Tonight's summary under the map: its tables stand out on the map, the rest fade.
  const [focus, setFocus] = useState<number | null>(null);
  // For "late" in the summary: the time, moved on every 30 seconds.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  // A phone: the whole floor is small there, so the tags on the map use bigger letters (as the table numbers do).
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 700px)");
    const on = () => setNarrow(q.matches);
    on(); q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  // When this screen last saved the sections: a live refresh right after it could bring back the rows from before.
  const lastSave = useRef(0);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const more = useRef<HTMLDetailsElement>(null);
  // Zoom: a step of ZOOMS (FIT = the whole floor at the card's width; below it the floor shrinks and sits centred). Zoomed in, the map grows taller (up to 60% of the screen, never
  // shorter than the whole floor) and scrolls both ways: drag with a mouse or a finger, pinch, or Ctrl + scroll. A small overview shows the part in view.
  const [zoom, setZoom] = useState(FIT);
  const zoomRef = useRef(FIT);
  const scroller = useRef<HTMLDivElement>(null);
  // The point to keep still while zooming: where it is in the view (px) and on the whole map (0..1).
  const anchor = useRef<{fx: number; fy: number; px: number; py: number} | null>(null);
  const [fitHeight, setFitHeight] = useState<number | null>(null);
  const [seen, setSeen] = useState({l: 0, t: 0, w: 1, h: 1});
  const frame = useRef(0);
  const track = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = scroller.current;
      if (el) setSeen({l: el.scrollLeft / el.scrollWidth, t: el.scrollTop / el.scrollHeight, w: el.clientWidth / el.scrollWidth, h: el.clientHeight / el.scrollHeight});
    });
  }, []);
  const zoomTo = useCallback((level: (z: number) => number, fx?: number, fy?: number) => {
    const el = scroller.current, now = zoomRef.current;
    const next = Math.max(0, Math.min(ZOOMS.length - 1, level(now)));
    if (next === now) return;
    if (el) {
      if (now === FIT) setFitHeight(el.clientHeight);
      const x = fx ?? el.clientWidth / 2, y = fy ?? el.clientHeight / 2;
      anchor.current = {fx: x, fy: y, px: (el.scrollLeft + x) / el.scrollWidth, py: (el.scrollTop + y) / el.scrollHeight};
    }
    zoomRef.current = next;
    setZoom(next);
    try { localStorage.setItem(ZOOM_KEY, String(Math.min(next, FIT))); } catch {}
  }, []);
  // Open at the smaller size this device last picked (after the first paint, so the server's page matches).
  useEffect(() => {
    let saved = FIT;
    try { saved = Number(localStorage.getItem(ZOOM_KEY) ?? FIT); } catch {}
    if (Number.isInteger(saved) && saved >= 0 && saved < FIT) { zoomRef.current = saved; setZoom(saved); }
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current, a = anchor.current;
    anchor.current = null;
    if (el && a) {
      el.scrollLeft = a.px * el.scrollWidth - a.fx;
      el.scrollTop = a.py * el.scrollHeight - a.fy;
    }
    track();
  }, [zoom, track]);
  // Mouse: drag to move a zoomed map. A drag doesn't count as a tap on the table it ends on.
  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || zoomRef.current <= FIT) return;
    const el = e.currentTarget, from = {x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop};
    let moved = false;
    const move = (m: PointerEvent) => {
      if (!moved && Math.abs(m.clientX - from.x) + Math.abs(m.clientY - from.y) > 4) { moved = true; el.classList.add("tn-dragging"); }
      if (moved) { el.scrollLeft = from.l - (m.clientX - from.x); el.scrollTop = from.t - (m.clientY - from.y); }
    };
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      el.classList.remove("tn-dragging");
      if (!moved) return;
      const swallow = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      el.addEventListener("click", swallow, true);
      setTimeout(() => el.removeEventListener("click", swallow, true), 0);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  // Pinch (two fingers) and Ctrl + scroll (a trackpad pinch on a computer) zoom around the fingers or the pointer.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let wheel = 0, pinch = 0;
    const gap = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      wheel += e.deltaY;
      if (Math.abs(wheel) < 40) return;
      const r = el.getBoundingClientRect();
      zoomTo(z => z + (wheel < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top);
      wheel = 0;
    };
    const onStart = (e: TouchEvent) => { pinch = e.touches.length === 2 ? gap(e) : 0; };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !pinch) return;
      e.preventDefault();
      const g = gap(e), r = el.getBoundingClientRect();
      const x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, y = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
      if (g / pinch > 1.25) { zoomTo(z => z + 1, x, y); pinch = g; }
      else if (g / pinch < 0.8) { zoomTo(z => z - 1, x, y); pinch = g; }
    };
    const onEnd = () => { pinch = 0; };
    el.addEventListener("wheel", onWheel, {passive: false});
    el.addEventListener("touchstart", onStart, {passive: true});
    el.addEventListener("touchmove", onMove, {passive: false});
    el.addEventListener("touchend", onEnd);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
    };
  }, [layout, zoomTo]);

  const explain = (e: unknown) => {
    const text = e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e);
    return /floor_maps|PGRST205|42P01/.test(text) ? "Sections need database update 058." : /posted_at|42703/.test(text) ? "Sections need database update 059." : text;
  };

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true); setError(""); setSaved(""); setDrawing(new Set()); setSelected(null); setMenu(null);
    try {
      const [map, plan] = await Promise.all([
        supabase.from("floor_maps").select("layout").eq("restaurant_id", restaurantId).maybeSingle(),
        supabase.from("floor_plans").select("rows, posted_at").eq("restaurant_id", restaurantId).eq("service_date", day).eq("service", service).maybeSingle(),
      ]);
      if (map.error) throw map.error;
      if (plan.error) throw plan.error;
      const found = (map.data as {layout: FloorLayout} | null)?.layout;
      setLayout(found?.tables?.length ? found : null);
      setSections(fromRows(((plan.data as {rows: FloorRow[]} | null)?.rows ?? []).filter(r => r.tables || !/^\d+$/.test(r.section))));
      setPostedAt((plan.data as {posted_at?: string | null} | null)?.posted_at ?? null);
    } catch (e) { setError(explain(e)); }
    finally { setLoading(false); }
  }, [restaurantId, day, service]);
  useEffect(() => { void load(); }, [load]);
  // Live (096): another manager's change to tonight's sections shows here on its own. Only the sections and
  // whether they were sent are read again; what's open on this screen stays open.
  const refreshPlan = useCallback(async () => {
    if (!supabase || Date.now() - lastSave.current < 3000) return;
    const plan = await supabase.from("floor_plans").select("rows, posted_at").eq("restaurant_id", restaurantId).eq("service_date", day).eq("service", service).maybeSingle();
    if (plan.error || Date.now() - lastSave.current < 3000) return;
    const next = fromRows(((plan.data as {rows: FloorRow[]} | null)?.rows ?? []).filter(r => r.tables || !/^\d+$/.test(r.section)));
    setSections(was => JSON.stringify(was) === JSON.stringify(next) ? was : next);
    setPostedAt((plan.data as {posted_at?: string | null} | null)?.posted_at ?? null);
  }, [restaurantId, day, service]);
  const live = useLiveTable("floor_plans", restaurantId, () => void refreshPlan());
  // An open + menu closes on a tap anywhere else, or on Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest(".tn-sw-cell.has-menu")) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [menu]);
  // The More menu closes on a tap anywhere outside it, or on Escape.
  useEffect(() => {
    const away = (e: PointerEvent) => { const d = more.current; if (d?.open && !d.contains(e.target as Node)) d.open = false; };
    const esc = (e: KeyboardEvent) => { const d = more.current; if (e.key === "Escape" && d?.open) d.open = false; };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, []);
  // Escape closes the section card.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !menu) { setSelected(null); setDrawing(new Set()); setConfirming(null); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [menu]);

  // Runners are their own group here, not S.A.s (nightRole).
  const roleHere = useCallback((position: string) => nightRole(position, roles), [roles]);
  const servers = useMemo(() => people.filter(p => roleHere(p.shift_position) === "server").sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.name.localeCompare(b.name)), [people, roleHere]);
  const sas = useMemo(() => people.filter(p => roleHere(p.shift_position) === "sa").sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.name.localeCompare(b.name)), [people, roleHere]);
  // Runners on tonight who aren't servers or S.A.s: they can be given side work too.
  const runners = useMemo(() => people.filter(p => !roleHere(p.shift_position) && /runner/i.test(p.shift_position)).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.name.localeCompare(b.name)), [people, roleHere]);
  // Everyone else on tonight who isn't kitchen (hosts, bartenders, bussers…). Those turned on in Team › Side work
  // (081) join the main list; the rest are behind "Someone else on tonight", for a job just tonight.
  const kitchenList = (roles as {kitchen_positions?: string[] | null}).kitchen_positions ?? null;
  const notUsual = useMemo(() => people.filter(p => !roleHere(p.shift_position) && !/runner/i.test(p.shift_position) && !isKitchen(p.shift_position, {kitchen_positions: kitchenList}))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.name.localeCompare(b.name)), [people, roleHere, kitchenList]);
  const extraIds = sidework?.extras ?? {};
  const extras = notUsual.filter(p => p.user_id in extraIds), others = notUsual.filter(p => !(p.user_id in extraIds));
  const closing = useMemo(() => new Set([...closers(servers), ...closers(sas)]), [servers, sas]);

  async function save(next: Section[]) {
    setSections(next);
    if (!supabase || !layout) return;
    setError(""); setSaved("");
    lastSave.current = Date.now();
    // Quick taps on tables save one after another, so an older tap never lands on top of a newer one.
    const before = saving.current;
    let done = () => {};
    saving.current = new Promise<void>(ok => { done = ok; });
    await before;
    try {
      const {data: who} = await supabase.auth.getUser();
      const rows = toRows(layout, next);
      const res = await supabase.from("floor_plans").upsert({restaurant_id: restaurantId, service_date: day, service, rows, updated_by: who.user?.id, updated_at: new Date().toISOString()}, {onConflict: "restaurant_id,service_date,service"});
      lastSave.current = Date.now();
      if (res.error) setError(explain(res.error)); else setSaved(postedAt ? "Saved. The team sees the change in My shift." : "Saved. The team sees it once you send it.");
    } finally { done(); }
  }

  // Send: the sections show in each person's My shift and everyone named in them gets a notification.
  async function sendSections() {
    if (!supabase || !layout) return false;
    const {data: who} = await supabase.auth.getUser();
    const now = new Date().toISOString();
    lastSave.current = Date.now();
    const res = await supabase.from("floor_plans").upsert({restaurant_id: restaurantId, service_date: day, service, rows: toRows(layout, sections), posted_at: now, updated_by: who.user?.id, updated_at: now}, {onConflict: "restaurant_id,service_date,service"}).select("id").single();
    if (res.error) { setError(/posted_at|42703/.test(res.error.message) ? "Sending sections needs database update 059." : explain(res.error)); return false; }
    setPostedAt(now);
    const id = (res.data as {id: string} | null)?.id;
    if (id) notify("sections_posted", id);
    return true;
  }

  const onMap = sections.filter(s => !isPost(s));
  const sectionsWaiting = !postedAt && onMap.length > 0;
  // On Sections: send the sections only, never side work nobody approved yet.
  async function sendFloor() {
    if (sending) return;
    setSending(true); setError(""); setSaved("");
    const ok = await sendSections();
    setSending(false);
    if (ok) setSaved("Sent. Everyone sees their section on their phone and gets a notification.");
  }
  // On Side work: the manager approved it. The sections go with it when they're drawn and not sent yet.
  async function approve() {
    if (sending || !sidework) return;
    setSending(true); setError(""); setSaved("");
    const both = sectionsWaiting;
    const ok = await sidework.send() && (both ? await sendSections() : true);
    setSending(false);
    if (ok) setSaved(both ? "Posted. Everyone sees their section and side work on their phone and gets a notification." : "Posted. Everyone sees their side work on their phone and gets a notification.");
  }

  // Copy the sections from the same service a week ago; people not working tonight are left out.
  async function copyLastWeek() {
    if (!supabase) return;
    const from = dayBefore(day, 7);
    const res = await supabase.from("floor_plans").select("rows").eq("restaurant_id", restaurantId).eq("service_date", from).eq("service", service).maybeSingle();
    if (res.error) { setError(explain(res.error)); return; }
    const rows = ((res.data as {rows: FloorRow[]} | null)?.rows ?? []).filter(r => r.tables || !/^\d+$/.test(r.section));
    if (!rows.some(r => r.tables?.length)) { setError("There are no sections from a week ago to copy."); return; }
    const here = new Set(people.map(p => p.user_id));
    const copied = fromRows(rows).map(s => ({...s, server: s.server && here.has(s.server.id) ? s.server : null, sas: s.sas.filter(h => here.has(h.id))}));
    setSelected(null); setDrawing(new Set());
    await save(copied);
  }

  const nextNumber = Math.max(0, ...onMap.map(s => s.n)) + 1;
  const keyOf = (s: Section) => isPost(s) ? `post-${s.name}` : String(s.n);
  const current = sections.find(s => keyOf(s) === selected) ?? null;
  const sectionOf = (id: string) => onMap.find(s => s.tables.includes(id));
  const sectionOfServer = (id: string) => onMap.find(s => s.server?.id === id);
  const covers = (id: string) => sections.filter(s => s.sas.some(h => h.id === id));
  const freeServers = servers.filter(p => !sectionOfServer(p.user_id));
  const pickedServer = selected?.startsWith("srv-") ? servers.find(p => `srv-${p.user_id}` === selected) ?? null : null;
  const pickedSA = selected?.startsWith("sa-") ? [...sas, ...runners].find(p => `sa-${p.user_id}` === selected) ?? null : null;
  const nameOf = (p: {name: string}) => p.name || "Team member";
  const choose = (key: string) => { setFocus(null); setDrawing(new Set()); setSaved(""); setConfirming(null); setPostOthers(false); setSelected(x => x === key ? null : key);
    window.setTimeout(() => document.querySelector(".tn-card")?.scrollIntoView({block: "nearest", behavior: "smooth"}), 60); };

  // A free table goes into the section being drawn, or into the section that's open. A table in another section
  // opens that section (take it off there first to use it here). The bar and the host
  // stand are only there to find your way.
  function tapTable(id: string) {
    setSaved("");
    const t = layout?.tables.find(x => x.id === id);
    if (!t || isFixture(t)) return;
    setFocus(null);
    const own = sectionOf(id);
    // A section is open: its own table comes off, a free one is added. Without its last table there would be no
    // section left, so that asks to delete it instead.
    const open = !drawing.size && current && !isPost(current) ? current : null;
    if (open && (own === open || !own)) {
      if (own && open.tables.length === 1) { setConfirming(open.n); return; }
      setConfirming(null);
      void save(sections.map(x => x === open ? {...x, tables: own ? x.tables.filter(t => t !== id) : [...x.tables, id]} : x));
      return;
    }
    if (own) { setDrawing(new Set()); setConfirming(null); setSelected(String(own.n)); return; }
    setDrawing(d => { const next = new Set(d); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }
  // A new section takes the tables being drawn; when a server without a section is open, it's theirs.
  async function createSection() {
    if (!drawing.size) return;
    const taken = [...drawing];
    const next = sections.map(s => ({...s, tables: s.tables.filter(t => !drawing.has(t)), sas: isFloor(s) ? s.sas.filter(h => !drawingSAs.some(x => x.id === h.id)) : s.sas})).filter(s => isPost(s) || s.tables.length);
    next.push({n: nextNumber, name: "", tables: taken, server: pickedServer ? {id: pickedServer.user_id, name: nameOf(pickedServer)} : null, sas: drawingSAs});
    next.sort((a, b) => (isPost(a) ? 1 : 0) - (isPost(b) ? 1 : 0) || a.n - b.n);
    setDrawing(new Set()); setSelected(null);
    await save(next);
  }
  async function deleteSection(s: Section) {
    setConfirming(null);
    setSelected(null);
    await save(sections.filter(x => x !== s));
  }
  async function setServer(s: Section, p: Person | null) {
    await save(swapServer(sections, s, p));
  }
  const toggleDrawingSA = (p: Person) => setDrawingSAs(list => list.some(h => h.id === p.id) ? list.filter(h => h.id !== p.id) : [...list, p]);
  // An S.A. helps the whole floor or their own sections, not both: picking one takes them off the other. A runner
  // post is separate.
  async function toggleSA(s: Section, p: Person) {
    const on = !s.sas.some(h => h.id === p.id);
    await save(sections.map(x => x === s ? {...x, sas: on ? [...x.sas, p] : x.sas.filter(h => h.id !== p.id)}
      : on && (isFloor(s) ? !isPost(x) : !isPost(s) && isFloor(x)) ? {...x, sas: x.sas.filter(h => h.id !== p.id)} : x));
  }

  async function saveMap(next: FloorLayout) {
    if (!supabase) return false;
    setError("");
    const {data: who} = await supabase.auth.getUser();
    const res = await supabase.from("floor_maps").upsert({restaurant_id: restaurantId, layout: next, updated_by: who.user?.id, updated_at: new Date().toISOString()}, {onConflict: "restaurant_id"});
    if (res.error) { setError(explain(res.error)); return false; }
    setLayout(next); setEditing(false); setSaved("Floor map saved.");
    return true;
  }

  const weekdayName = new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {weekday: "long"});
  // Everything used now and then lives in one … button beside the title (Gaby, Dec 27; mockup design-improvements).
  const menuButton = (printable: boolean) => menuSlot && createPortal(<details className="tn-more" ref={more}>
    <summary className="tn-more-btn" aria-label="More"><MoreHorizontal size={16} aria-hidden="true" /></summary>
    <div className="tn-more-list" onClick={e => { if ((e.target as HTMLElement).closest("button")) closeMore(); }}>
      {sidework && sidework.total > 0 && people.length > 0 && <button type="button" className="btn secondary" onClick={() => void copySidework()}>{`Copy last ${weekdayName}`}</button>}
      {layout && <button type="button" className="btn secondary" onClick={() => void copyLastWeek()}>Copy sections from a week ago</button>}
      {sidework && sidework.total > 0 && <DownloadSheet variant="button" buttonLabel="Print side work" busyLabel="Preparing the side work" label="Download tonight's side work to print" build={printSidework} />}
      {printable && <DownloadSheet variant="button" buttonLabel="Print the floor plan" busyLabel="Preparing the sections" label="Download tonight's sections to print" build={printSections} />}
      <button type="button" className="btn secondary" onClick={() => {setSaved(""); setEditing(true);}}>{layout ? "Edit map" : "Create the floor map"}</button>
    </div>
  </details>, menuSlot);
  // The top line: the day and service (from Tonight), the Side work / Sections switch and the one main button.
  const closeMore = () => { if (more.current) more.current.open = false; };
  const bar = (printable: boolean) => <div className="tn-bar">
    {menuButton(printable)}
    {toolbar}
    <span className="tn-space" />
    {sidework && !loading && <div className="tn-show" role="group" aria-label="Show">
      <button type="button" aria-pressed={view === "sidework"} onClick={() => { setView("sidework"); setSaved(""); setDrawing(new Set()); setSelected(null); }}>Side work</button>
      <button type="button" aria-pressed={view !== "sidework"} onClick={() => { setView("sections"); setSaved(""); setMenu(null); }}>Floor plan</button>
    </div>}
    {sectionsWaiting && !drawing.size && (view !== "sidework" || !sidework) && <button type="button" className="btn" disabled={sending} onClick={() => void sendFloor()}>{sending ? "Sending…" : "Send the floor plan"}</button>}
  </div>;

  // Tonight's side work on paper, to pin up by the station: every job by part of the shift, who has it, a box.
  const printSidework = async () => {
    if (!sidework) throw new Error("There is no side work tonight.");
    const named = await supabase?.from("restaurants").select("name").eq("id", restaurantId).maybeSingle();
    const restaurant = (named?.data as {name: string} | null)?.name ?? "";
    const names = new Map(people.map(p => [p.user_id, nameOf(p)]));
    const opens = sidework.opens;
    return sideworkSheet({
      day, service,
      title: `${printDate(day)} · ${service}`,
      doors: opens === null ? "" : clockOf(opens),
      sent: sidework.sent,
      phases: PHASE_TITLES.map(([phase, title]) => ({
        title, time: phaseTime(phase, opens),
        jobs: sidework.cards.filter(c => c.phase === phase).map(c => {
          const holders = sidework.holders(c.key);
          return {title: c.title, reminder: c.phase === "during", time: ownTime(c.phase, opens, c.dueBy), who: holders.map(h => names.get(h.user_id) ?? "Team member"),
            done: holders.length > 0 && holders.every(h => h.done), tonightOnly: !!c.oneOff};
        }),
      })),
    }, {restaurant});
  };

  // Everyone on tonight by role with where they are and their side work, for the printed sheet; nothing when there's
  // no side work (then it's only the map and the list).
  const crewToPrint = () => {
    if (!sidework) return undefined;
    const did = (id: string, phase: Phase) => sidework.given(id).filter(j => j.phase === phase).map(j => j.title);
    const row = (p: OnShift) => {
      const own = sectionOfServer(p.user_id);
      return {n: own?.n ?? null, name: nameOf(p), place: own ? whereOf(layout!, own.tables) : roleLine(p), before: did(p.user_id, "opening"), during: did(p.user_id, "during"), after: did(p.user_id, "closing")};
    };
    const list = ([["Servers", servers], ["S.A.s", sas], ["Runners", runners], ["Also on tonight", [...extras, ...others].filter(p => sidework.given(p.user_id).length)]] as [string, OnShift[]][])
      .map(([title, group]) => ({title, people: [...group].sort((a, b) => rankOf(a) - rankOf(b) || nameOf(a).localeCompare(nameOf(b))).map(row)})).filter(g => g.people.length);
    return list.some(g => g.people.some(p => p.before.length || p.during.length || p.after.length)) ? list : undefined;
  };

  // The sheet to pin up on the floor: the map with each section, and the list of who works what.
  const printSections = async () => {
    if (!layout) throw new Error("This restaurant has no floor map yet.");
    const named = await supabase?.from("restaurants").select("name").eq("id", restaurantId).maybeSingle();
    const restaurant = (named?.data as {name: string} | null)?.name ?? "";
    const title = `${new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"})} · ${service}`;
    const helpers = new Map<string, {name: string; covers: string[]}>();
    for (const s of sections) for (const h of s.sas) {
      const entry = helpers.get(h.id) ?? {name: h.name || "Team member", covers: []};
      entry.covers.push(isPost(s) ? s.name : String(s.n));
      helpers.set(h.id, entry);
    }
    // Each section's tag on the printed map, in the free spot nearest its tables.
    const placed: [number, number, number, number][] = [];
    const tags = onMap.map(s => ({s, ts: s.tables.map(id => layout.tables.find(t => t.id === id)).filter((t): t is Table => !!t)})).filter(x => x.ts.length).map(({s, ts}) => {
      const others = layout.tables.filter(t => !s.tables.includes(t.id) && !isFixture(t));
      const w = (s.server?.name ?? "Pick-up").length * 8 + 44, spot = placeTag(layout, ts, w, placed, others);
      placed.push([spot[0] - w / 2 - 4, spot[1] - 17, spot[0] + w / 2 + 4, spot[1] + 17]);
      return {n: s.n, name: s.server?.name ?? "Pick-up", x: spot[0], y: spot[1]};
    });
    return sectionsSheet({
      title, day, service, width: layout.width, height: layout.height,
      tables: layout.tables.map(t => { const [hw, hh] = dimsOf(t); return {label: isFixture(t) ? (t.label || (t.shape === "bar" ? "BAR" : "HOST")) : t.label, x: t.x, y: t.y, round: isRound(t), hw, hh, section: sectionOf(t.id)?.n ?? null, fixture: isFixture(t)}; }),
      tags,
      sections: onMap.map(s => ({n: s.n, server: s.server?.name ?? "Pick-up", sas: s.sas.map(h => h.name), where: whereOf(layout, s.tables)})),
      helpers: [...helpers.values()].map(h => ({name: h.name, covers: h.covers.join("/")})),
      crew: crewToPrint(),
    }, {restaurant});
  };

  if (loading) return <>{bar(false)}<p className="muted py-6" role="status">Loading the floor map…</p></>;
  if (editing) return <><Notice text={error} error /><MapEditor restaurantId={restaurantId} start={layout ?? EMPTY_MAP} onCancel={() => setEditing(false)} onSave={saveMap} /></>;

  const closerTag = (id: string) => <>{closing.has(id) ? <span className="tn-closer">Closes</span> : null}<TrainingTag t={training.get(id)} day={day} /></>;
  const tablesOf = (s: Section) => layout ? whereOf(layout, s.tables) : "";
  const free = layout ? layout.tables.filter(t => !isFixture(t) && !sectionOf(t.id)).length : 0;
  const total = layout ? layout.tables.filter(t => !isFixture(t)).length : 0;

  // Sections: the map, and beside it (under it on a phone) the card that's open, then who has no section yet,
  // tonight's sections and the runners. Free tables make a new section; a section's table opens it, and while it's
  // open a tap takes a table off or adds a free one.
  const jobsLineOf = (userId: string) => {
    const mine = sidework?.given(userId) ?? [];
    if (!sidework) return null;
    return <div className="tn-card-jobs">{mine.length ? PHASES.flatMap(([phase, label]) => mine.filter(j => j.phase === phase)
      .map(j => <div key={j.key}><span data-no-translate>{j.title}</span>{" · "}<span className="muted">{label}</span></div>))
      : <div className="muted">No side work yet</div>}</div>;
  };
  const closeCard = () => { setSelected(null); setDrawing(new Set()); setConfirming(null); };

  // Where someone already is, in words, so a tap is never a surprise: "Section 1", "Sections 1/2", "Hot runner".
  const placeText = (list: Section[]) => { const ns = list.filter(x => !isPost(x)).map(x => x.n).sort((a, b) => a - b);
    return [...(ns.length ? [`${ns.length > 1 ? "Sections" : "Section"} ${ns.join("/")}`] : []), ...list.filter(isPost).map(x => x.name)]; };
  // The S.A.s of a section (each tap is saved), or of the section being drawn (null: kept until it's created).
  const saChips = (s: Section | null) => <div className="fs-people">
    <span className="fs-plabel">{sas.length && !(s && isFloor(s)) ? "S.A. (one can cover two sections)" : "S.A."}</span>
    <div className="fs-chips">
      {sas.map(p => { const theirs = placeText(covers(p.user_id).filter(x => x !== s)), who = {id: p.user_id, name: nameOf(p)};
        const on = (s ? s.sas : drawingSAs).some(h => h.id === p.user_id);
        return <button key={p.user_id} type="button" className="fs-chip" aria-pressed={on}
          onClick={() => s ? void toggleSA(s, who) : toggleDrawingSA(who)}>
          <span data-no-translate>{nameOf(p)}</span>{theirs.length ? theirs.map(t => <small key={t}>{t}</small>) : <small data-no-translate>{clock(p.starts_at)}</small>}{inTraining(training.get(p.user_id), day) && <small className="trn-chip">Training</small>}</button>; })}
    </div>
    {!sas.length && <p className="muted text-xs">No S.A.s on the published schedule for this service.</p>}
  </div>;
  // A runner post (Hot or Cold runner): the people scheduled as Runner tonight, then, behind "+ Not a runner? Add
  // someone else", everyone else on tonight who isn't kitchen (S.A.s first). Open at once when no runner is on.
  const postChips = (s: Section) => {
    // Beside each name: where they already are, else their start time (runners) or their role (everyone else).
    const chip = (p: OnShift, runner: boolean) => { const theirs = covers(p.user_id).filter(x => x !== s);
      const tag = theirs.length ? theirs.map(x => isPost(x) ? x.name : String(x.n)).join("/") : runner ? clock(p.starts_at) : roleHere(p.shift_position) === "sa" ? "S.A." : p.shift_position;
      return <button key={p.user_id} type="button" className="fs-chip" aria-pressed={s.sas.some(h => h.id === p.user_id)} onClick={() => void toggleSA(s, {id: p.user_id, name: nameOf(p)})}>
        <span data-no-translate>{nameOf(p)}</span><small>{tag}</small></button>; };
    const rest = [...sas, ...notUsual];
    const open = postOthers || !runners.length || rest.some(p => s.sas.some(h => h.id === p.user_id));
    return <div className="fs-people">
      {runners.length ? <><span className="fs-plabel">Runners on the schedule</span>
        <div className="fs-chips">{runners.map(p => chip(p, true))}</div>
        <p className="muted text-xs">Tap a name to put them here. Tap again to take them off.</p></>
        : <><span className="fs-plabel">No runner on the schedule tonight</span><p className="muted text-xs">Nobody is scheduled as Runner for this service.</p></>}
      {open ? rest.length > 0 && <><span className="fs-plabel">Add someone else</span>
        <div className="fs-chips">{rest.map(p => chip(p, false))}</div>
        <p className="muted text-xs">Just for tonight. Their schedule doesn't change.</p></>
        : rest.length > 0 && <div><button type="button" className="swj-more" onClick={() => setPostOthers(true)}><Plus size={14} aria-hidden="true" /><span>Not a runner? Add someone else</span></button></div>}
    </div>;
  };
  const serverChips = (s: Section | null) => <div className="fs-people">
    <span className="fs-plabel">Server</span>
    <div className="fs-chips">
      {(s ? servers : freeServers).map(p => { const other = onMap.find(x => x.server?.id === p.user_id && x !== s);
        const on = s ? s.server?.id === p.user_id : pickedServer?.user_id === p.user_id;
        return <button key={p.user_id} type="button" className="fs-chip" aria-pressed={on}
          onClick={() => s ? void setServer(s, on ? null : {id: p.user_id, name: nameOf(p)}) : setSelected(on ? null : `srv-${p.user_id}`)}>
          <span data-no-translate>{nameOf(p)}</span>{other ? <small>{`Section ${other.n}`}</small> : <small data-no-translate>{clock(p.starts_at)}</small>}{inTraining(training.get(p.user_id), day) && <small className="trn-chip">Training</small>}</button>; })}
      <button type="button" className="fs-chip" aria-pressed={s ? !s.server : !pickedServer} onClick={() => s ? void setServer(s, null) : setSelected(null)}>Pick-up</button>
    </div>
    {!servers.length && <p className="muted text-xs">No servers on the published schedule for this service. Which positions count as servers is set in Schedule, Settings.</p>}
  </div>;

  // The card: a section, the section being drawn, a runner post or an S.A. who isn't placed yet.
  const card = (() => {
    if (!layout) return null;
    const close = <button type="button" className="tn-card-x" aria-label="Close" onClick={closeCard}><X size={16} aria-hidden="true" /></button>;
    if (drawing.size) return <div className="tn-card" role="dialog" aria-label={`New section ${nextNumber}`}>
      {close}
      <h3 className="tn-card-title"><span className={`tn-n tone-${sectionTone(nextNumber)}`} data-no-translate>{nextNumber}</span><span>{`New section ${nextNumber}`}</span></h3>
      <p className="muted text-xs"><span>Tables</span>{" "}<span data-no-translate>{whereOf(layout, [...drawing])}</span></p>
      {serverChips(null)}
      {saChips(null)}
      <div className="fs-actions tn-card-foot"><button type="button" className="btn secondary" onClick={closeCard}><Trash2 size={14} aria-hidden="true" />Discard</button>
        <button type="button" className="btn" onClick={() => void createSection()}>{`Create section ${nextNumber}`}</button></div>
    </div>;
    if (current && !isPost(current)) return <div className="tn-card" role="dialog" aria-label={`Section ${current.n}`}>
      {close}
      <h3 className="tn-card-title"><span className={`tn-n tone-${sectionTone(current.n)}`} data-no-translate>{current.n}</span><span>{`Section ${current.n}`}</span></h3>
      <p className="muted text-xs"><span>Tables</span>{" "}<span data-no-translate>{tablesOf(current)}</span><br /><span>Tap a table on the map to take it off or add it.</span></p>
      {serverChips(current)}
      {saChips(current)}
      {confirming === current.n
        ? <div className="tn-confirm" role="alertdialog" aria-label={`Delete section ${current.n}?`}>
            <p>{`Delete section ${current.n}? Its tables go back to free and nobody works it.`}</p>
            <div className="fs-actions"><button type="button" className="btn secondary" onClick={() => setConfirming(null)}>Keep the section</button>
              <button type="button" className="btn secondary tn-danger" onClick={() => void deleteSection(current)}><Trash2 size={14} aria-hidden="true" />Delete</button></div>
          </div>
        : <div className="fs-actions tn-card-foot"><button type="button" className="btn secondary" onClick={() => setConfirming(current.n)}><Trash2 size={14} aria-hidden="true" />{`Delete section ${current.n}`}</button>
            <button type="button" className="btn secondary" onClick={closeCard}>Done</button></div>}
    </div>;
    if (current && isFloor(current)) return <div className="tn-card" role="dialog" aria-label={WHOLE_FLOOR}>
      {close}<h3 className="tn-card-title"><span>{WHOLE_FLOOR}</span></h3>
      <p className="muted text-xs">For a quiet shift: these S.A.s help every section.</p>
      {saChips(current)}
      <div className="fs-actions tn-card-foot"><span /><button type="button" className="btn secondary" onClick={closeCard}>Done</button></div>
    </div>;
    if (current && isPost(current)) return <div className="tn-card" role="dialog" aria-label={current.name}>
      {close}<h3 className="tn-card-title"><span>{current.name}</span></h3>{postChips(current)}
    </div>;
    if (pickedSA) return <div className="tn-card" role="dialog" aria-label={nameOf(pickedSA)}>
      {close}<h3 className="tn-card-title"><span data-no-translate>{nameOf(pickedSA)}</span>{closerTag(pickedSA.user_id)}</h3>
      {jobsLineOf(pickedSA.user_id)}
      <div className="fs-people">
        <span className="fs-plabel">Helps in</span>
        <div className="fs-chips">
          {sections.map(s => <button key={keyOf(s)} type="button" className="fs-chip" aria-pressed={s.sas.some(h => h.id === pickedSA.user_id)} onClick={() => void toggleSA(s, {id: pickedSA.user_id, name: nameOf(pickedSA)})}>
            {isPost(s) ? <span>{s.name}</span> : <><span>{`Section ${s.n}`}</span><small data-no-translate>{s.server?.name ?? ""}</small></>}</button>)}
        </div>
        {!onMap.length && <p className="muted text-xs">No sections yet. Draw them on the map first.</p>}
      </div>
    </div>;
    return null;
  })();

  // Beside the map (under it on a phone): who isn't on it yet, and the runners. Tap a server, then tables; tap an S.A. or a runner to place them.
  const unplacedSAs = sas.filter(p => !covers(p.user_id).length);
  // While a section is being drawn, a tap on a name picks them for it instead of dropping the tables.
  const pickWaiting = (p: OnShift, sa: boolean) => {
    if (!drawing.size) choose(`${sa ? "sa" : "srv"}-${p.user_id}`);
    else if (sa) toggleDrawingSA({id: p.user_id, name: nameOf(p)});
    else setSelected(x => x === `srv-${p.user_id}` ? null : `srv-${p.user_id}`);
  };
  const waitingList = <div className="tn-sum-group">
    <div className="tn-sum-head"><p className="section-chip">No section yet</p></div>
    <div className="fs-chips">
      {freeServers.map(p => <button key={p.user_id} type="button" className="fs-chip" aria-pressed={pickedServer?.user_id === p.user_id} onClick={() => pickWaiting(p, false)}>
        <span data-no-translate>{nameOf(p)}</span><small>Server</small>{closing.has(p.user_id) && <small>Closes</small>}</button>)}
      {unplacedSAs.map(p => <button key={p.user_id} type="button" className="fs-chip" aria-pressed={drawing.size ? drawingSAs.some(h => h.id === p.user_id) : pickedSA?.user_id === p.user_id} onClick={() => pickWaiting(p, true)}>
        <span data-no-translate>{nameOf(p)}</span><small>S.A.</small></button>)}
      {!freeServers.length && !unplacedSAs.length && <span className="muted text-sm">{people.length ? "Everyone is on the map." : "Nobody on the published schedule for this service yet."}</span>}
      {!people.length && onOpenSchedule && <button type="button" className="btn secondary" onClick={onOpenSchedule}>Open the schedule</button>}
    </div>
  </div>;
  const runnerList = <div className="tn-sum-group">
    <div className="tn-sum-head"><p className="section-chip">Runners</p></div>
    <div className="fs-chips">
      {sections.filter(x => isPost(x) && !isFloor(x)).map(s => <button key={keyOf(s)} type="button" className="fs-chip" aria-pressed={selected === keyOf(s)} onClick={() => choose(keyOf(s))}>
        <span>{s.name}</span>{s.sas.length ? <small data-no-translate>{s.sas.map(h => h.name).join(", ")}</small> : <small>Nobody yet</small>}</button>)}
    </div>
  </div>;
  const strip = layout && <div className="tn-strip"><span className="tn-legend"><span className="tn-free-dot" aria-hidden="true" /><span>Not in a section</span><span className="muted">{`${free} of ${total} tables`}</span></span></div>;

  // The tags on the map (the printed sheet places its tags the same way).
  const tags = (() => {
    if (!layout) return [];
    const placed: [number, number, number, number][] = [];
    const f = narrow ? 24 : 17, h = Math.round(f * 1.9);
    return onMap.map(s => ({s, ts: s.tables.map(id => layout.tables.find(t => t.id === id)).filter((t): t is Table => !!t)})).filter(x => x.ts.length).map(({s, ts}) => {
      const text = tagText(s.n, s.server ? s.server.name || "Team member" : null, s.sas.map(x => x.name));
      const w = Math.round(text.length * f * 0.6 + f * 1.6);
      const others = layout.tables.filter(t => !s.tables.includes(t.id) && !isFixture(t));
      const [x, y] = placeTag(layout, ts, w, placed, others);
      placed.push([x - w / 2 - 4, y - h / 2 - 4, x + w / 2 + 4, y + h / 2 + 4]);
      return {n: s.n, text, x, y, w, h, f};
    });
  })();

  // Tonight's summary beside the map (under it on a phone): what's left to sort out and who has no section yet,
  // then each section with its server, S.A.s, tables and how their side work is going; tap one to see each
  // person's jobs. Then the runners. It stays up to date on its own (096).
  const today = day === localDate();
  const phaseName = (phase: Phase) => PHASE_TITLES.find(([x]) => x === phase)?.[1] ?? "";
  // During is a reminder for the whole shift: it's listed, but it has no check and doesn't count.
  const jobsOfPerson = (id: string) => !sidework ? [] : sidework.given(id).map(j => {
    const h = sidework.holders(j.key).find(x => x.user_id === id);
    const done = !!h?.done;
    return {...j, done, stepsDone: h?.stepsDone ?? 0, steps: sidework.cards.find(c => c.key === j.key)?.steps ?? 0,
      late: sidework.sent && isLate(j.phase, done, sidework.opens, now, today, j.dueBy)};
  });
  type PersonJob = ReturnType<typeof jobsOfPerson>[number];
  const crewOf = (s: Section) => [...(s.server ? [{id: s.server.id, name: s.server.name, role: "Server"}] : []), ...s.sas.map(h => ({id: h.id, name: h.name, role: "S.A."}))];
  const whenOf = (j: PersonJob): string[] => {
    if (j.late) { const due = dueAt(sidework?.opens ?? null, j.dueBy); return due === null ? ["Late"] : [`Was due at ${clockOf(due)}`]; }
    if (!j.done && j.stepsDone) return [phaseName(j.phase), j.steps ? `${j.stepsDone} of ${j.steps} steps` : "Started"];
    return [phaseName(j.phase), j.done ? "" : ownTime(j.phase, sidework?.opens ?? null, j.dueBy)].filter(Boolean);
  };
  const progressView = (jobs: PersonJob[]) => {
    const p = progressOf(jobs.filter(j => j.phase !== "during"));
    if (!sidework) return null;
    if (!p.total) return <span className="tn-sum-prog muted">No side work</span>;
    if (!sidework.sent) return <span className="tn-sum-prog muted">{p.total === 1 ? "1 job · not sent" : `${p.total} jobs · not sent`}</span>;
    const all = p.done === p.total;
    return <span className={`tn-sum-prog${p.late ? " late" : all ? " ok" : ""}`}>
      <span>{p.late ? `${p.done} of ${p.total} · late` : `${p.done} of ${p.total}`}</span>
      <span className="tn-meter" aria-hidden="true"><i style={{width: `${(p.done / p.total) * 100}%`}} /></span></span>;
  };
  const changeSection = (s: Section) => {
    setFocus(null); setDrawing(new Set()); setConfirming(null); setSelected(String(s.n));
    window.setTimeout(() => document.querySelector(".tn-card")?.scrollIntoView({block: "nearest", behavior: "smooth"}), 60);
  };
  const floorPost = sections.find(isFloor);
  const noServer = onMap.filter(s => !s.server);
  const freeLabels = layout ? layout.tables.filter(t => !isFixture(t) && !sectionOf(t.id)).map(t => t.label || t.group || "").filter(Boolean).sort(byTableNumber) : [];
  const summary = <aside className="tn-sum" aria-label="Sections tonight">
    {onMap.length > 0 && (noServer.length > 0 || freeLabels.length > 0) && <div className="tn-sum-alerts">
      {noServer.map(s => <button key={s.n} type="button" className="tn-sum-alert" onClick={() => changeSection(s)}>
        <span className="tn-sum-x" aria-hidden="true">!</span><span>{`Section ${s.n} has no server. Tap to pick one.`}</span></button>)}
      {freeLabels.length > 0 && <p className="tn-sum-alert"><span className="tn-sum-x" aria-hidden="true">!</span>
        <span>{freeLabels.length > 6 ? `${freeLabels.length} tables aren't in any section.` : freeTablesText(freeLabels)}</span></p>}
    </div>}
    {waitingList}
    {(onMap.length > 0 || !!floorPost?.sas.length) && <><div className="tn-sum-head"><p className="section-chip">Sections tonight</p><span className="tn-space" />
      {live ? <span className="tn-live"><i aria-hidden="true" /><span>Live</span></span> : sidework && <span className="muted text-xs">Side work done</span>}</div>
    <ul className="tn-sum-rows">
      {floorPost && (sas.length > 0 || floorPost.sas.length > 0) && <li className="tn-sum-row">
        <button type="button" className="tn-sum-btn" aria-pressed={selected === keyOf(floorPost)} onClick={() => choose(keyOf(floorPost))}>
          <span className="tn-n tn-n-all" aria-hidden="true"><Users size={14} /></span>
          <span className="tn-sum-who"><span className="tn-sum-name"><b>{WHOLE_FLOOR}</b></span>
            {floorPost.sas.length ? floorPost.sas.map(h => <span key={h.id} className="tn-sum-name tn-sum-helper"><b data-no-translate>{h.name || "Team member"}</b><small>S.A.</small>{closerTag(h.id)}</span>)
              : <span className="muted">One or two S.A.s for everyone? Pick them here.</span>}</span>
          {floorPost.sas.length > 0 && progressView(floorPost.sas.flatMap(h => jobsOfPerson(h.id)))}
        </button></li>}
      {onMap.slice().sort((a, b) => a.n - b.n).map(s => {
        const open = focus === s.n, crew = crewOf(s);
        const jobs = crew.flatMap(p => jobsOfPerson(p.id));
        return <li key={s.n} className={`tn-sum-row${open ? " open" : ""}`}>
          <button type="button" className="tn-sum-btn" aria-expanded={open} onClick={() => { setSelected(null); setConfirming(null); setDrawing(new Set()); setFocus(open ? null : s.n); }}>
            <span className={`tn-n tone-${sectionTone(s.n)}`} data-no-translate>{s.n}</span>
            <span className="tn-sum-who">
              <span className="tn-sum-name">{s.server ? <b data-no-translate>{nameOf(s.server)}</b> : <b>Pick-up</b>}{s.server && <small>Server</small>}{s.server && closerTag(s.server.id)}
              </span>
              {s.sas.length ? s.sas.map(h => <span key={h.id} className="tn-sum-name tn-sum-helper"><b data-no-translate>{h.name || "Team member"}</b><small>S.A.</small>{closerTag(h.id)}</span>)
                : <span className="tn-sum-sa muted">{floorPost?.sas.length ? "S.A.: whole floor" : "No S.A."}</span>}
              <small className="tn-sum-tables" data-no-translate>{tablesOf(s).split(", ").join(" · ")}</small>
            </span>
            {progressView(jobs)}
          </button>
          {open && <div className="tn-sum-detail">
            {crew.map(p => { const mine = jobsOfPerson(p.id), pr = progressOf(mine.filter(j => j.phase !== "during"));
              return <div key={p.id} className="tn-sum-person">
                <div className="tn-sum-phead"><span><b data-no-translate>{p.name || "Team member"}</b>{" · "}<span>{p.role}</span></span>
                  {sidework?.sent && pr.total > 0 && <span className={pr.late ? "late" : pr.done === pr.total ? "ok" : ""}>{`${pr.done} of ${pr.total}`}</span>}</div>
                {mine.length ? mine.map(j => <div key={j.key} className="tn-sum-job">
                  <span className={`tn-sum-dot${j.phase === "during" ? " tn-sum-bell" : j.done ? " done" : j.late ? " late" : j.stepsDone ? " half" : ""}`} aria-hidden="true">{j.phase === "during" ? <Bell size={12} /> : j.done && <Check size={11} />}</span>
                  <span className="tn-sum-title" data-no-translate>{j.title}</span>
                  <span className={`tn-sum-when${j.late ? " late" : ""}`}>{whenOf(j).map((w, i) => <span key={i}>{i ? " · " : ""}{w}</span>)}</span>
                </div>) : <p className="muted text-sm">No side work yet</p>}
              </div>; })}
            {!crew.length && <p className="muted text-sm">Nobody works this section yet.</p>}
            <div className="fs-actions">
              <button type="button" className="btn secondary" onClick={() => changeSection(s)}><Pencil size={14} aria-hidden="true" />Change who works it</button>
              {onMessage && s.server && <button type="button" className="btn secondary" onClick={() => onMessage(s.server!.id)}><MessageCircle size={14} aria-hidden="true" />
                {`Send ${firstName(s.server.name) || "Team member"} a message`}</button>}
            </div>
          </div>}
        </li>;
      })}
    </ul>
    </>}
    {runnerList}
  </aside>;

  const map = <section className={`swb-card fs-map tn-map${zoom > FIT ? " tn-zoomed" : ""}`} aria-label="Floor map">
    {layout ? <>
      <div className="swb-card-head"><p className="section-chip">Floor</p>
        <span className="muted text-xs tn-hint">{drawing.size ? "Drawing a section" : pickedServer ? <>{"Tap tables for "}<span data-no-translate>{nameOf(pickedServer)}</span></>
          : zoom > FIT ? <><span className="tn-wide">Tap a section to see who works it, or free tables to draw one</span><span className="tn-narrow">Drag to move</span></>
          : <><span className="tn-wide">Tap a section to see who works it, or free tables to draw one</span><span className="tn-narrow">Tap a section</span></>}</span>
        <span className="tn-zoomer" role="group" aria-label="Zoom">
          <button type="button" className="tn-zoom-btn" aria-label="Zoom out" disabled={zoom === 0} onClick={() => zoomTo(z => z - 1)}><Minus size={16} aria-hidden="true" /></button>
          <button type="button" className="tn-zoom-pct" aria-pressed={zoom === FIT} aria-label="Fit the whole floor" onClick={() => zoomTo(() => FIT)} data-no-translate>{`${Math.round(ZOOMS[zoom] * 100)}%`}</button>
          <button type="button" className="tn-zoom-btn" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => zoomTo(z => z + 1)}><Plus size={16} aria-hidden="true" /></button>
        </span></div>
      <div className="tn-stage">
        <div className="tn-mapwrap">
        <div ref={scroller} className="fs-scroll" onPointerDown={startDrag} onScroll={track} style={zoom > FIT && fitHeight ? {height: `min(${Math.round(fitHeight * ZOOMS[zoom])}px, max(${fitHeight}px, 60vh))`} : undefined}>
          <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Floor map with tonight's sections" style={zoom !== FIT ? {width: `${ZOOMS[zoom] * 100}%`} : undefined}>
            {layout.walls.map((d, i) => <path key={i} className="fs-wall" d={d} />)}
            {layout.labels.map((l, i) => <text key={i} className="fs-area" x={l.x} y={l.y}>{l.text}</text>)}
            {layout.tables.map(t => {
              const own = sectionOf(t.id);
              // A table in a section wears its section's colour; the open section is drawn darker.
              const cls = (drawing.has(t.id) ? " drawing" : own ? ` in tone-${sectionTone(own.n)}${selected === String(own.n) || focus === own.n ? " sel" : ""}` : isFixture(t) ? "" : " free")
                + (focus !== null && own?.n !== focus ? " fs-dim" : "");
              return <g key={t.id} className={`fs-table${cls}`} role="button" tabIndex={0} aria-label={`Table ${t.label || t.group || t.id}`} aria-pressed={drawing.has(t.id)}
                onClick={() => tapTable(t.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tapTable(t.id); } }}>
                {/* A bigger, invisible tap area, used on a phone where the whole floor is small. */}
                {!isFixture(t) && <circle className="fs-hit" cx={t.x} cy={t.y} r={Math.max(...dimsOf(t)) + 12} />}
                <TableMark t={t} />
                {/* Which section the table is in: a small number on its corner. */}
                {own && !drawing.has(t.id) && (() => { const [w, h] = dimsOf(t); const c = isRound(t) ? 0.7 : 1;
                  return <g className="fs-badge" data-no-translate><circle cx={t.x + w * c} cy={t.y - h * c} r={10} /><text x={t.x + w * c} y={t.y - h * c}>{own.n}</text></g>; })()}
              </g>;
            })}
            {/* Each section's tag: its number, the server and the S.A.s, in the free spot nearest its tables. */}
            {!drawing.size && tags.map(g => <g key={g.n} className={`tn-tag tone-${sectionTone(g.n)}${focus !== null && focus !== g.n ? " fs-dim" : ""}`} aria-hidden="true" data-no-translate>
              <rect x={g.x - g.w / 2} y={g.y - g.h / 2} width={g.w} height={g.h} rx={g.h / 2} />
              <text x={g.x} y={g.y} style={{fontSize: `${g.f}px`}}>{g.text}</text></g>)}
          </svg>
        </div>
        {/* Zoomed in: the whole floor in small, with the part in view outlined. */}
        {zoom > FIT && <span className="tn-mini" aria-hidden="true" style={{aspectRatio: `${layout.width} / ${layout.height}`}}>
          <i style={{left: `${seen.l * 100}%`, top: `${seen.t * 100}%`, width: `${Math.min(1, seen.w) * 100}%`, height: `${Math.min(1, seen.h) * 100}%`}} /></span>}
        </div>
      </div>
    </> : <><p className="muted text-sm">This restaurant has no floor map yet. Place your tables once, then you draw tonight&apos;s sections on it here.</p>
      <div><button type="button" className="btn secondary" onClick={() => setEditing(true)}>Create the floor map</button></div></>}
    {strip}
  </section>;

  // Side work: job by job, in the order of the shift (app/sidework-board.tsx).
  async function copySidework() {
    if (!sidework) return;
    setSaved(""); setMenu(null);
    const n = await sidework.copyLastWeek();
    setSaved(n ? `${n} ${n === 1 ? "job" : "jobs"} copied from last ${weekdayName}. Look them over, then approve.` : `No side work from last ${weekdayName} to copy.`);
  }
  const roleLine = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") { const s = sectionOfServer(p.user_id); return s ? `Section ${s.n}` : "Server"; }
    if (!roleHere(p.shift_position)) {
      if (/runner/i.test(p.shift_position)) { const posts = covers(p.user_id).filter(isPost).map(s => s.name); return posts.length ? posts.join(" · ") : "Runner"; }
      const until = untilText(sidework?.extras[p.user_id]);
      return until ? `${p.shift_position} · ${until}` : p.shift_position;
    }
    // "Sections 1 and 2 · Hot runner": where they help, then any runner post (side work list, Dec 2026).
    const c = covers(p.user_id).filter(s => !isPost(s)).map(s => s.n).sort((a, b) => a - b);
    const posts = covers(p.user_id).filter(isPost).map(s => s.name);
    const where = c.length > 1 ? `Sections ${c.slice(0, -1).join(", ")} and ${c.at(-1)}` : c.length ? `Section ${c[0]}` : posts.length ? "" : "S.A.";
    return [where, ...posts].filter(Boolean).join(" · ");
  };
  const badgeOf = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") { const s = sectionOfServer(p.user_id); return s ? <span className={`tn-dot tone-${sectionTone(s.n)}`} data-no-translate>{s.n}</span> : null; }
    // An S.A. gets one badge: their section's dot, or "1/2" when they help in two. Runner posts are in the line under the name.
    const c = covers(p.user_id).filter(s => !isPost(s)).map(s => s.n).sort((a, b) => a - b);
    return c.length > 1 ? <span className="tn-pill" data-no-translate>{c.join("/")}</span>
      : c.length ? <span className={`tn-dot tone-${sectionTone(c[0])}`} data-no-translate>{c[0]}</span> : null;
  };
  // Where someone sits in the side work lists: by section, servers and S.A.s alike (no section: last).
  const rankOf = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") return sectionOfServer(p.user_id)?.n ?? 99;
    return Math.min(99, ...covers(p.user_id).filter(s => !isPost(s)).map(s => s.n));
  };
  const swGrid = sidework ? !people.length ? <section className="swb-card tn-sw" aria-label="Side work">
    <p className="muted text-sm">Nobody on the published schedule for this service yet.</p>
    {onOpenSchedule && <div><button type="button" className="btn secondary" onClick={onOpenSchedule}>Open the schedule</button></div>}
  </section> : <SideworkBoard sidework={sidework} servers={servers} sas={sas} runners={runners} extras={extras} others={others} badge={badgeOf} where={roleLine} rank={rankOf} closerTag={closerTag} nameOf={nameOf} today={day === localDate()} sections={sectionsWaiting ? onMap.length : 0} sending={sending} onApprove={() => void approve()} onOpenSetup={onOpenSetup} /> : null;

  const status = [saved || (postedAt ? `Sections sent at ${clock(postedAt)}. Changes go out as you make them.` : onMap.length ? "Sections are saved. The team sees them once you send." : ""), sidework?.status || sidework?.note || ""].filter(Boolean);
  const note = sidework?.status ? sidework.note : "";
  const showSidework = view === "sidework" && !!sidework;
  return <div className="tn">
    {bar(!!layout)}
    <Notice text={error} error />
    {showSidework ? swGrid : <div className={`tn-grid tn-solo${summary ? " tn-with-sum" : ""}`}>{map}{card && <div className="tn-panel">{card}</div>}{summary}</div>}
    {status.map((line, i) => <p key={line} className="muted mt-3 text-xs"><span>{line}</span>{note && i === status.length - 1 && <>{" "}<span>{note}</span></>}</p>)}
  </div>;
}

// Edit map: drag tables to move them, add tables, and change a table's number, shape or area. Nothing is
// saved until Save map; sections already drawn keep their tables (a deleted table just drops out of them).
function MapEditor({restaurantId, start, onCancel, onSave}: {restaurantId: string; start: FloorLayout; onCancel: () => void; onSave: (layout: FloorLayout) => Promise<boolean>}) {
  const [map, setMap] = useState<FloorLayout>(start);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  // The photo behind the map: its link, and the photos to delete once the map is saved (or cancelled).
  const [photoUrl, setPhotoUrl] = useState("");
  const uploaded = useRef<string[]>([]);
  useEffect(() => {
    let live = true;
    if (!map.background) { setPhotoUrl(""); return; }
    void photoLinks([map.background]).then(links => { if (live) setPhotoUrl(links[map.background!] ?? ""); }).catch(() => {});
    return () => { live = false; };
  }, [map.background]);
  // Adding a whole row at once: how many, the first number, the shape and which way the row runs.
  const [row, setRow] = useState({count: 5, first: "", shape: "r" as Table["shape"], down: false});
  const svg = useRef<SVGSVGElement>(null);
  // A press on a table: a tap opens it to edit; holding and moving drags it.
  const drag = useRef<{id: string; dx: number; dy: number; sx: number; sy: number; moved: boolean} | null>(null);
  const numberInput = useRef<HTMLInputElement>(null);
  const [focusNumber, setFocusNumber] = useState(0);
  useEffect(() => { if (focusNumber) { numberInput.current?.focus(); numberInput.current?.select(); } }, [focusNumber]);
  const table = map.tables.find(t => t.id === picked) ?? null;
  const snap = (v: number) => Math.round(v / 5) * 5;

  const toMap = (e: ReactPointerEvent) => {
    const el = svg.current, m = el?.getScreenCTM();
    if (!el || !m) return {x: 0, y: 0};
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return {x: p.x, y: p.y};
  };
  const change = (id: string, patch: Partial<Table>) => setMap(m => ({...m, tables: m.tables.map(t => t.id === id ? {...t, ...patch} : t)}));

  function startDrag(e: ReactPointerEvent, t: Table) {
    e.preventDefault();
    const p = toMap(e);
    drag.current = {id: t.id, dx: p.x - t.x, dy: p.y - t.y, sx: e.clientX, sy: e.clientY, moved: false};
  }
  function moveDrag(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    // Only a real move (more than a few pixels) starts dragging; a tap stays a tap.
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return;
      d.moved = true;
      setPicked(d.id);
      svg.current?.setPointerCapture(e.pointerId);
    }
    const p = toMap(e), t = map.tables.find(x => x.id === d.id);
    if (!t) return;
    const [w, h] = dimsOf(t);
    change(d.id, {x: Math.min(map.width - w, Math.max(w, snap(p.x - d.dx))), y: Math.min(map.height - h, Math.max(h, snap(p.y - d.dy)))});
  }
  const nextNumber = () => { const numbers = map.tables.filter(t => !isFixture(t)).map(t => Number(t.label)).filter(n => Number.isFinite(n) && n > 0); return numbers.length ? Math.max(...numbers) + 1 : 1; };
  const newId = (i = 0) => `t${Date.now().toString(36)}${i}`;
  const fit = (shape: Table["shape"], x: number, y: number, turned?: boolean) => { const [w, h] = dimsOf({shape, turned}); return {x: snap(Math.min(map.width - w, Math.max(w, x))), y: snap(Math.min(map.height - h, Math.max(h, y)))}; };
  // A copy of a table right next to it, with the next free number.
  function duplicate(t: Table) {
    const [w] = dimsOf(t), id = newId();
    const label = isFixture(t) || !/^\d+$/.test(t.label) ? t.label : String(nextNumber());
    setMap(m => ({...m, tables: [...m.tables, {...t, id, label, ...fit(t.shape, t.x + 2 * w + 20, t.y, t.turned)}]}));
    setPicked(id);
  }
  // A row of tables, numbered one after another, spaced by their size, starting near the top left.
  function addRow() {
    const count = Math.max(1, Math.min(20, Math.round(row.count) || 1));
    const first = Number(row.first) > 0 ? Math.round(Number(row.first)) : nextNumber();
    const [w, h] = dims(row.shape), step = row.down ? 2 * h + 24 : 2 * w + 24;
    const start = {x: w + 40, y: h + 40};
    const made: Table[] = Array.from({length: count}, (_, i) => ({id: newId(i), label: row.shape === "c" ? "" : String(first + i), shape: row.shape,
      ...fit(row.shape, start.x + (row.down ? 0 : i * step), start.y + (row.down ? i * step : 0))}));
    setMap(m => ({...m, tables: [...m.tables, ...made]}));
    setPicked(null);
  }
  async function addPhoto(file: File | undefined) {
    if (!file || !supabase) return;
    setProblem(""); setBusy(true);
    try {
      const shrunk = await shrinkPhoto(file);
      const path = `${restaurantId}/floor/${crypto.randomUUID()}.${shrunk.type === "image/png" ? "png" : shrunk.type === "image/webp" ? "webp" : "jpg"}`;
      const up = await supabase.storage.from("menu-photos").upload(path, shrunk, {contentType: shrunk.type, cacheControl: "31536000"});
      if (up.error) throw up.error;
      uploaded.current.push(path);
      setMap(m => ({...m, background: path}));
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      setProblem(/row-level|policy|403|Unauthorized/i.test(text) ? "The photo couldn't be saved: it needs database update 061." : "The photo couldn't be added. Try a JPG or PNG.");
    } finally { setBusy(false); }
  }
  async function finish(saved: boolean, next?: FloorLayout) {
    // Photos added in this edit and not kept, and the one replaced if the map was saved, are deleted.
    const keep = saved ? next?.background : start.background;
    const drop = [...uploaded.current, ...(saved && start.background ? [start.background] : [])].filter(p => p && p !== keep);
    if (drop.length) await supabase?.storage.from("menu-photos").remove(drop);
    uploaded.current = [];
  }
  function addTable() {
    const label = String(nextNumber());
    const id = newId();
    // A little apart from the last table added, so several new ones don't sit on top of each other.
    const offset = (map.tables.filter(t => t.id.startsWith("t")).length % 6) * 30;
    setMap(m => ({...m, tables: [...m.tables, {id, label, x: snap(m.width / 2 + offset), y: snap(m.height / 2 + offset), shape: "s"}]}));
    setPicked(id);
  }
  function removeTable(id: string) {
    setMap(m => ({...m, tables: m.tables.filter(t => t.id !== id)}));
    setPicked(null);
  }
  async function save() {
    setBusy(true);
    const clean = {...map, tables: map.tables.map(t => ({...t, label: t.label.trim().slice(0, 8), group: t.group?.trim().slice(0, 30) || undefined}))};
    const ok = await onSave(clean);
    if (ok) await finish(true, clean);
    setBusy(false);
  }

  return <div className="swb-grid fs-grid">
    <section className="swb-card fs-map" aria-label="Edit the floor map">
      <div className="swb-card-head"><p className="section-chip">Edit map</p><span className="muted text-xs">{`${map.tables.length} ${map.tables.length === 1 ? "table" : "tables"}`}</span></div>
      <div className="fs-scroll">
        <svg ref={svg} className="fs-edit" viewBox={`0 0 ${map.width} ${map.height}`} role="img" aria-label="Floor map, editing"
          onPointerMove={moveDrag} onPointerCancel={() => { drag.current = null; }}
          onPointerUp={() => { const d = drag.current; drag.current = null; if (d && !d.moved) { setPicked(d.id); setFocusNumber(n => n + 1); } }}>
          <defs><pattern id="fs-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" className="fs-dot" /></pattern></defs>
          {photoUrl && <image className="fs-photo" href={photoUrl} x="0" y="0" width={map.width} height={map.height} preserveAspectRatio="xMidYMid meet" />}
          <rect className="fs-grid-bg" x="0" y="0" width={map.width} height={map.height} fill="url(#fs-dots)" onPointerDown={() => setPicked(null)} />
          {map.tables.map(t => <g key={t.id} className={`fs-table fs-move${picked === t.id ? " picked" : ""}`} role="button" tabIndex={0} aria-label={`Table ${t.label || t.group || t.id}`} aria-pressed={picked === t.id}
            onPointerDown={e => startDrag(e, t)}
            onKeyDown={e => {
              const step = e.shiftKey ? 20 : 5, moves: Record<string, [number, number]> = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
              if (moves[e.key]) { e.preventDefault(); change(t.id, {x: t.x + moves[e.key][0], y: t.y + moves[e.key][1]}); }
              if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setPicked(t.id); setFocusNumber(n => n + 1); }
            }}>
            <TableMark t={t} />
          </g>)}
        </svg>
      </div>
      <div className="fs-foot">
        <span className="muted text-xs">Drag a table to move it. Tap it to change its number or shape.</span>
        <span className="fs-actions">
          <button type="button" className="btn secondary" onClick={addTable}><Plus size={14} aria-hidden="true" />Add table</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={() => { void finish(false); onCancel(); }}>Cancel</button>
          <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save map"}</button>
        </span>
      </div>
    </section>

    <div className="fs-side">
      <section className="swb-card" aria-label="Table">
        <div className="swb-card-head"><b>{table ? (isFixture(table) ? (table.shape === "bar" ? "Bar" : "Host stand") : table.label ? `Table ${table.label}` : "Seat") : "Pick a table"}</b>
          {table && <span className="fs-actions">
            <button type="button" className="icon-chip" aria-label="Duplicate" title="Duplicate" onClick={() => duplicate(table)}><Copy size={14} /></button>
            <button type="button" className="icon-chip" aria-label="Delete table" title="Delete table" onClick={() => removeTable(table.id)}><Trash2 size={14} /></button></span>}</div>
        {!table ? <>
          <p className="muted text-sm">Tap a table on the map to change it, or add a new one.</p>
          <div className="fs-people">
            <span className="fs-plabel">Photo of your floor plan</span>
            <p className="muted text-xs">Add a photo or a screenshot of your printed plan: it shows faintly behind the tables so you can place them on top, like tracing. Only you see it here.</p>
            <div className="fs-chips">
              <label className="btn secondary fs-file">{map.background ? "Change the photo" : "Add a photo"}<input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={e => { void addPhoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
              {map.background && <button type="button" className="btn secondary" disabled={busy} onClick={() => setMap(m => ({...m, background: undefined}))}>Remove the photo</button>}
            </div>
            {problem && <p className="muted text-xs" role="alert">{problem}</p>}
          </div>
          <div className="fs-people">
            <span className="fs-plabel">Add a row of tables</span>
            <div className="fs-row-form">
              <label><span className="fs-plabel">How many</span><input className="fs-input" type="number" min={1} max={20} value={row.count} onChange={e => setRow({...row, count: Number(e.target.value)})} /></label>
              <label><span className="fs-plabel">First number</span><input className="fs-input" inputMode="numeric" value={row.first} placeholder={String(nextNumber())} onChange={e => setRow({...row, first: e.target.value.replace(/\D/g, "").slice(0, 4)})} /></label>
            </div>
            <div className="fs-chips">
              {([["r", "Round"], ["s", "Square"], ["w", "Long"], ["c", "Seat"]] as [Table["shape"], string][]).map(([shape, name]) =>
                <button key={shape} type="button" className="fs-chip" aria-pressed={row.shape === shape} onClick={() => setRow({...row, shape})}>{name}</button>)}
            </div>
            <div className="fs-chips">
              <button type="button" className="fs-chip" aria-pressed={!row.down} onClick={() => setRow({...row, down: false})}>Across</button>
              <button type="button" className="fs-chip" aria-pressed={row.down} onClick={() => setRow({...row, down: true})}>Down</button>
            </div>
            <div><button type="button" className="btn secondary" onClick={addRow}><Plus size={14} aria-hidden="true" />Add the row</button></div>
            <p className="muted text-xs">The row starts at the top left: drag each table into place.</p>
          </div>
        </> : <>
          <label className="fs-people"><span className="fs-plabel">{isFixture(table) ? "Name on the map" : "Number"}</span>
            <input ref={numberInput} className="fs-input" value={table.label} maxLength={8} inputMode="text" onChange={e => change(table.id, {label: e.target.value})} placeholder="Leave empty for a counter seat" /></label>
          <div className="fs-people"><span className="fs-plabel">Shape</span>
            <div className="fs-chips">
              {([["r", "Round"], ["s", "Square"], ["w", "Long"], ["c", "Seat"], ["bar", "Bar"], ["host", "Host stand"]] as [Table["shape"], string][]).map(([shape, name]) =>
                <button key={shape} type="button" className="fs-chip" aria-pressed={table.shape === shape} onClick={() => change(table.id, {shape,
                  // The bar and the host stand are named, not numbered.
                  ...(shape === "bar" || shape === "host" ? (/^\d*$/.test(table.label) ? {label: shape === "bar" ? "BAR" : "HOST"} : {}) : (/^(BAR|HOST)$/.test(table.label) ? {label: ""} : {}))})}>{name}</button>)}
              {(table.shape === "w" || isFixture(table)) && <button type="button" className="fs-chip" aria-pressed={!!table.turned} onClick={() => change(table.id, {turned: !table.turned})}>Stand it on end</button>}
            </div>
          </div>
          <label className="fs-people"><span className="fs-plabel">Area (optional)</span>
            <input className="fs-input" value={table.group ?? ""} maxLength={30} onChange={e => change(table.id, {group: e.target.value})} placeholder="Like Sushi counter" /></label>
          <p className="muted text-xs">Seats without a number show by their area in the list of sections.</p>
        </>}
      </section>
    </div>
  </div>;
}
