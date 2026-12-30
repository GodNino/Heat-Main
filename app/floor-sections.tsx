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
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, Copy, Footprints, MessageCircle, Minus, MoreHorizontal, Plus, Trash2, UserPlus, Users } from "lucide-react";
import { createPortal } from "react-dom";
import { supabase } from "@/lib/supabase";
import { Notice } from "./ui";
import { SideworkBoard } from "./sidework-board";
import { NightBox, sideworkNeeds, type Need } from "./night-box";
import { sectionShapes } from "@/lib/section-shapes";
import { isKitchen } from "@/lib/schedule";
import { untilText } from "@/lib/sidework-times";
import { closers, nightRole, type OnShift, type Phase, type Role, type SideRoles } from "@/lib/sidework-plan";
import { WHOLE_FLOOR, swapServer, byTableNumber, fillServers, firstName, listNumbers, nextSection, renumber, SECTION_TONES, sectionTone, tagText } from "@/lib/tonight-team";
import { useLiveTable } from "./live";
import { localDate, type FloorRow } from "./floor-plan";
import { DownloadSheet } from "./sheet-download";
import { photoLinks, shrinkPhoto } from "./photos";
import { notify } from "./notifications";
import { printDate, sectionsSheet, sideworkSheet } from "@/lib/sheets";
import { PHASE_TITLES, clockOf, ownTime, phaseTime } from "@/lib/sidework-times";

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
// On screen a tag goes in the clear spot closest to one of its own tables (above it when there's a choice), touching no
// table and no other tag, and closer to its own tables than to anyone else's. Nothing when there's no such place: then
// placeTag finds the best one.
function clearSpot(layout: FloorLayout, ts: Table[], w: number, h: number, taken: [number, number, number, number][]): [number, number] | null {
  type Box = [number, number, number, number];
  const box = (t: Table): Box => { const [hw, hh] = dimsOf(t); return [t.x - hw, t.y - hh, t.x + hw, t.y + hh]; };
  const own = ts.map(box), others = layout.tables.filter(t => !ts.includes(t)).map(box);
  // How far apart two boxes are (0: they touch).
  const gap = (x: number, y: number, [a, b, c, d]: Box) => Math.hypot(Math.max(a - (x + w / 2), x - w / 2 - c, 0), Math.max(b - (y + h / 2), y - h / 2 - d, 0));
  const x0 = Math.min(...own.map(b => b[0])) - w / 2, x1 = Math.max(...own.map(b => b[2])) + w / 2, y0 = Math.min(...own.map(b => b[1])) - h - 12, y1 = Math.max(...own.map(b => b[3])) + h + 12;
  let best: [number, number] | null = null, least = Infinity;
  for (let y = Math.max(h / 2 + 2, y0); y <= Math.min(layout.height - h / 2 - 2, y1); y += 3) for (let x = Math.max(w / 2 + 2, x0); x <= Math.min(layout.width - w / 2 - 2, x1); x += 5) {
    const mine = Math.min(...own.map(b => gap(x, y, b)));
    if (mine < 4 || mine > 40) continue;
    const theirs = others.length ? Math.min(...others.map(b => gap(x, y, b))) : 99;
    if (theirs < 4 || taken.some(b => gap(x, y, b) < 4)) continue;
    // A little room is better than none, close is better than far, and above the section reads best.
    const cost = Math.abs(mine - 7) + Math.max(0, 7 - theirs) * 2 + Math.max(0, mine - theirs) * 3 + (y - y0) / (y1 - y0) * 10 + Math.abs(x - (x0 + x1) / 2) / 40;
    if (cost < least) { least = cost; best = [x, y]; }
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
  send: () => Promise<boolean>;
};

export function FloorSections({menuSlot, restaurantId, day, service, people, roles = {}, onOpenSchedule, onOpenSetup, onMessage, onMapping, sidework, view: shownView, onView}: {menuSlot: HTMLElement | null; restaurantId: string; day: string; service: string; people: OnShift[]; roles?: SideRoles; onOpenSchedule?: () => void; onOpenSetup?: () => void; onMessage?: (userId: string) => void; onMapping?: (on: boolean) => void; sidework?: TonightSidework; view?: "sidework" | "sections"; onView?: (v: "sidework" | "sections") => void}) {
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
  // Each change to the sections is saved on its own; said quietly under the map.
  const [kept, setKept] = useState("");
  // The servers HEAT just put in the empty sections, so Undo can take them out again.
  const [filled, setFilled] = useState<string[]>([]);
  // True while the manager is moving and adding tables (Edit map).
  const [editing, setEditing] = useState(false);
  useEffect(() => { onMapping?.(editing); return () => onMapping?.(false); }, [editing, onMapping]);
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
  // The names to pick from, opened by Change in a card ("new" is the section being drawn).
  const [picking, setPicking] = useState<{key: string; what: "server" | "sa"} | null>(null);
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
    setLoading(true); setError(""); setSaved(""); setKept(""); setFilled([]); setDrawing(new Set()); setSelected(null); setMenu(null);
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
  useLiveTable("floor_plans", restaurantId, () => void refreshPlan());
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
    setError(""); setKept("");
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
      if (res.error) setError(explain(res.error)); else setKept(postedAt ? "Saved. The team sees the change." : "Saved.");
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
    setSending(true); setError(""); setSaved(""); setFilled([]);
    const ok = await sendSections();
    setSending(false);
    if (ok) setSaved("Posted. Everyone sees their section on their phone and gets a notification.");
  }
  // On Side work: the manager approved it. The sections go with it when they're drawn and not sent yet.
  async function approve() {
    if (sending || !sidework) return;
    setSending(true); setError(""); setSaved(""); setFilled([]);
    const both = sectionsWaiting;
    const ok = await sidework.send() && (both ? await sendSections() : true);
    setSending(false);
    if (ok) setSaved(both ? "Posted. Everyone sees their section and side work on their phone and gets a notification." : "Posted. Everyone sees their side work on their phone and gets a notification.");
  }

  // The soft area around each section's tables (lib/section-shapes.ts, the same shapes the printed sheet uses).
  const areas = useMemo(() => !layout ? [] : sectionShapes(sections.filter(s => !isPost(s)).flatMap(s => s.tables.map(id => layout.tables.find(t => t.id === id)).filter((t): t is Table => !!t && !isFixture(t))
    .map(t => { const [hw, hh] = dimsOf(t); return {n: s.n, x: t.x, y: t.y, round: isRound(t), hw, hh}; })))
    .map(a => ({n: a.n, corners: a.corners, d: a.loops.map(l => `M${l.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`).join("")})), [layout, sections]);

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
    setSelected(null); setDrawing(new Set()); setFilled([]);
    await save(renumber(copied));
  }

  const nextNumber = nextSection(onMap.map(s => s.n));
  const keyOf = (s: Section) => isPost(s) ? `post-${s.name}` : String(s.n);
  const current = sections.find(s => keyOf(s) === selected) ?? null;
  const sectionOf = (id: string) => onMap.find(s => s.tables.includes(id));
  const sectionOfServer = (id: string) => onMap.find(s => s.server?.id === id);
  const covers = (id: string) => sections.filter(s => s.sas.some(h => h.id === id));
  const freeServers = servers.filter(p => !sectionOfServer(p.user_id));
  const pickedServer = selected?.startsWith("srv-") ? servers.find(p => `srv-${p.user_id}` === selected) ?? null : null;
  const pickedSA = selected?.startsWith("sa-") ? [...sas, ...runners].find(p => `sa-${p.user_id}` === selected) ?? null : null;
  const nameOf = (p: {name: string}) => p.name || "Team member";
  const closeCard = () => { setPicking(null); setSelected(null); setDrawing(new Set()); setConfirming(null); };
  const choose = (key: string) => { setDrawing(new Set()); setSaved(""); setPicking(null); setConfirming(null); setPostOthers(false); setSelected(x => x === key ? null : key);
    window.setTimeout(() => document.querySelector(".tn-card")?.scrollIntoView({block: "nearest", behavior: "smooth"}), 60); };

  // A free table goes into the section being drawn, or into the section that's open. A table in another section
  // opens that section (take it off there first to use it here). The bar and the host
  // stand are only there to find your way.
  function tapTable(id: string) {
    setSaved("");
    const t = layout?.tables.find(x => x.id === id);
    if (!t || isFixture(t)) return;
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
    // The rest keep counting 1, 2, 3, unless the team already has their numbers.
    const rest = sections.filter(x => x !== s);
    await save(postedAt ? rest : renumber(rest));
  }
  async function setServer(s: Section, p: Person | null) {
    await save(swapServer(sections, s, p));
  }
  // HEAT puts the servers who are waiting into the sections with no server; Undo takes those same people out.
  async function fillIn() {
    const next = fillServers(sections, freeServers.map(p => ({id: p.user_id, name: nameOf(p)})));
    if (!next.placed.length) return;
    closeCard(); setView("sections"); setFilled(next.placed);
    await save(next.sections);
  }
  async function undoFill() {
    const ids = filled;
    setFilled([]);
    await save(sections.map(s => s.server && ids.includes(s.server.id) ? {...s, server: null} : s));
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
      {printable && <DownloadSheet variant="button" buttonLabel="Print the floor plan" busyLabel="Preparing the floor plan" label="Download tonight's floor plan to print" build={printSections} />}
      <button type="button" className="btn secondary" onClick={() => {setSaved(""); setEditing(true);}}>{layout ? "Edit map" : "Create the floor map"}</button>
    </div>
  </details>, menuSlot);
  const closeMore = () => { if (more.current) more.current.open = false; };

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

  const posts = sections.filter(x => isPost(x) && !isFloor(x));
  // The sheet to pin up on the floor: the map with each section, and the list of who works what.
  const printSections = async () => {
    if (!layout) throw new Error("This restaurant has no floor map yet.");
    const named = await supabase?.from("restaurants").select("name").eq("id", restaurantId).maybeSingle();
    const restaurant = (named?.data as {name: string} | null)?.name ?? "";
    const title = `${new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"})} · ${service}`;
    const helpers = new Map<string, {name: string; covers: string[]}>();
    for (const s of sections.filter(x => !isPost(x) || isFloor(x))) for (const h of s.sas) {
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
      runners: posts.flatMap(x => x.sas.map(h => ({name: h.name || "Team member", covers: x.name}))),
    }, {restaurant});
  };

  if (loading) return <>{menuButton(false)}<p className="muted py-6" role="status">Loading the floor map…</p></>;
  if (editing) return <><Notice text={error} error /><MapEditor restaurantId={restaurantId} start={layout ?? EMPTY_MAP} onCancel={() => setEditing(false)} onSave={saveMap} /></>;

  const training1 = (id: string) => <TrainingTag t={training.get(id)} day={day} />;
  const closerTag = (id: string) => <>{closing.has(id) ? <span className="tn-closer">Closes</span> : null}{training1(id)}</>;
  const free = layout ? layout.tables.filter(t => !isFixture(t) && !sectionOf(t.id)).length : 0;

  // Sections: the map, and beside it (under it on a phone) the card that's open, then who has no section yet,
  // tonight's sections and the runners. Free tables make a new section; a section's table opens it, and while it's
  // open a tap takes a table off or adds a free one.
  const floorPost = sections.find(isFloor);

  // Where someone already is, in words, so a tap is never a surprise: "Section 1", "Sections 1/2", "Hot runner".
  const placeText = (list: Section[]) => { const ns = list.filter(x => !isPost(x)).map(x => x.n).sort((a, b) => a - b);
    return [...(ns.length ? [`${ns.length > 1 ? "Sections" : "Section"} ${ns.join("/")}`] : []), ...list.filter(isPost).map(x => x.name)]; };
  // One name per line, with what a tap does. A check marks who is in now.
  const option = (key: string, name: ReactNode, note: string, on: boolean, act: () => void, tag?: ReactNode) => <button key={key} type="button" className="fe-opt" aria-pressed={on} onClick={act}>
    <b>{name}</b>{tag}<span className="tn-space" />{note && <small>{note}</small>}<span className="fe-check" aria-hidden="true">{on && <Check size={14} />}</span></button>;
  const human = (p: {name: string}) => <span data-no-translate>{nameOf(p)}</span>;
  const back = (label: string, act: () => void) => <button type="button" className="btn secondary fe-back" onClick={act}><ChevronLeft size={14} aria-hidden="true" /><span>{label}</span></button>;
  const done = <button type="button" className="btn secondary" onClick={closeCard}>Done</button>;

  // Who's the server of a section (each pick is saved), or of the section being drawn (null: kept until it's created).
  const serverOptions = (s: Section | null) => {
    const now = s ? s.server?.id : pickedServer?.user_id;
    const at = (id: string) => onMap.find(x => x.server?.id === id && x !== s);
    const list = [...(s ? servers : freeServers)].sort((a, b) => Number(b.user_id === now) - Number(a.user_id === now) || (at(a.user_id)?.n ?? 0) - (at(b.user_id)?.n ?? 0));
    return <div className="fe-opts">
      {list.map(p => { const other = at(p.user_id);
        const note = p.user_id === now ? "here now" : other ? s?.server ? `trades with section ${other.n}` : `leaves section ${other.n}` : "no section yet";
        return option(p.user_id, human(p), note, p.user_id === now, () => { if (p.user_id !== now) { if (s) void setServer(s, {id: p.user_id, name: nameOf(p)}); else setSelected(`srv-${p.user_id}`); } setPicking(null); }, closerTag(p.user_id)); })}
      {option("pickup", "Pick-up", "no server", !now, () => { if (now) { if (s) void setServer(s, null); else setSelected(null); } setPicking(null); })}
      {!servers.length && <p className="muted text-xs">No servers on the published schedule for this service. Which positions count as servers is set in Schedule, Settings.</p>}
    </div>;
  };
  // The S.A.s of a section, of the whole floor, or of the section being drawn (null). More than one can be in.
  const saOptions = (s: Section | null) => <div className="fe-opts">
    {[...sas].sort((a, b) => covers(a.user_id).filter(x => x !== s).length - covers(b.user_id).filter(x => x !== s).length).map(p => { const who = {id: p.user_id, name: nameOf(p)};
      const on = (s ? s.sas : drawingSAs).some(h => h.id === p.user_id), theirs = covers(p.user_id).filter(x => x !== s);
      const ns = theirs.filter(x => !isPost(x)).map(x => x.n).sort((a, b) => a - b), whole = theirs.some(isFloor);
      const where = `${ns.length > 1 ? "sections" : "section"} ${ns.join("/")}`;
      const note = ns.length ? s && isFloor(s) && !on ? `leaves ${where}` : `${on ? "also in" : "in"} ${where}` : whole && !on ? "leaves the whole floor" : theirs.find(x => isPost(x) && !isFloor(x))?.name ?? (on ? "here now" : "no section yet");
      return option(p.user_id, human(p), note, on, () => s ? void toggleSA(s, who) : toggleDrawingSA(who), closerTag(p.user_id)); })}
    {!sas.length && <p className="muted text-xs">No S.A.s on the published schedule for this service.</p>}
  </div>;
  // A runner post (Hot or Cold runner): the people scheduled as Runner tonight, then, behind "+ Not a runner? Add
  // someone else", everyone else on tonight who isn't kitchen (S.A.s first). Open at once when no runner is on.
  const postOptions = (s: Section) => {
    const line = (p: OnShift, runner: boolean) => { const theirs = covers(p.user_id).filter(x => x !== s), on = s.sas.some(h => h.id === p.user_id);
      const note = theirs.length ? placeText(theirs)[0] : on ? "here now" : runner ? "" : roleHere(p.shift_position) === "sa" ? "S.A." : p.shift_position;
      return option(p.user_id, human(p), note, on, () => void toggleSA(s, {id: p.user_id, name: nameOf(p)})); };
    const rest = [...sas, ...notUsual];
    const open = postOthers || !runners.length || rest.some(p => s.sas.some(h => h.id === p.user_id));
    return <><div className="fe-opts">{runners.map(p => line(p, true))}</div>
      {!runners.length && <p className="muted text-xs">Nobody is scheduled as Runner for this service.</p>}
      {rest.length > 0 && (open ? <div><span className="fs-plabel">Add someone else</span><div className="fe-opts">{rest.map(p => line(p, false))}</div>
        <p className="muted text-xs">Just for tonight. Their schedule doesn&apos;t change.</p></div>
        : <div><button type="button" className="swj-more" onClick={() => setPostOthers(true)}><Plus size={14} aria-hidden="true" /><span>Not a runner? Add someone else</span></button></div>)}
    </>;
  };

  // One thing in a card: what it is, who has it, and the button to change it.
  const field = (label: string, value: ReactNode, act?: ReactNode) => <div className="fe-field"><span className="fe-label">{label}</span><span className="fe-value">{value}</span>{act}</div>;
  const change = (what: "server" | "sa", label: string, name: string) => <button type="button" className="btn secondary" aria-label={name} onClick={() => setPicking({key: cardKey, what})}>{label}</button>;
  const cardKey = drawing.size ? "new" : selected ?? "";
  const picks = picking?.key === cardKey ? picking.what : null;
  const names = (list: Person[]) => list.length ? list.map(h => <span key={h.id} className="fe-person"><b data-no-translate>{h.name || "Team member"}</b>{closerTag(h.id)}</span>) : <span className="muted">Nobody yet</span>;

  const unplacedSAs = sas.filter(p => !covers(p.user_id).length);
  // The card takes the list's place: one section (or the one being drawn), the whole floor, the runners, or someone
  // who isn't on the map yet. Names to pick from only show after Change.
  const card = (() => {
    if (!layout) return null;
    const open = !drawing.size && current && !isPost(current) ? current : null;
    if (drawing.size || open) {
      const n = open ? open.n : nextNumber, title = open ? `Section ${n}` : `New section ${n}`;
      if (picks) return <div className="tn-card" role="dialog" aria-label={title}>
        <div className="fe-top">{back(title, () => setPicking(null))}<span className="tn-space" />{picks === "sa" && <button type="button" className="btn secondary" onClick={() => setPicking(null)}>Done</button>}</div>
        <div><h3 className="fe-title">{picks === "server" ? "Who is the server?" : "Who are the S.A.s?"}</h3>
          <p className="muted text-xs">{picks === "sa" ? "Pick one or more. An S.A. can cover two sections." : open?.server ? "If they already have a section, the two servers trade." : "Pick one."}</p></div>
        {picks === "server" ? serverOptions(open) : saOptions(open)}
      </div>;
      const server = open ? open.server : pickedServer && {id: pickedServer.user_id, name: nameOf(pickedServer)};
      const helpers = open ? open.sas : drawingSAs;
      return <div className="tn-card" role="dialog" aria-label={title}>
        <div className="fe-top">{back("All sections", closeCard)}<span className="tn-space" />{open ? done : <button type="button" className="btn" onClick={() => void createSection()}>{`Create section ${n}`}</button>}</div>
        <h3 className="fe-title"><span className={`tn-n tone-${sectionTone(n)}`} data-no-translate>{n}</span><span>{title}</span></h3>
        <div className="fe-fields">
          {field("Server", server ? names([server]) : <b className="fe-none">No server</b>, change("server", "Change", "Change the server"))}
          {field("S.A.", helpers.length || !floorPost?.sas.length ? names(helpers) : <span className="muted">Whole floor</span>, change("sa", helpers.length ? "Change" : "Add", "Change the S.A.s"))}
          {field("Tables", <b data-no-translate>{whereOf(layout, open ? open.tables : [...drawing])}</b>)}
        </div>
        {open && (confirming === n ? <div className="tn-confirm" role="alertdialog" aria-label={`Delete section ${n}?`}>
            <p>{`Delete section ${n}? Its tables go back to free and nobody works it.`}</p>
            <div className="fs-actions"><button type="button" className="btn secondary" onClick={() => setConfirming(null)}>Keep the section</button>
              <button type="button" className="btn secondary tn-danger" onClick={() => void deleteSection(open)}><Trash2 size={14} aria-hidden="true" />Delete</button></div>
          </div>
          : <div className="fe-foot"><button type="button" className="fe-link fe-delete" onClick={() => setConfirming(n)}>{`Delete section ${n}`}</button>
              {onMessage && open.server && <button type="button" className="fe-link" onClick={() => onMessage(open.server!.id)}><MessageCircle size={14} aria-hidden="true" />
                <span>{`Send ${firstName(open.server.name) || "Team member"} a message`}</span></button>}</div>)}
      </div>;
    }
    if (current && isFloor(current)) return <div className="tn-card" role="dialog" aria-label={WHOLE_FLOOR}>
      <div className="fe-top">{back("All sections", closeCard)}<span className="tn-space" />{done}</div>
      <div><h3 className="fe-title">{WHOLE_FLOOR}</h3><p className="muted text-xs">For a quiet shift: these S.A.s help every section.</p></div>
      {saOptions(current)}
    </div>;
    if (current) return <div className="tn-card" role="dialog" aria-label={current.name}>
      <div className="fe-top">{back("Runners", () => choose("runners"))}<span className="tn-space" />{done}</div>
      <h3 className="fe-title">{current.name}</h3>{postOptions(current)}
    </div>;
    if (selected === "runners") return <div className="tn-card" role="dialog" aria-label="Runners">
      <div className="fe-top">{back("All sections", closeCard)}<span className="tn-space" />{done}</div>
      <h3 className="fe-title">Runners</h3>
      <div className="fe-fields">{posts.map(x => <div key={x.name}>{field(x.name, names(x.sas), <button type="button" className="btn secondary" aria-label={`Change: ${x.name}`} onClick={() => choose(keyOf(x))}>{x.sas.length ? "Change" : "Add"}</button>)}</div>)}</div>
    </div>;
    if (selected === "waiting") return <div className="tn-card" role="dialog" aria-label="Waiting for a section">
      <div className="fe-top">{back("All sections", closeCard)}</div>
      <div><h3 className="fe-title">Waiting for a section</h3><p className="muted text-xs">Tap someone to place them.</p></div>
      <div className="fe-opts">{freeServers.map(p => option(p.user_id, human(p), "Server", false, () => choose(`srv-${p.user_id}`), closerTag(p.user_id)))}
        {unplacedSAs.map(p => option(p.user_id, human(p), "S.A.", false, () => choose(`sa-${p.user_id}`), closerTag(p.user_id)))}</div>
    </div>;
    if (pickedServer) return <div className="tn-card" role="dialog" aria-label={nameOf(pickedServer)}>
      <div className="fe-top">{back("All sections", closeCard)}</div>
      <div><h3 className="fe-title">{human(pickedServer)}</h3><p className="muted text-xs">Tap their tables on the map to make their section.</p></div>
    </div>;
    if (pickedSA) return <div className="tn-card" role="dialog" aria-label={nameOf(pickedSA)}>
      <div className="fe-top">{back("All sections", closeCard)}<span className="tn-space" />{done}</div>
      <div><h3 className="fe-title">{human(pickedSA)}</h3><p className="muted text-xs">{onMap.length ? "Where do they help?" : "No sections yet. Draw them on the map first."}</p></div>
      <div className="fe-opts">{sections.map(s => option(keyOf(s), isPost(s) ? s.name : `Section ${s.n}`, "", s.sas.some(h => h.id === pickedSA.user_id), () => void toggleSA(s, {id: pickedSA.user_id, name: nameOf(pickedSA)}),
        !isPost(s) && s.server ? <small data-no-translate>{s.server.name}</small> : null))}</div>
    </div>;
    return null;
  })();

  // The tags on the map (the printed sheet places its tags the same way).
  const tags = (() => {
    if (!layout) return [];
    const placed: [number, number, number, number][] = [];
    const f = 15, h = 25;
    return onMap.map(s => ({s, ts: s.tables.map(id => layout.tables.find(t => t.id === id)).filter((t): t is Table => !!t)})).filter(x => x.ts.length).map(({s, ts}) => {
      const text = tagText(s.n, s.server ? s.server.name || "Team member" : null, s.sas.map(x => x.name));
      const w = Math.round(text.length * f * 0.54 + f * 1.3);
      const others = layout.tables.filter(t => !s.tables.includes(t.id) && !isFixture(t));
      const [x, y] = clearSpot(layout, ts, w, h, placed) ?? placeTag(layout, ts, w, placed, others);
      placed.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
      return {n: s.n, text, x, y, w, h, f, none: !s.server};
    });
  })();

  // Beside the map (under it on a phone) while no card is open: one short line for each section, who's waiting for one,
  // the whole floor and the runners. Tables show on the map and jobs in Side work, so they aren't here.
  const noServer = onMap.filter(s => !s.server).sort((a, b) => a.n - b.n);
  const waitingFor = [...freeServers, ...unplacedSAs];
  const row = (key: string, mark: ReactNode, title: ReactNode, under: ReactNode, end = "") => <button key={key} type="button" className="fe-row" onClick={() => choose(key)}>
    {mark}<span className="fe-who"><b>{title}</b><small>{under}</small></span>{end && <small className="fe-end">{end}</small>}<ChevronRight size={16} aria-hidden="true" /></button>;
  const icon = (of: ReactNode) => <span className="tn-n fe-icon" aria-hidden="true">{of}</span>;
  const summary = <aside className="tn-sum" aria-label="Sections tonight">
    {!people.length && <section className="swb-card"><p className="muted text-sm">Nobody on the published schedule for this service yet.</p>
      {onOpenSchedule && <div><button type="button" className="btn secondary" onClick={onOpenSchedule}>Open the schedule</button></div>}</section>}
    {(onMap.length > 0 || posts.length > 0) && <div className="fe-list">
      {onMap.slice().sort((a, b) => a.n - b.n).map(s => { const tables = layout ? layout.tables.filter(t => s.tables.includes(t.id) && !isFixture(t)).length : 0;
        return row(keyOf(s), <span className={`tn-n tone-${sectionTone(s.n)}`} data-no-translate>{s.n}</span>, s.server ? human(s.server) : <span className="fe-none">No server</span>,
          s.sas.length ? <><span>S.A.</span>{" "}<span data-no-translate>{s.sas.map(h => h.name || "Team member").join(", ")}</span></> : <span>{floorPost?.sas.length ? "S.A.: whole floor" : "No S.A."}</span>,
          tables === 1 ? "1 table" : `${tables} tables`); })}
      <div className="fe-more">
        {waitingFor.length > 0 && row("waiting", icon(<UserPlus size={14} />), "Waiting for a section", <span data-no-translate>{waitingFor.map(p => firstName(nameOf(p))).join(", ")}</span>, waitingFor.length === 1 ? "1 person" : `${waitingFor.length} people`)}
        {floorPost && (sas.length > 0 || floorPost.sas.length > 0) && row(keyOf(floorPost), icon(<Users size={14} />), WHOLE_FLOOR,
          floorPost.sas.length ? <span data-no-translate>{floorPost.sas.map(h => h.name || "Team member").join(", ")}</span> : <span>An S.A. for every section</span>)}
        {posts.length > 0 && row("runners", icon(<Footprints size={14} />), "Runners",
          posts.map((x, i) => <span key={x.name}>{i ? " · " : ""}<span>{x.name}</span>{": "}{x.sas.length ? <span data-no-translate>{x.sas.map(h => h.name).join(", ")}</span> : <span>Nobody yet</span>}</span>))}
      </div>
    </div>}
  </aside>;

  // The section that's open: its tables stand out and the other sections fade.
  const lit = !drawing.size && current && !isPost(current) ? current.n : null;
  const map = <section className={`swb-card fs-map tn-map${zoom > FIT ? " tn-zoomed" : ""}`} aria-label="Floor map">
    {layout ? <>
      <div className="tn-stage">
        <div className="tn-mapwrap">
        <div ref={scroller} className="fs-scroll" onPointerDown={startDrag} onScroll={track} style={zoom > FIT && fitHeight ? {height: `min(${Math.round(fitHeight * ZOOMS[zoom])}px, max(${fitHeight}px, 60vh))`} : undefined}>
          <svg viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Floor map with tonight's sections" style={zoom !== FIT ? {width: `${ZOOMS[zoom] * 100}%`} : undefined}>
            {/* Each section painted like a marker on paper: one soft area around its tables. Tapping it opens the section. */}
            {areas.map(a => <path key={`area-${a.n}`} className={`fm-area tone-${sectionTone(a.n)}${lit !== null && lit !== a.n ? " fs-dim" : ""}`} d={a.d} fillRule="evenodd" aria-hidden="true"
              onClick={() => { if (!drawing.size && lit !== a.n) { setConfirming(null); setPicking(null); setSelected(String(a.n)); } }} />)}
            {layout.walls.map((d, i) => <path key={i} className="fs-wall" d={d} />)}
            {layout.labels.map((l, i) => <text key={i} className="fs-area" x={l.x} y={l.y}>{l.text}</text>)}
            {layout.tables.map(t => {
              const own = sectionOf(t.id);
              // A table in a section wears its section's colour; the open section is drawn darker.
              const cls = (drawing.has(t.id) ? " drawing" : own ? ` in tone-${sectionTone(own.n)}${lit === own.n ? " sel" : ""}` : isFixture(t) ? "" : " free")
                + (lit !== null && own && own.n !== lit ? " fs-dim" : "");
              return <g key={t.id} className={`fs-table${cls}`} role="button" tabIndex={0} aria-label={`Table ${t.label || t.group || t.id}`} aria-pressed={drawing.has(t.id)}
                onClick={() => tapTable(t.id)} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tapTable(t.id); } }}>
                {/* A bigger, invisible tap area, used on a phone where the whole floor is small. */}
                {!isFixture(t) && <circle className="fs-hit" cx={t.x} cy={t.y} r={Math.max(...dimsOf(t)) + 12} />}
                <TableMark t={t} />
                {/* With more sections than colours, a small number on the corner says which section the table is in. */}
                {own && onMap.length > SECTION_TONES && !drawing.has(t.id) && (() => { const [w, h] = dimsOf(t); const c = isRound(t) ? 0.7 : 1;
                  return <g className="fs-badge" data-no-translate><circle cx={t.x + w * c} cy={t.y - h * c} r={10} /><text x={t.x + w * c} y={t.y - h * c}>{own.n}</text></g>; })()}
              </g>;
            })}
            {/* Each section's tag: its number, the server and the S.A.s, in the free spot nearest its tables. */}
            {!drawing.size && !narrow && tags.map(g => <g key={g.n} className={`tn-tag tone-${sectionTone(g.n)}${g.none ? " none" : ""}${lit !== null && lit !== g.n ? " fs-dim" : ""}`} aria-hidden="true" data-no-translate={g.none ? undefined : true}>
              <rect x={g.x - g.w / 2} y={g.y - g.h / 2} width={g.w} height={g.h} rx={g.h / 2} />
              <text x={g.x} y={g.y} style={{fontSize: `${g.f}px`}}>{g.text}</text></g>)}
            {/* On a phone the names are in the list under the map: only the number, on the corner of each area. */}
            {!drawing.size && narrow && areas.flatMap(a => a.corners.map(([x, y], i) => <g key={`${a.n}-${i}`} className={`fm-num tone-${sectionTone(a.n)}${lit !== null && lit !== a.n ? " fs-dim" : ""}`} aria-hidden="true" data-no-translate>
              <circle cx={Math.max(24, x - 5)} cy={Math.max(24, y - 5)} r={22} /><text x={Math.max(24, x - 5)} y={Math.max(24, y - 5)}>{a.n}</text></g>))}
          </svg>
        </div>
        {/* Zoomed in: the whole floor in small, with the part in view outlined. */}
        {zoom > FIT && <span className="tn-mini" aria-hidden="true" style={{aspectRatio: `${layout.width} / ${layout.height}`}}>
          <i style={{left: `${seen.l * 100}%`, top: `${seen.t * 100}%`, width: `${Math.min(1, seen.w) * 100}%`, height: `${Math.min(1, seen.h) * 100}%`}} /></span>}
        </div>
      </div>
    </> : <><p className="muted text-sm">This restaurant has no floor map yet. Place your tables once, then you draw tonight&apos;s sections on it here.</p>
      <div><button type="button" className="btn secondary" onClick={() => setEditing(true)}>Create the floor map</button></div></>}
    {layout && <div className="fm-foot"><p className="muted text-xs">
        <span>{drawing.size ? "Tap the tables for this section." : lit !== null ? `Tap a free table to add it to section ${lit}, or one of its own to take it off.`
          : zoom > FIT ? "Drag to move the map." : pickedServer ? "Tap their tables on the map." : !onMap.length ? "Tap tables to make a section." : "Tap a section to change it, or free tables to make a new one."}</span>
        {!drawing.size && lit === null && free > 0 && onMap.length > 0 && <>{" "}<span>{free === 1 ? "1 table is free." : `${free} tables are free.`}</span></>}
        {kept && <>{" "}<span className="fm-kept" role="status">{kept}</span></>}</p>
      <span className="tn-zoomer" role="group" aria-label="Zoom">
        <button type="button" className="tn-zoom-btn" aria-label="Zoom out" disabled={zoom === 0} onClick={() => zoomTo(z => z - 1)}><Minus size={16} aria-hidden="true" /></button>
        <button type="button" className="tn-zoom-pct" aria-pressed={zoom === FIT} aria-label="Fit the whole floor" onClick={() => zoomTo(() => FIT)} data-no-translate>{`${Math.round(ZOOMS[zoom] * 100)}%`}</button>
        <button type="button" className="tn-zoom-btn" aria-label="Zoom in" disabled={zoom === ZOOMS.length - 1} onClick={() => zoomTo(z => z + 1)}><Plus size={16} aria-hidden="true" /></button>
      </span></div>}
  </section>;

  // Side work: job by job, in the order of the shift (app/sidework-board.tsx).
  async function copySidework() {
    if (!sidework) return;
    setSaved(""); setMenu(null);
    const n = await sidework.copyLastWeek();
    setSaved(n ? `${n} ${n === 1 ? "job" : "jobs"} copied from last ${weekdayName}. Look them over, then approve.` : `No side work from last ${weekdayName} to copy.`);
  }
  const roleLine = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") { const s = sectionOfServer(p.user_id); return s ? `Section ${s.n}` : onMap.length ? "No section" : ""; }
    if (!roleHere(p.shift_position)) {
      if (/runner/i.test(p.shift_position)) { const posts = covers(p.user_id).filter(isPost).map(s => s.name); return posts.length ? posts.join(" · ") : "Runner"; }
      const until = untilText(sidework?.extras[p.user_id]);
      return until ? `${p.shift_position} · ${until}` : p.shift_position;
    }
    // "Sections 1 and 2 · Hot runner": where they help, then any runner post (side work list, Dec 2026).
    const c = covers(p.user_id).filter(s => !isPost(s)).map(s => s.n).sort((a, b) => a - b);
    const posts = covers(p.user_id).filter(isPost).map(s => s.name);
    const where = c.length > 1 ? `Sections ${c.slice(0, -1).join(", ")} and ${c.at(-1)}` : c.length ? `Section ${c[0]}` : posts.length || !onMap.length ? "" : "No section";
    return [where, ...posts].filter(Boolean).join(" · ");
  };
  const badgeOf = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") { const s = sectionOfServer(p.user_id); return s ? <span className={`tn-dot tone-${sectionTone(s.n)}`} data-no-translate>{s.n}</span> : null; }
    // An S.A. gets one badge: their section's dot, or "1/2" when they help in two. Runner posts are in the line under the name.
    const c = covers(p.user_id).filter(s => !isPost(s)).map(s => s.n).sort((a, b) => a - b);
    return c.length > 1 ? <span className="tn-pill" data-no-translate>{c.join("/")}</span>
      : c.length ? <span className={`tn-dot tone-${sectionTone(c[0])}`} data-no-translate>{c[0]}</span> : null;
  };
  // The colour down the side of someone's line: their section's, or each of theirs for an S.A. who covers more than one.
  const barOf = (p: OnShift) => {
    const ns = roleHere(p.shift_position) === "server" ? [sectionOfServer(p.user_id)?.n ?? 0].filter(Boolean) : covers(p.user_id).filter(s => !isPost(s)).map(s => s.n).sort((a, b) => a - b);
    const line = (n: number) => `var(--sec-${sectionTone(n)}-line)`;
    return ns.length > 1 ? `linear-gradient(${ns.map((n, i) => `${line(n)} ${Math.round(i / ns.length * 100)}% ${Math.round((i + 1) / ns.length * 100)}%`).join(", ")})` : ns.length ? line(ns[0]) : "";
  };
  // Where someone sits in the side work lists: by section, servers and S.A.s alike (no section: last).
  const rankOf = (p: OnShift) => {
    if (roleHere(p.shift_position) === "server") return sectionOfServer(p.user_id)?.n ?? 99;
    return Math.min(99, ...covers(p.user_id).filter(s => !isPost(s)).map(s => s.n));
  };
  const swGrid = sidework ? !people.length ? <section className="swb-card tn-sw" aria-label="Side work">
    <p className="muted text-sm">Nobody on the published schedule for this service yet.</p>
    {onOpenSchedule && <div><button type="button" className="btn secondary" onClick={onOpenSchedule}>Open the schedule</button></div>}
  </section> : <SideworkBoard sidework={sidework} servers={servers} sas={sas} runners={runners} extras={extras} others={others} badge={badgeOf} bar={barOf} where={roleLine} rank={rankOf} closes={id => closing.has(id)} tag={training1} nameOf={nameOf} today={day === localDate()} onOpenSetup={onOpenSetup} /> : null;

  // What's missing before posting, each with the button that fixes it: the floor plan first, then side work.
  const handOut = async () => { if (!sidework) return; const n = new Set((await sidework.handOut()).map(g => g.key)).size; if (n) setSaved(`${n} ${n === 1 ? "job" : "jobs"} handed out.`); };
  const upcoming = sidework?.upcoming ?? true;
  const numbers = listNumbers(noServer.map(s => s.n));
  const floorNeeds: Need[] = !layout || !upcoming || !servers.length ? [] : !onMap.length
    ? [{key: "draw", text: "The floor plan has no sections yet", act: {label: `Copy last ${weekdayName}`, run: () => { setView("sections"); void copyLastWeek(); }}}]
    : [...(noServer.length ? [{key: "server", text: noServer.length === 1 ? `Section ${numbers} has no server` : `Sections ${numbers} have no server`,
        act: freeServers.length ? {label: "Fill in for me", run: () => void fillIn()} : {label: "Pick one", run: () => { setView("sections"); choose(keyOf(noServer[0])); setPicking({key: keyOf(noServer[0]), what: "server"}); }}}] : []),
      ...(freeServers.length > noServer.length ? [{key: "waiting", text: freeServers.length === 1 ? "1 server has no section" : `${freeServers.length} servers have no section`, act: {label: "Place them", run: () => { setView("sections"); setDrawing(new Set()); setSelected("waiting"); }}}] : [])];
  const needs = people.length ? [...floorNeeds, ...(sidework ? sideworkNeeds(sidework, servers, sas, onOpenSetup, () => void handOut()) : [])] : [];
  const justFilled = filled.length > 0 && view !== "sidework" ? {n: filled.length, left: noServer.length ? noServer.length === 1 ? `Section ${numbers} still has no server.` : `Sections ${numbers} still have no server.` : ""} : null;
  const showSidework = view === "sidework" && !!sidework;
  return <div className="tn">
    {menuButton(!!layout)}
    <Notice text={error} error /><Notice text={saved} />
    {(people.length > 0 || sectionsWaiting) && <NightBox sidework={sidework} needs={justFilled ? [] : needs} filled={justFilled} sectionsWaiting={sectionsWaiting} sectionsPosted={postedAt && onMap.length ? clock(postedAt) : ""}
      today={day === localDate()} busy={sending} quiet={drawing.size > 0} onApprove={() => void approve()} onSendFloor={() => void sendFloor()} onUndo={() => void undoFill()} />}
    {showSidework ? swGrid : <div className="tn-grid tn-solo tn-with-sum">{map}{card ? <div className="tn-panel">{card}</div> : summary}</div>}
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
