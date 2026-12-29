"use client";
// The schedule (migration 040), stage 1 of replacing Sling. Managers with Team access build the week
// person by person, see hours, overtime and conflicts as they go, and publish; the team sees their
// shifts and their coworkers', and keeps their own availability and time off.
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from "react";
import { TimePill } from "./day-pill";
import { AlertTriangle, ArrowLeftRight, ArrowRight, Download, Ellipsis, GraduationCap, Hand, UserRound, ChevronLeft, ChevronRight, Check, ChevronDown, ChevronUp, Copy, Minus, Plus, Settings, Users, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { blocksIn, DayRangeCalendar, daysBetween, type DayBlock } from "./day-range-calendar";
import {
  KIND_LABEL, KIND_LETTER, positionColor, positionRank, ON_CALL_READY, countedHours, onCallText, type OnCallStatus, PALETTE, POSITIONS, SHIFT_KINDS, SHIFT_TYPES_READY, SUGGESTED_COLORS, WARNING_TEXT, WEEKDAYS, addDays, allWarnings, atTime, clock, colorFor, copiedWeek, newCopies, notOnTimeOff, approvedOffOn, dayBlocks, dayKey,
  dayTotals, defaultShift, formatHours, hoursByPerson, isLive, movedShift, positionAfterDrop, kindOf, readSettings, shiftHours, shiftLabel, shiftTimes, shortTime, stepClock, weekDays, weekStart,
  changeWindowOpen, canSchedule, isKitchen, KITCHEN_POSITIONS, type ScheduleAccess, type ScheduleSettings, type Shift, type ShiftChange, type ShiftKind, type ShiftPreset, type TimeOff, type Unavailability, type Warning,
} from "@/lib/schedule";
import { scheduleSheet, scheduleWorkbook } from "@/lib/sheets";
import { roleOf } from "@/lib/sidework-plan";
import { isDaytime, servicesOn, SERVICE_NAMES, SHORT_DAYS, STARTING_SERVICES, clockOf, daysWords, minutesOf, splitTimes, toggleDay, weekLines, type ServiceName } from "@/lib/services";
import type { PushEvent } from "@/lib/push-messages";
import { countTimeOffWaiting, decidable, splitPending } from "@/lib/time-off-waiting";
import { changedFromOtherSide, firstName, mayDelete, myChangesForOtherSide, onSide, publishable, publishSide } from "@/lib/schedule-sides";
import { changingShifts, nextShift, withChanging } from "@/lib/schedule-changing";
import { ChangingNote } from "./changing-note";
import { notify } from "./notifications";
import { saveSheet } from "./sheet-download";
import { useLang } from "./language";
import { CopyDays, FixList, GiveTo, QuickAdd, Review, ShiftActions, under, type Spot, type WeekData } from "./schedule-sheets";
import { NeedsSheet, OpenForMe, OpenInfo, OpenRequests, PostOpen, StartWeek, needs100, useOpenShifts, weekHeading, type OpenShift } from "./schedule-extras";
import { choiceFor, coverageOf, daytimeName, freeThatDay, halvesOf, manyOf, shortWords, type Half, type Short } from "@/lib/schedule-easier";
import { Field, Notice, SectionInfo } from "./ui";
import { TrainingTag, useTraining } from "./training";
import { inTraining } from "@/lib/training";
import { AUDIENCES, audienceText, invitedPeople, trainingExtraHours, trainingHoursByPerson, type Audience, type TeamTraining } from "@/lib/team-training";

type Person = {user_id: string; name: string; role: string};
type Tab = "week" | "mine" | "availability" | "timeoff" | "requests" | "mytimeoff";

const dayHeading = (day: Date) => day.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
const dateLabel = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"}); };

// The restaurant's schedule settings (migration 044): the defaults until a manager saves some.
function useScheduleSettings(restaurantId: string) {
  const [settings, setSettings] = useState<ScheduleSettings | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    void supabase!.from("schedule_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle().then(({data, error}) => {
      if (!live) return;
      setMissing(!!error);
      setSettings(readSettings(error ? null : data));
    });
    return () => {live = false;};
  }, [restaurantId]);
  return {settings, setSettings, missing};
}
// Shift changes (migration 045) this person may see: managers all of them; everyone else their own,
// the ones asked of them, and released shifts in their position. Reloaded after anything happens.
function useShiftChanges(restaurantId: string) {
  const [changes, setChanges] = useState<ShiftChange[]>([]);
  const reload = useCallback(async () => {
    const {data, error} = await supabase!.rpc("shift_change_list", {rid: restaurantId});
    setChanges(error ? [] : (data ?? []) as ShiftChange[]);
  }, [restaurantId]);
  useEffect(() => { void reload(); }, [reload]);
  return {changes, reload};
}
// "Fri, Oct 23 · 5p–11p", for a shift that's part of a change.
const when = (starts: string, ends: string) => `${dayHeading(new Date(starts))} · ${shiftLabel({starts_at: starts, ends_at: ends})}`;
// The database's own words for a refusal, or a plain fallback.
const changeError = (message: string) => /shift_change|function .* does not exist|PGRST202/.test(message) ? "Shift changes need database update 045." : message;

// The class that paints a shift in its position's colour, or nothing when it has none.
const paint = (position: string, settings: ScheduleSettings) => { const color = positionColor(position, settings.position_colors); return color ? `pos pos-${color}` : ""; };
const presetLabel = (preset: ShiftPreset) => { const today = new Date(); return `${shortTime(atTime(today, preset.start))}–${shortTime(atTime(today, preset.end))}`; };

export type ScheduleTab = Tab;
const FULL_ACCESS: ScheduleAccess = {all: true, foh: true, kitchen: true};
export function Schedule({restaurantId, restaurantName, userId, canManage, setMessage, initialTab, access = FULL_ACCESS, onOpenChat}: {restaurantId: string; restaurantName: string; userId: string; canManage: boolean; setMessage: (text: string) => void; onOpenChat?: () => void; initialTab?: Tab | null; access?: ScheduleAccess}) {
  const [tab, setTab] = useState<Tab>(initialTab ?? (canManage ? "week" : "mine"));
  const {settings, setSettings, missing} = useScheduleSettings(restaurantId);
  const {changes, reload: reloadChanges} = useShiftChanges(restaurantId);
  const awaitingManager = changes.filter(c => c.status === "pending").length;
  const {open, reload: reloadOpen} = useOpenShifts(restaurantId, tab);
  const [deciding, setDeciding] = useState(false);
  // Yes puts the shift on the schedule, published; no only closes that person's request.
  const decideOpen = async (shift: OpenShift, person: OpenShift["asks"][number], yes: boolean) => {
    setDeciding(true);
    const {error} = await supabase!.rpc("decide_open_shift", {open_shift: shift.id, person: person.user_id, approve: yes});
    setDeciding(false);
    if (error) { setMessage(needs100(error.message)); await reloadOpen(); return false; }
    if (yes) notify("open_shift_decided", shift.id);
    setMessage(yes ? `${person.name} works it now.` : "Request denied.");
    await reloadOpen();
    return true;
  };
  const askedOfMe = changes.filter(c => c.status === "asked" && c.taker_id === userId).length;
  const [pending, setPending] = useState(0);
  // Anything decided or asked on these screens says so with a message: count again then.
  const [asked, setAsked] = useState(0);
  const say = useCallback((text: string) => { setMessage(text); setAsked(n => n + 1); }, [setMessage]);
  useEffect(() => {
    if (!canManage) return;
    // The same rule as the list below it: upcoming, not yours, on your side (lib/time-off-waiting.ts).
    // Plus availability waiting to be accepted (094); before that update the count is simply 0.
    const availability = Promise.resolve(supabase!.from("schedule_unavailability").select("id", {count: "exact", head: true}).eq("restaurant_id", restaurantId).eq("approved", false).neq("user_id", userId)).then(r => r.error ? 0 : r.count ?? 0, () => 0);
    void Promise.all([countTimeOffWaiting(supabase!, restaurantId), availability]).then(([off, avail]) => setPending(off + avail), () => setPending(0));
  }, [canManage, restaurantId, tab, userId, asked]);
  // The chosen tab slides fully into view, and the soft edge shows only on a side that has more (Gaby, Dec 27).
  const tabBar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = tabBar.current;
    if (!bar) return;
    const edges = () => {
      bar.toggleAttribute("data-more-left", bar.scrollLeft > 2);
      bar.toggleAttribute("data-more-right", bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 2);
    };
    edges();
    bar.addEventListener("scroll", edges, {passive: true});
    const watch = new ResizeObserver(edges);
    watch.observe(bar);
    return () => { bar.removeEventListener("scroll", edges); watch.disconnect(); };
  });
  useEffect(() => {
    const bar = tabBar.current, on = bar?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar && on) bar.scrollTo({left: on.offsetLeft - bar.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2, behavior: "smooth"});
  }, [tab]);
  // Three tabs for a manager (Gaby, Dec 27): the week, everything waiting for an answer, and their own schedule.
  // The old keys keep working, so links from Home, the dashboard and notifications land in the right place.
  const inRequests = canManage && (tab === "requests" || tab === "timeoff");
  const own = canManage && (tab === "mine" || tab === "availability" || tab === "mytimeoff");
  const tabs: [Tab, string, number, boolean][] = canManage
    ? [["week", "Week", 0, tab === "week"], ["requests", "Requests", awaitingManager + pending + open.reduce((n, o) => n + o.asks.length, 0), inRequests], ["mine", "My schedule", askedOfMe, own]]
    : ([["mine", "My shifts", askedOfMe], ...(settings?.team_sees_all === false ? [] : [["week", "Team", 0] as [Tab, string, number]]), ["availability", "Availability", 0], ["timeoff", "Time off", 0]] as [Tab, string, number][]).map(([key, label, count]) => [key, label, count, tab === key || (key === "timeoff" && tab === "mytimeoff")]);
  return <section className="mx-auto w-full">
    <div className="wkg-top">
      <h1 className="text-2xl font-semibold">Schedule</h1>
      <div ref={tabBar} className="category-tabs sched-tabs" role="group" aria-label="Schedule">
        {tabs.map(([key, label, count, on]) => <button key={key} type="button" aria-pressed={on} onClick={() => setTab(key)}>
          {label}{count > 0 && <span className="sched-count" aria-label={`${count} waiting`}>{count}</span>}
        </button>)}
      </div>
    </div>
    {!settings ? <p className="muted" role="status">Loading the schedule…</p> : <>
    {own && <div className="category-tabs wkg-own" role="group" aria-label="My schedule">{([["mine", "Shifts"], ["mytimeoff", "Time off"], ["availability", "Availability"]] as [Tab, string][]).map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>}
    {tab === "week" && (canManage || settings.team_sees_all) && <WeekView restaurantId={restaurantId} restaurantName={restaurantName} userId={userId} canManage={canManage} setMessage={setMessage} settings={settings} settingsMissing={missing} onSettings={setSettings} changes={changes} access={access} open={open} reloadOpen={reloadOpen} decideOpen={decideOpen} />}
    {inRequests && <div className="sched-reqs max-w-3xl">
      <ChangeRequests changes={changes} reload={reloadChanges} setMessage={setMessage} />
      <OpenRequests open={open} busy={deciding} onDecide={(shift, person, yes) => void decideOpen(shift, person, yes)} />
      <AvailabilityDecisions restaurantId={restaurantId} userId={userId} setMessage={say} />
      <TimeOffDecisions restaurantId={restaurantId} userId={userId} setMessage={say} access={access} settings={settings} onAsk={() => setTab("mytimeoff")} />
      <ChangeHistory changes={changes} />
    </div>}
    {tab === "mine" && <MyShifts restaurantId={restaurantId} userId={userId} settings={settings} changes={changes} reloadChanges={reloadChanges} setMessage={setMessage} onOpenChat={onOpenChat} open={open} reloadOpen={reloadOpen} canManage={canManage} />}
    {tab === "availability" && <Availability restaurantId={restaurantId} userId={userId} setMessage={setMessage} />}
    {(tab === "mytimeoff" || (tab === "timeoff" && !canManage)) && <TimeOffRequests restaurantId={restaurantId} userId={userId} setMessage={setMessage} manager={canManage} />}
    </>}
  </section>;
}

// ── The week ─────────────────────────────────────────────────────────────────────────────────
// `covering` is the extra step: the shift is for a position other than the one the person was hired for.
// onCall/answer and their "was" twins: only what changed is sent, so saving works before database update 055.
type Draft = {id?: string; user_id: string; position: string; day: string; start: string; end: string; kind: ShiftKind | null; was: ShiftKind | null; covering?: boolean; onCall: boolean; wasOnCall: boolean; answer: OnCallStatus | null; wasAnswer: OnCallStatus | null};
type ViewBy = "name" | "hours" | "position";
// BOH is the kitchen positions in the schedule settings; everyone else is FOH.
type Side = "all" | "boh" | "foh";
// A shift being dragged: where it was grabbed, where the pointer is now, and the cell under it.
type Drag = {shift: Shift; x: number; y: number; dx: number; dy: number; width: number; target: string | null; copy: boolean};
type Press = {shift: Shift; x: number; y: number; dx: number; dy: number; width: number; touch: boolean; timer?: number};

const BLOCK_TEXT = {unavailable: "Can't work", time_off: "Time off", time_off_pending: "Asked off"} as const;
const WARNING_SHORT: Record<Warning, string> = {overlap: "Overlap", unavailable: "Can't", time_off: "Off", time_off_pending: "Asked off", daily_overtime: "Overtime"};
type Sheet = {kind: "add"; person: Person; day: Date; half?: Half; at: Spot} | {kind: "shift" | "copy"; shift: Shift} | {kind: "give"; shift: Shift; at: Spot} | {kind: "fix" | "review" | "start" | "needs"; at: Spot} | {kind: "post"; day: Date; half: Half; short: Short[]; at: Spot} | {kind: "open"; id: string; at: Spot};
const cellKey = (userId: string, day: Date) => `${userId}|${dayKey(day)}`;

// A value shown as a small pill. The real field (a menu, a date or a time box) sits on top of it, invisible,
// so tapping the pill opens the phone's own picker. Safari draws a bare date or time box as a tall pill of its own.
function PillField({label, htmlFor, text, icon, children}: {label: string; htmlFor: string; text: string; icon: ReactNode; children: ReactElement}) {
  return <div className="sched-pillfield">
    <label htmlFor={htmlFor}>{label}</label>
    <span className="sched-pill"><span>{text}</span>{icon}{children}</span>
  </div>;
}
// Day and times are menus under the pill, not date and time boxes: Safari on a Mac draws those as typing fields,
// and an invisible one can't be changed. A menu opens the same way on a computer and a phone.
const dayText = (key: string) => { const [y, m, d] = key.split("-").map(Number); return y ? new Date(y, m - 1, d).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"}) : "Pick a day"; };
const timeText = (clockText: string) => { const [h, m] = clockText.split(":").map(Number); return Number.isNaN(h) ? "Pick a time" : `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
// A time you nudge instead of pick from a list of 96: a tap on − or + moves it 15 minutes, holding either one
// moves it an hour at a time. It wraps past midnight (11:45 PM + 15 is 12:00 AM), so an overnight shift is easy.
function TimeStepper({label, value, onChange}: {label: string; value: string; onChange: (time: string) => void}) {
  const held = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const repeat = useRef<number | undefined>(undefined);
  const stop = () => { window.clearTimeout(timer.current); window.clearInterval(repeat.current); };
  useEffect(() => stop, []);
  const latest = useRef(value);
  latest.current = value;
  const move = (minutes: number) => { latest.current = stepClock(latest.current || "17:00", minutes); onChange(latest.current); };
  const press = (direction: 1 | -1) => ({
    onPointerDown: () => { held.current = false; stop(); timer.current = window.setTimeout(() => { held.current = true; move(direction * 60); repeat.current = window.setInterval(() => move(direction * 60), 300); }, 450); },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onClick: () => { if (held.current) { held.current = false; return; } move(direction * 15); },
  });
  return <div className="sched-pillfield" role="group" aria-label={label}>
    <span className="sched-label">{label}</span>
    <span className="sched-pill sched-step">
      <button type="button" aria-label={`${label} 15 minutes earlier`} {...press(-1)}><Minus size={14} aria-hidden="true" /></button>
      <span aria-live="polite">{timeText(value)}</span>
      <button type="button" aria-label={`${label} 15 minutes later`} {...press(1)}><Plus size={14} aria-hidden="true" /></button>
    </span>
  </div>;
}

function WeekView({restaurantId, restaurantName, userId, canManage, setMessage, settings, settingsMissing, onSettings, changes, access, open, reloadOpen, decideOpen}: {open: OpenShift[]; reloadOpen: () => Promise<void>; decideOpen: (shift: OpenShift, person: OpenShift["asks"][number], yes: boolean) => Promise<boolean>; restaurantId: string; restaurantName: string; userId: string; canManage: boolean; setMessage: (text: string) => void; settings: ScheduleSettings; settingsMissing: boolean; onSettings: (settings: ScheduleSettings) => void; changes: ShiftChange[]; access: ScheduleAccess}) {
  // New hires in training (089): a tag by the name and on each shift of those days.
  const {training} = useTraining(restaurantId);
  // Anyone who schedules changes both sides; each side publishes only its own (077). A floor manager
  // publishes the floor, a head chef the kitchen, Team access everything (048).
  const mayEdit = (_position: string) => canManage && (access.all || access.foh || access.kitchen);
  const mayPublish = (position: string) => canManage && canSchedule(position, access, settings);
  const editablePositions = POSITIONS.filter(p => mayEdit(p));
  const [start, setStart] = useState(() => weekStart(new Date(), settings.week_start));
  const [editingSettings, setEditingSettings] = useState(false);
  // A new first day of the week moves the grid to the week holding the day it showed.
  useEffect(() => { setStart(current => weekStart(current, settings.week_start)); }, [settings.week_start]);
  const [people, setPeople] = useState<Person[]>([]);
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [unavailable, setUnavailable] = useState<Unavailability[]>([]);
  const [timeOff, setTimeOff] = useState<TimeOff[]>([]);
  // Trainings for the whole team (090). Empty until the database has them, so the schedule never breaks.
  const [trainings, setTrainings] = useState<TeamTraining[]>([]);
  const [trainingDraft, setTrainingDraft] = useState<TrainingDraft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choosingWho, setChoosingWho] = useState(false);
  // The position chips show the team's own positions; "Other" opens the whole list.
  const [otherPosition, setOtherPosition] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // People sit grouped by position (Server, Server assistant, Bartender…), each row in its colour.
  const [viewBy, setViewBy] = useState<ViewBy>("position");
  const [query, setQuery] = useState("");
  // A chef who builds only the kitchen opens on BOH, floor managers on FOH; anyone else on Everyone.
  const [side, setSide] = useState<Side>(canManage && access.kitchen !== access.foh ? (access.kitchen ? "boh" : "foh") : "all");
  const [moreOpen, setMoreOpen] = useState(false);
  // The small pop-up on screen, if any (schedule-sheets.tsx), and the phone's two ways to see the week.
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [byPerson, setByPerson] = useState(false);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const es = useLang() === "es";
  // Copy week: what the week before holds and what the week after already has, fetched when it opens.
  const [phoneDay, setPhoneDay] = useState(-1);
  const viewRef = useRef<HTMLSpanElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<Press | null>(null);
  const live = useRef<Drag | null>(null);
  const dragged = useRef(false);
  const days = useMemo(() => weekDays(start), [start]);
  const end = useMemo(() => addDays(start, 7), [start]);

  useEffect(() => {
    if (!moreOpen) return;
    const away = (e: Event) => { if (viewRef.current && !viewRef.current.contains(e.target as Node)) setMoreOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMoreOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [moreOpen]);

  const load = useCallback(async () => {
    setError("");
    const [team, week, blocks, off] = await Promise.all([
      supabase!.rpc("schedule_team", {rid: restaurantId}),
      supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).gte("starts_at", start.toISOString()).lt("starts_at", end.toISOString()).order("starts_at"),
      canManage ? supabase!.from("schedule_unavailability").select("*").eq("restaurant_id", restaurantId) : Promise.resolve({data: [], error: null}),
      canManage ? supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).neq("status", "denied").lte("starts_on", dayKey(addDays(start, 6))).gte("ends_on", dayKey(start)) : Promise.resolve({data: [], error: null}),
    ]);
    const problem = team.error ?? week.error ?? blocks.error ?? off.error;
    if (problem) { setError(problem.message.includes("schedule") ? "The schedule needs database update 040." : problem.message); setShifts([]); return; }
    setPeople((team.data as Person[]).map(p => ({...p, name: p.name || "Team member"})));
    // The team keeps seeing a published shift while a manager changes it (100).
    setShifts(canManage ? week.data as Shift[] : withChanging((week.data as Shift[]).filter(s => s.published), await changingShifts(supabase!, restaurantId, start, end)));
    // Only accepted availability counts while building the schedule (094); what waits shows in Availability.
    setUnavailable((blocks.data as Unavailability[]).filter(b => b.approved !== false));
    setTimeOff(off.data as TimeOff[]);
    setTrainings(await loadTrainings(restaurantId, start, end));
  }, [restaurantId, start, end, canManage]);
  useEffect(() => { setShifts(null); void load(); }, [load]);

  const hours = useMemo(() => {
    const all = hoursByPerson(shifts ?? []);
    for (const [uid, extra] of trainingHoursByPerson(trainings, shifts ?? [])) all.set(uid, (all.get(uid) ?? 0) + extra);
    return all;
  }, [shifts, trainings]);
  const trainingDrafts = canManage ? trainings.filter(t => !t.published).length : 0;
  const drafts = canManage ? publishable(shifts ?? [], access, side, settings).length + trainingDrafts : 0;
  // Team access on one side: the other side's drafts wait for its own tab (or Everyone).
  const otherDrafts = canManage && side !== "all" && publishSide(access, side) !== "all" ? publishable(shifts ?? [], access, side === "foh" ? "boh" : "foh", settings).length : 0;
  // My drafts on the side I don't publish ("Tell the kitchen"), and the other side's drafts on mine.
  const mine = canManage ? myChangesForOtherSide(shifts ?? [], userId, access, settings) : [];
  const incoming = canManage ? (shifts ?? []).filter(s => mayPublish(s.position) && onSide(s.position, publishSide(access, side), settings) && changedFromOtherSide(s, people, userId, settings)) : [];
  const toldKey = `heat-sched-told:${restaurantId}:${dayKey(start)}`;
  const mineIds = mine.map(s => s.id).sort().join(",");
  const [told, setTold] = useState("");
  useEffect(() => { try { setTold(localStorage.getItem(toldKey) ?? ""); } catch { setTold(""); } }, [toldKey]);
  const tell = () => {
    if (!mine.length) return;
    notify("schedule_side_changed", mine[0].id);
    try { localStorage.setItem(toldKey, mineIds); } catch {}
    setTold(mineIds);
    setMessage(otherSideIsKitchen ? "The kitchen was told." : "Front of house was told.");
  };
  const otherSideIsKitchen = access.foh && !access.kitchen;
  const warningsOf = useMemo(() => {
    const found = new Map<string, Warning[]>();
    if (canManage) for (const shift of shifts ?? []) { const w = allWarnings(shift, shifts ?? [], unavailable, timeOff, settings.overtime_daily); if (w.length) found.set(shift.id, w); }
    return found;
  }, [canManage, shifts, unavailable, timeOff, settings.overtime_daily]);
  // Every position the colour settings should offer: the usual ones, the team's own, and any on a shift.
  const positions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const name of [...POSITIONS, ...people.map(p => p.role), ...(shifts ?? []).map(s => s.position), ...Object.keys(settings.position_colors)]) {
      const clean = name.trim();
      if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
    }
    return [...seen.values()];
  }, [people, shifts, settings.position_colors]);
  // A manager who builds both sides (without Team access) opens on their own side, by their own position:
  // a chef on BOH, a floor manager on FOH. They can switch to Everyone or the other side at any time.
  const sidePicked = useRef(false);
  useEffect(() => {
    if (sidePicked.current || !canManage || access.all || !access.foh || !access.kitchen) return;
    const me = people.find(p => p.user_id === userId);
    if (!me) return;
    sidePicked.current = true;
    setSide(isKitchen(me.role, settings) ? "boh" : "foh");
  }, [canManage, access, people, userId, settings]);
  // BOH / FOH: the people on each side, by their own position (not the position of one shift they cover).
  const inSide = useCallback((p: Person) => side === "all" || isKitchen(p.role, settings) === (side === "boh"), [side, settings]);
  const sideCount = useMemo(() => {
    const base = canManage ? people : people.filter(p => hours.has(p.user_id));
    const boh = base.filter(p => isKitchen(p.role, settings)).length;
    return {boh, foh: base.length - boh};
  }, [canManage, people, hours, settings]);
  const splitSides = side === "all" && sideCount.boh > 0 && sideCount.foh > 0;
  const sideShifts = useMemo(() => {
    if (side === "all") return shifts ?? [];
    const ids = new Set(people.filter(inSide).map(p => p.user_id));
    return (shifts ?? []).filter(s => ids.has(s.user_id));
  }, [side, shifts, people, inSide]);
  // Employees see only who works this week; managers see the whole team, ready to fill in.
  const rows = useMemo(() => {
    const search = query.trim().toLowerCase();
    const list = (canManage ? people : people.filter(p => hours.has(p.user_id))).filter(inSide).filter(p => !search || p.name.toLowerCase().includes(search) || p.role.toLowerCase().includes(search));
    const byName = (a: Person, b: Person) => a.name.localeCompare(b.name);
    const sorted = [...list].sort(viewBy === "hours" ? (a, b) => (hours.get(b.user_id) ?? 0) - (hours.get(a.user_id) ?? 0) || byName(a, b)
      : viewBy === "position" ? (a, b) => positionRank(a.role) - positionRank(b.role) || a.role.localeCompare(b.role) || byName(a, b) : byName);
    // Everyone, with both sides on the team: front of house first, then the kitchen, each under its own heading.
    if (!splitSides) return sorted;
    return [...sorted.filter(p => !isKitchen(p.role, settings)), ...sorted.filter(p => isKitchen(p.role, settings))];
  }, [canManage, people, hours, query, viewBy, inSide, splitSides, settings]);
  // A shift is for the position the person was hired for. Covering another one is a step of its own,
  // taken on purpose; it's also where we land when their own position isn't this manager's to schedule.
  const ownPosition = (userId: string) => people.find(p => p.user_id === userId)?.role.trim() ?? "";
  const samePosition = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  function forPerson(userId: string): Pick<Draft, "position" | "covering"> {
    const own = ownPosition(userId);
    return own && mayEdit(own) ? {position: own, covering: false} : {position: editablePositions[0] ?? own, covering: true};
  }
  // "Diego io is off on Sat, Dec 26 (approved by Gaby). Pick another day or another person."
  const nameOf = (id?: string | null) => (id && people.find(p => p.user_id === id)?.name) || "";
  const offSentence = (userId: string, day: string, off: TimeOff) => {
    const by = nameOf(off.decided_by);
    return `${nameOf(userId) || "They"} ${nameOf(userId) ? "is" : "are"} off on ${dayText(day)}${by ? ` (approved by ${by})` : ""}. Pick another day or another person.`;
  };
  // Without a person (the Add shift button), it opens with nobody chosen and the list of people showing.
  function openNew(person: Person | null, day: Date) {
    setOtherPosition(false); setChoosingWho(!person);
    setDraft({user_id: person?.user_id ?? "", ...(person ? forPerson(person.user_id) : {position: "", covering: false}), day: dayKey(day), ...defaultShift(settings), kind: null, was: null, onCall: false, wasOnCall: false, answer: null, wasAnswer: null});
  }
  function openShift(shift: Shift) {
    setOtherPosition(false); setChoosingWho(false);
    const from = new Date(shift.starts_at);
    const own = ownPosition(shift.user_id);
    setDraft({id: shift.id, user_id: shift.user_id, position: shift.position, covering: !own || !samePosition(own, shift.position), day: dayKey(from), start: clock(from), end: clock(new Date(shift.ends_at)), kind: kindOf(shift.shift_kind), was: kindOf(shift.shift_kind), onCall: !!shift.on_call, wasOnCall: !!shift.on_call, answer: shift.on_call_status ?? null, wasAnswer: shift.on_call_status ?? null});
  }
  async function act(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong. Please try again."); } finally { setBusy(false); }
  }
  const save = (event: FormEvent) => { event.preventDefault(); if (draft?.user_id) void act(async () => {
    const off = approvedOffOn(draft.user_id, draft.day, timeOff);
    if (off) throw new Error(offSentence(draft.user_id, draft.day, off));
    const [y, m, d] = draft.day.split("-").map(Number);
    const {from, to} = shiftTimes(new Date(y, m - 1, d), draft.start, draft.end);
    // The tag is only sent when it is new or changed, so saving a shift works even before database update 053.
    const row = {restaurant_id: restaurantId, user_id: draft.user_id, position: draft.position, starts_at: from.toISOString(), ends_at: to.toISOString(), ...(draft.kind !== draft.was ? {shift_kind: draft.kind} : {}),
      ...(draft.onCall !== draft.wasOnCall ? {on_call: draft.onCall} : {}),
      ...((draft.onCall ? draft.answer : null) !== draft.wasAnswer ? {on_call_status: draft.onCall ? draft.answer : null} : {})};
    const result = draft.id ? await supabase!.from("schedule_shifts").update(row).eq("id", draft.id) : await supabase!.from("schedule_shifts").insert(row);
    if (result.error) throw new Error(/on_call/.test(result.error.message) ? "On-call shifts need database update 055." : /shift_kind/.test(result.error.message) ? "Shift types need database update 053." : result.error.message.includes("check constraint") ? "A shift can be at most 16 hours." : result.error.message);
    setDraft(null); await load();
  }); };
  // Removing a shift: Undo for a few seconds. If the team had seen it, the person is told once Undo is gone, or
  // as soon as the manager leaves the screen (100).
  const [undo, setUndo] = useState<{text: string; back: (() => Promise<void>) | null} | null>(null);
  const notice = useRef<string | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);
  const tellRemoved = useCallback(() => {
    window.clearTimeout(undoTimer.current);
    if (notice.current) notify("shift_removed", notice.current);
    notice.current = null;
    setUndo(null);
  }, []);
  useEffect(() => {
    const left = () => { if (document.visibilityState === "hidden" && notice.current) tellRemoved(); };
    document.addEventListener("visibilitychange", left);
    window.addEventListener("pagehide", tellRemoved);
    return () => { document.removeEventListener("visibilitychange", left); window.removeEventListener("pagehide", tellRemoved); tellRemoved(); };
  }, [tellRemoved]);
  const removeShift = (shift: Shift) => void act(async () => {
    tellRemoved();
    const result = await supabase!.from("schedule_shifts").delete().eq("id", shift.id).select("id");
    if (result.error) throw new Error(result.error.message);
    if (!result.data?.length) { await load(); throw new Error("This shift can't be removed from here."); }
    const seen = shift.published || !!shift.was;
    const record = seen ? (await supabase!.from("schedule_removals").select("id").eq("shift_id", shift.id).order("removed_at", {ascending: false}).limit(1).maybeSingle()).data as {id: string} | null : null;
    const who = shift.published ? shift.user_id : shift.was?.user_id ?? shift.user_id;
    const told = !!record && who !== userId;
    notice.current = told ? record.id : null;
    const {id, restaurant_id, user_id, position, starts_at, ends_at, note} = shift;
    const back = record ? async () => { const r = await supabase!.rpc("restore_shift", {removal: record.id}); if (r.error) throw new Error(r.error.message); }
      // A draft nobody had seen: just put it back.
      : !seen ? async () => { const r = await supabase!.from("schedule_shifts").insert({id, restaurant_id, user_id, position, starts_at, ends_at, note, ...(shift.shift_kind ? {shift_kind: shift.shift_kind} : {}), ...(shift.on_call ? {on_call: true, on_call_status: shift.on_call_status ?? null} : {})}); if (r.error) throw new Error(r.error.message); }
      : null;
    setUndo({text: told ? `Shift removed. ${firstName(nameOf(who)) || "They"} will be told.` : "Shift removed.", back});
    undoTimer.current = window.setTimeout(tellRemoved, 8000);
    setDraft(null); await load();
  });
  const putBack = () => { const back = undo?.back; if (!back) return; window.clearTimeout(undoTimer.current); notice.current = null; setUndo(null); void act(async () => { await back(); await load(); setMessage("The shift is back."); }); };
  const remove = () => { const shift = shifts?.find(s => s.id === draft?.id); if (shift) removeShift(shift); };
  // New shifts from the small pop-ups, always as drafts.
  const addRows = (rows: {restaurant_id: string; user_id: string; position: string; starts_at: string; ends_at: string}[]) => void act(async () => {
    const result = await supabase!.from("schedule_shifts").insert(rows);
    if (result.error) throw new Error(result.error.message.includes("row-level security") ? "That person isn't on this team's schedule." : result.error.message);
    setSheet(null); await load();
    setMessage(rows.length === 1 ? "Shift added as a draft." : `${rows.length} shifts added as drafts.`);
  });
  const giveTo = (shift: Shift, person: Person) => void act(async () => {
    const result = await supabase!.from("schedule_shifts").update({user_id: person.user_id}).eq("id", shift.id);
    if (result.error) throw new Error(result.error.message);
    setSheet(null); await load();
    setMessage(`Given to ${person.name}. Publish to tell them.`);
  });
  const toggleCall = (shift: Shift) => void act(async () => {
    const result = await supabase!.from("schedule_shifts").update({on_call: !shift.on_call, on_call_status: null}).eq("id", shift.id);
    if (result.error) throw new Error(result.error.message);
    setSheet(null); await load();
    setMessage(shift.on_call ? "Marked as working." : "Marked as on call.");
  });
  const otherSideNote = (position: string) => `This is a ${isKitchen(position, settings) ? "kitchen" : "front-of-house"} shift. Your change stays a draft until ${isKitchen(position, settings) ? "the kitchen publishes" : "front of house publishes"} it.`;
  // Two ways to reuse a week, both as drafts: bring the week before into the one on screen, or send the
  // one on screen to the week after (and go there). Only shifts this manager may build are copied.
  const weekOf = async (from: Date) => {
    const result = await supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).gte("starts_at", from.toISOString()).lt("starts_at", addDays(from, 7).toISOString());
    if (result.error) throw new Error(result.error.message);
    return result.data as Shift[];
  };
  const count = (n: number) => `${n} ${n === 1 ? "shift" : "shifts"}`;
  const fillWeek = (rows: {user_id: string}[]) => void act(async () => {
    if (!rows.length) return;
    const result = await supabase!.from("schedule_shifts").insert(rows);
    if (result.error) throw new Error(result.error.message);
    setSheet(null); await load();
    setMessage(`Added ${count(rows.length)} as drafts.`);
  });
  const sendToNextWeek = () => void act(async () => {
    const [after, offAfter] = await Promise.all([weekOf(end),
      supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).eq("status", "approved").lte("starts_on", dayKey(addDays(end, 6))).gte("ends_on", dayKey(end))]);
    const rows = notOnTimeOff(newCopies(copiedWeek((shifts ?? []).filter(s => mayPublish(s.position))), after), (offAfter.data ?? []) as TimeOff[]);
    if (!rows.length) { setMessage("Next week already has these shifts."); return; }
    const result = await supabase!.from("schedule_shifts").insert(rows);
    if (result.error) throw new Error(result.error.message);
    setSheet(null);
    setMessage(`Copied ${count(rows.length)} into ${weekHeading(end)} as drafts. Publish when it's ready.`);
    setStart(end);
  });
  // An open shift has nobody on it yet: the team in that position can ask for it, a manager chooses.
  const postOpen = (row: {position: string}) => void act(async () => {
    const result = await supabase!.from("open_shifts").insert(row).select("id").single();
    if (result.error) throw new Error(/row-level security/.test(result.error.message) ? "You can't post an open shift for this position." : needs100(result.error.message));
    notify("open_shift_posted", (result.data as {id: string}).id);
    setSheet(null); await reloadOpen();
    setMessage("Posted. The team in this position was told.");
  });
  const takeBack = (shift: OpenShift) => void act(async () => {
    const result = await supabase!.from("open_shifts").delete().eq("id", shift.id);
    if (result.error) throw new Error(needs100(result.error.message));
    setSheet(null); await reloadOpen();
    setMessage("The open shift was taken back.");
  });
  const publish = () => void act(async () => {
    const result = await supabase!.rpc("publish_schedule", {rid: restaurantId, from_ts: start.toISOString(), to_ts: end.toISOString(), side: publishSide(access, side)});
    if (result.error) throw new Error(result.error.message);
    const done = result.data as {id: string; shifts: number; trainings?: number; people: number};
    const trained = done.trainings ?? 0;
    if (done.shifts || trained) notify("schedule_published", done.id);
    const what = [done.shifts ? `${done.shifts} ${done.shifts === 1 ? "shift" : "shifts"}` : "", trained ? `${trained} ${trained === 1 ? "training" : "trainings"}` : ""].filter(Boolean).join(" and ");
    setMessage(what ? `Published ${what}. ${done.people} ${done.people === 1 ? "person was" : "people were"} told.` : "Nothing new to publish.");
    await load();
  });

  // Dropping a shift on another cell moves it there, same hours; holding Alt (Option) or Ctrl copies it.
  // The grid shows the result at once and the database catches up; a refusal puts the week back.
  const drop = (shift: Shift, target: string, copy: boolean) => {
    const [userId, key] = target.split("|");
    const [y, m, d] = key.split("-").map(Number);
    const times = movedShift(shift, new Date(y, m - 1, d));
    if (!copy && userId === shift.user_id && times.starts_at === shift.starts_at) return;
    const off = approvedOffOn(userId, key, timeOff);
    if (off) { setError(offSentence(userId, key, off)); return; }
    const own = ownPosition(userId);
    const position = positionAfterDrop(shift.position, userId === shift.user_id, own, !!own && mayEdit(own));
    const name = people.find(p => p.user_id === userId)?.name ?? "Team member";
    setShifts(list => copy ? [...(list ?? []), {...shift, id: `copy-${Date.now()}`, user_id: userId, position, ...times, published: false}]
      : (list ?? []).map(s => s.id === shift.id ? {...s, user_id: userId, position, ...times, published: false} : s));
    void act(async () => {
      const result = copy
        ? await supabase!.from("schedule_shifts").insert({restaurant_id: restaurantId, user_id: userId, position, note: shift.note, ...(shift.shift_kind ? {shift_kind: shift.shift_kind} : {}), ...times})
        : await supabase!.from("schedule_shifts").update({user_id: userId, position, ...times}).eq("id", shift.id);
      if (result.error) { await load(); throw new Error(result.error.message.includes("row-level security") ? "That person isn't on this team's schedule." : result.error.message); }
      setMessage(`${copy ? "Copied" : "Moved"} to ${name}, ${dayHeading(new Date(y, m - 1, d))}.`);
      await load();
    });
  };
  const dropRef = useRef(drop);
  dropRef.current = drop;
  const liftRef = useRef(lift);
  liftRef.current = lift;

  function grab(event: ReactPointerEvent<HTMLButtonElement>, shift: Shift) {
    if (!mayEdit(shift.position) || busy || event.button !== 0 || shift.id.startsWith("copy-")) return;
    const box = event.currentTarget.getBoundingClientRect();
    const touch = event.pointerType === "touch";
    press.current = {shift, x: event.clientX, y: event.clientY, dx: event.clientX - box.left, dy: event.clientY - box.top, width: box.width, touch};
    // On a phone a quick swipe scrolls the week; holding a shift for a moment picks it up.
    if (touch) press.current.timer = window.setTimeout(() => { const p = press.current; if (p) lift(p, p.x, p.y, false); }, 350);
  }
  function lift(p: Press, x: number, y: number, copy: boolean) {
    live.current = {shift: p.shift, x, y, dx: p.dx, dy: p.dy, width: p.width, target: cellAt(x, y), copy};
    dragged.current = true;
    setDrag(live.current);
    if (p.touch) navigator.vibrate?.(10);
  }
  useEffect(() => {
    const move = (x: number, y: number, copy: boolean) => {
      const p = press.current;
      if (!p) return;
      if (live.current) { live.current = {...live.current, x, y, copy, target: cellAt(x, y)}; setDrag(live.current); return; }
      if (Math.hypot(x - p.x, y - p.y) < (p.touch ? 10 : 5)) return;
      if (p.touch) { window.clearTimeout(p.timer); press.current = null; return; } // a swipe: the page scrolls
      liftRef.current(p, x, y, copy);
    };
    const finish = (cancel: boolean) => {
      if (press.current) window.clearTimeout(press.current.timer);
      press.current = null;
      const done = live.current;
      live.current = null;
      setDrag(null);
      if (done && !cancel && done.target) dropRef.current(done.shift, done.target, done.copy);
      // The click that follows a drop shouldn't open the shift.
      window.setTimeout(() => { dragged.current = false; }, 0);
    };
    const onPointerMove = (e: PointerEvent) => { if (e.pointerType !== "touch") move(e.clientX, e.clientY, e.altKey || e.ctrlKey || e.metaKey); };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!press.current || !t) return;
      if (live.current) e.preventDefault(); // while a shift is held, the finger moves it instead of the page
      move(t.clientX, t.clientY, false);
    };
    // Copy or move is decided by the keys held at the moment of release, not at the last movement.
    const onUp = (e: PointerEvent | TouchEvent) => {
      if (live.current && e instanceof PointerEvent && e.pointerType !== "touch") live.current = {...live.current, copy: e.altKey || e.ctrlKey || e.metaKey};
      finish(false);
    };
    // A cancelled mouse or pen drag ends here, since no pointerup may follow. A finger holding a shift
    // is the exception: its pointer can be cancelled while the touch goes on, and touchend or touchcancel ends it.
    const onCancel = (e: PointerEvent) => { if (!live.current || e.pointerType !== "touch") finish(true); };
    const onTouchCancel = () => finish(true);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") finish(true); };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("touchmove", onTouchMove, {passive: false});
    window.addEventListener("pointerup", onUp);
    window.addEventListener("touchend", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("touchcancel", onTouchCancel);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("touchend", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("touchcancel", onTouchCancel);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  const changing = (shift: Shift) => changes.find(c => isLive(c) && (c.shift_id === shift.id || c.swap_shift_id === shift.id));
  // The week on paper or in Excel: everyone the screen would list (whatever is typed in the search), in the same order.
  const downloadWeek = async (choice: string) => {
    const list = (canManage ? people : people.filter(p => hours.has(p.user_id))).filter(inSide);
    const byName = (a: Person, b: Person) => a.name.localeCompare(b.name);
    const ordered = [...list].sort(viewBy === "hours" ? (a, b) => (hours.get(b.user_id) ?? 0) - (hours.get(a.user_id) ?? 0) || byName(a, b)
      : viewBy === "position" ? (a, b) => positionRank(a.role) - positionRank(b.role) || a.role.localeCompare(b.role) || byName(a, b) : byName);
    const week = sideShifts;
    const input = {
      week: side === "all" ? weekHeading(start) : `${weekHeading(start)} · ${side === "boh" ? "BOH" : "FOH"}`, start: dayKey(start),
      days: days.map(day => day.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"}).replace(",", "")),
      rows: ordered.map(person => {
        const mine = hours.get(person.user_id) ?? 0;
        return {
          name: person.name, hours: formatHours(mine), overtime: mine > settings.overtime_weekly,
          days: days.map(day => ({
            shifts: week.filter(s => s.user_id === person.user_id && dayKey(new Date(s.starts_at)) === dayKey(day))
              .map(s => ({time: shiftLabel(s), detail: [s.position, kindOf(s.shift_kind) ? KIND_LABEL[kindOf(s.shift_kind)!] : "", onCallText(s)].filter(Boolean).join(" · "), draft: !s.published})),
            notes: canManage ? dayBlocks(person.user_id, day, unavailable, timeOff).map(b => `${BLOCK_TEXT[b.kind]} · ${b.label}`) : [],
          })),
        };
      }),
      totals: days.map(day => { const t = dayTotals(week, day); return {hours: formatHours(t.hours), people: t.people}; }),
      total: formatHours(week.reduce((sum, s) => sum + countedHours(s), 0)),
      drafts: week.filter(s => !s.published).length,
    };
    return choice === "xlsx" ? scheduleWorkbook(input, {restaurant: restaurantName}) : scheduleSheet(input, {restaurant: restaurantName});
  };
  const today = dayKey(new Date());
  const total = sideShifts.reduce((sum, s) => sum + countedHours(s), 0) + [...trainingHoursByPerson(trainings, shifts ?? [])].reduce((sum, [uid, h]) => sum + (side === "all" || people.some(p => p.user_id === uid && inSide(p)) ? h : 0), 0);
  const working = new Set(sideShifts.map(s => s.user_id)).size;
  const week: WeekData = {people, days, shifts: shifts ?? [], unavailable, timeOff, settings, hours};
  // What still can be fixed: shifts on screen with a problem that haven't ended.
  const toFix = sideShifts.filter(s => warningsOf.has(s.id) && Date.parse(s.ends_at) > Date.now()).map(shift => ({shift, warnings: warningsOf.get(shift.id)!}));
  const toPublish = canManage ? publishable(shifts ?? [], access, side, settings) : [];
  const coverage = days.map(day => coverageOf(day, sideShifts, settings, timeOff, position => side === "all" || isKitchen(position, settings) === (side === "boh")));
  const daytime = [...new Set(days.filter(d => servicesOn(d, settings).some(s => isDaytime(s.name))).map(d => daytimeName(d, settings)))];
  const halves = ([[0, daytime.length ? daytime : ["Lunch"]], [1, ["Dinner"]]] as [Half, string[]][]).filter(([half]) => coverage.some(c => c.people[half] || c.short.some(s => s.half === half)) || days.some(d => servicesOn(d, settings).some(s => isDaytime(s.name) === (half === 0))));
  const needsSet = (day: Date, half: Half) => Object.values(settings.staff_needs?.[String(day.getDay())] ?? {}).some(pair => pair[half] > 0);
  // The rows under small headings: by position, or by side when sorted another way.
  const groups = rows.reduce<{key: string; label: string; color: string | null; people: Person[]}[]>((list, person) => {
    const role = person.role.trim();
    const key = viewBy === "position" ? role.toLowerCase() : splitSides ? (isKitchen(role, settings) ? "boh" : "foh") : "";
    if (list.at(-1)?.key === key && list.length) list.at(-1)!.people.push(person);
    else list.push({key, label: viewBy === "position" ? (role ? manyOf(role) : "No role") : key === "boh" ? "Kitchen" : key === "foh" ? "Front of house" : "", color: viewBy === "position" ? (positionColor(role, settings.position_colors) ?? null) : null, people: [person]});
    return list;
  }, []);
  const theirsOn = (person: Person, day: Date) => (shifts ?? []).filter(s => s.user_id === person.user_id && dayKey(new Date(s.starts_at)) === dayKey(day));
  const phone = () => window.matchMedia("(max-width: 760px)").matches;
  const tapShift = (shift: Shift) => { if (shift.id.startsWith("copy-") || !mayEdit(shift.position)) return; if (phone()) setSheet({kind: "shift", shift}); else openShift(shift); };
  const addTo = (person: Person, day: Date, el: Element, half?: Half) => { if (forPerson(person.user_id).position) setSheet({kind: "add", person, day, half, at: under(el)}); else openNew(person, day); };
  const closeSheet = () => setSheet(null);
  const spotOf = (): Spot => viewRef.current ? under(viewRef.current, true) : null;
  const openHere = canManage ? open.filter(o => new Date(o.starts_at) >= start && new Date(o.starts_at) < end && (side === "all" || isKitchen(o.position, settings) === (side === "boh"))) : [];
  const openOn = (day: Date) => openHere.filter(o => dayKey(new Date(o.starts_at)) === dayKey(day));
  // The positions on the team that this person may schedule, front of house first.
  const needPositions = [...new Map([...people.map(p => p.role), ...Object.values(settings.staff_needs ?? {}).flatMap(row => Object.keys(row))].map(r => r.trim()).filter(Boolean).map(r => [r.toLowerCase(), r])).values()]
    .sort((a, b) => Number(isKitchen(a, settings)) - Number(isKitchen(b, settings)) || positionRank(a) - positionRank(b) || a.localeCompare(b));
  const askShort = (day: Date, half: Half, short: Short[], el: Element) => { if (dayKey(day) >= today && short.some(s => mayPublish(s.position))) setSheet({kind: "post", day, half, short, at: under(el)}); };
  const openTag = (o: OpenShift) => o.asks.length > 0 && <small className="wkg-tag">{o.asks.length === 1 ? "1 asked" : `${o.asks.length} asked`}</small>;
  // One long shift through lunch and dinner. Two shifts on one day show as two boxes, one under the other.
  const isDouble = (shift: Shift) => halvesOf(shift, settings).length === 2;
  // Nobody and no hours read as a light dash, so the real numbers stand out (screen readers still hear the number).
  const orDash = (n: number, words: string) => n > 0 ? words : <span className="wkg-none"><span aria-hidden="true">–</span><span className="sr-only">{words}</span></span>;
  // One word on the right of a shift; the whole story is in its tooltip.
  const tagOf = (shift: Shift, warnings: Warning[]) => {
    const own = people.find(p => p.user_id === shift.user_id)?.role ?? "";
    const live = changing(shift);
    return warnings.length ? <small className="wkg-tag bad"><AlertTriangle size={11} aria-hidden="true" /><span>{WARNING_SHORT[warnings[0]]}</span></small>
      : live ? <small className="wkg-tag"><ArrowLeftRight size={11} aria-hidden="true" /><span>{live.status === "pending" ? "To approve" : "Changing"}</span></small>
      : shift.changing ? <small className="wkg-tag">Being changed</small>
      : !shift.published ? <small className="wkg-tag">Draft</small>
      : shift.on_call ? <small className="wkg-tag">On call</small>
      : inTraining(training.get(shift.user_id), dayKey(new Date(shift.starts_at))) ? <small className="wkg-tag">Training</small>
      : own.trim() && !samePosition(own, shift.position) ? <small className="wkg-tag">{shift.position}</small>
      : isDouble(shift) ? <small className="wkg-tag wkg-double">Double</small> : null;
  };
  const storyOf = (shift: Shift, warnings: Warning[]) => {
    const by = changedFromOtherSide(shift, people, userId, settings);
    return [shift.position, kindOf(shift.shift_kind) ? KIND_LABEL[kindOf(shift.shift_kind)!] : "", isDouble(shift) ? "Double" : "", onCallText(shift), shift.published ? "" : "Draft", by ? `Changed by ${firstName(by.name)}` : "", ...warnings.map(w => WARNING_TEXT[w])].filter(Boolean).join(" · ");
  };
  const shiftClass = (shift: Shift, warnings: Warning[]) => `wkg-shift ${paint(shift.position, settings)} ${shift.published ? "" : "draft"} ${shift.on_call ? `oncall-${shift.on_call_status ?? "waiting"}` : ""} ${warnings.length ? "warn" : ""}`;
  const download = (choice: string) => { setMoreOpen(false); void act(async () => { saveSheet(await downloadWeek(choice)); }); };
  const sides = sideCount.boh > 0 && sideCount.foh > 0 ? ([["all", "Everyone"], ["foh", "FOH"], ["boh", "BOH"]] as const) : [];
  const pickSide = (key: Side) => { sidePicked.current = true; setSide(key); };
  const letterOf = (half: Half, day: Date) => { const name = half ? "Dinner" : daytimeName(day, settings); return es ? {Lunch: "A", Brunch: "B", Dinner: "C"}[name] ?? "A" : name[0]; };
  const trainingBand = (t: TeamTraining) => <button key={t.id} type="button" className={`sched-trn-band ${t.published ? "" : "draft"}`} disabled={!canManage} onClick={() => setTrainingDraft(trainingDraftOf(t))}>
    <b>{t.title}</b><small>{`${shiftLabel(t)} · ${audienceText(t)}${t.place ? ` · ${t.place}` : ""}`}</small>{!t.published && <small className="sched-trn-draft">Draft</small>}
  </button>;

  return <div className="wkg">
    <div className="wkg-bar">
      <div className="sched-range wkg-range">
        <button type="button" className="sched-icon" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}><ChevronLeft size={16} /></button>
        <b>{weekHeading(start)}</b>
        <button type="button" className="sched-icon" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}><ChevronRight size={16} /></button>
      </div>
      {dayKey(start) !== dayKey(weekStart(new Date(), settings.week_start)) && <button type="button" className="btn secondary wkg-today" onClick={() => setStart(weekStart(new Date(), settings.week_start))}>Today</button>}
      {sides.length > 0 && <div className="category-tabs wkg-wide" role="group" aria-label="Show">{sides.map(([key, label]) => <button key={key} type="button" aria-pressed={side === key} onClick={() => pickSide(key)}>{label}</button>)}</div>}
      <span className="wkg-search labor-search"><input type="search" aria-label="Search the team" placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} /></span>
      <span className="wkg-space" />
      <div className="category-tabs wkg-mode" role="group" aria-label="View">
        <button type="button" aria-pressed={!byPerson} onClick={() => setByPerson(false)}>By day</button>
        <button type="button" aria-pressed={byPerson} onClick={() => setByPerson(true)}>By person</button>
      </div>
      {canManage && toFix.length > 0 && <button type="button" className="btn secondary wkg-tofix" onClick={e => setSheet({kind: "fix", at: under(e.currentTarget, true)})}><AlertTriangle size={13} aria-hidden="true" /><span>{`${toFix.length} to fix`}</span></button>}
      <span className="wkg-more" ref={viewRef}>
        <button type="button" className="btn secondary" aria-haspopup="menu" aria-expanded={moreOpen} aria-label="More options" onClick={() => setMoreOpen(open => !open)}><span className="wkg-wide">More</span><ChevronDown className="wkg-wide" size={13} aria-hidden="true" /><span className="wkg-narrow" aria-hidden="true">···</span></button>
        {moreOpen && <div className="wkg-menu" role="menu" aria-label="More options">
          {sides.length > 0 && <div className="wkg-narrow wkg-menu-sides"><div className="category-tabs" role="group" aria-label="Show">{sides.map(([key, label]) => <button key={key} type="button" aria-pressed={side === key} onClick={() => { pickSide(key); setMoreOpen(false); }}>{label}</button>)}</div></div>}
          {canManage && <>
            <button type="button" role="menuitem" disabled={busy} onClick={() => { setMoreOpen(false); setSheet({kind: "start", at: spotOf()}); }}><Copy size={15} aria-hidden="true" /><span>Start this week from</span></button>
            {start.getTime() + 7 * 86_400_000 > Date.now() && <button type="button" role="menuitem" disabled={busy} onClick={() => { setMoreOpen(false); const d = days.find(d => dayKey(d) >= today) ?? days[0]; setSheet({kind: "post", day: d, half: 1, short: [], at: spotOf()}); }}><Hand size={15} aria-hidden="true" /><span>Post an open shift</span></button>}
            <button type="button" role="menuitem" disabled={busy} onClick={() => { setMoreOpen(false); setTrainingDraft(newTrainingDraft(days.find(d => dayKey(d) >= today) ?? days[0])); }}><GraduationCap size={15} aria-hidden="true" /><span>Team training</span></button>
          </>}
          {!!shifts?.length && <>
            <button type="button" role="menuitem" disabled={busy} onClick={() => download("xlsx")}><Download size={15} aria-hidden="true" /><span>Download for Excel</span></button>
            <button type="button" role="menuitem" disabled={busy} onClick={() => download("pdf")}><Download size={15} aria-hidden="true" /><span>Download PDF</span></button>
          </>}
          {access.all && canManage && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setSheet({kind: "needs", at: spotOf()}); }}><Users size={15} aria-hidden="true" /><span>How many you need</span></button>}
          {access.all && canManage && <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setEditingSettings(true); }}><Settings size={15} aria-hidden="true" /><span>Schedule settings</span></button>}
          <span className="wkg-menu-title">View by</span>
          {([["position", "Position"], ["name", "First name"], ["hours", "Most hours"]] as const).map(([key, label]) => <button key={key} type="button" role="menuitemradio" aria-checked={viewBy === key} onClick={() => { setViewBy(key); setMoreOpen(false); }}><span className="wkg-check">{viewBy === key && <Check size={15} aria-hidden="true" />}</span><span>{label}</span></button>)}
        </div>}
      </span>
      {canManage && (drafts > 0 ? <button type="button" className="btn wkg-publish" disabled={busy} onClick={e => setSheet({kind: "review", at: under(e.currentTarget, true)})}><span className="wkg-wide">{`Review and publish · ${drafts}`}</span><span className="wkg-narrow">{`Publish · ${drafts}`}</span></button>
        : !!shifts?.length && <span className="wkg-done"><Check size={13} aria-hidden="true" /><span>Published</span></span>)}
    </div>
    <Notice text={error} error />
    {incoming.length > 0 && <section className="panel sched-incoming mb-3">
      <p className="sched-incoming-title">{incoming.every(s => isKitchen(s.position, settings)) ? "Changed by front of house" : incoming.every(s => !isKitchen(s.position, settings)) ? "Changed by the kitchen" : "Changed by the other side"}</p>
      <p className="muted text-sm">Drafts until you publish. Change them or publish them.</p>
      <ul>{incoming.map(s => { const by = changedFromOtherSide(s, people, userId, settings); const name = people.find(p => p.user_id === s.user_id)?.name ?? "Team member"; return <li key={s.id}>
        <button type="button" onClick={() => openShift(s)}><span><b>{name}</b>{` · ${dayHeading(new Date(s.starts_at))}`}<small><span>{s.position}</span>{` · ${shiftLabel(s)}`}</small></span><small>{by ? firstName(by.name) : ""}</small></button>
      </li>; })}</ul>
    </section>}
    {mine.length > 0 && told !== mineIds && <div className="panel sched-tell mb-3">
      <p><b>{`You changed ${mine.length} ${otherSideIsKitchen ? "kitchen" : "front-of-house"} ${mine.length === 1 ? "shift" : "shifts"}.`}</b>{` ${mine.length === 1 ? "It stays a draft" : "They stay drafts"} until ${otherSideIsKitchen ? "the kitchen publishes" : "front of house publishes"} ${mine.length === 1 ? "it" : "them"}.`}</p>
      <button type="button" className="btn secondary" onClick={tell}>{otherSideIsKitchen ? "Tell the kitchen" : "Tell the floor"}</button>
    </div>}
    {!shifts ? <p className="muted" role="status">Loading the schedule…</p>
      : !people.length || (!canManage && !rows.length && !query) ? <p className="panel p-5 muted">{canManage ? "Nobody on the team yet. Invite your team from Team." : "Nothing published for this week yet."}</p>
      : <>
      {canManage && !shifts.length && <div className="panel wkg-empty"><p><b>Nothing on this week yet.</b></p><button type="button" className="btn secondary" disabled={busy} onClick={e => setSheet({kind: "start", at: under(e.currentTarget)})}>Start from another week</button></div>}
      {/* Computer: the whole team, one line a person. */}
      <div className={`wkg-scroll ${drag ? "dragging" : ""}`}>
        <table className="wkg-grid">
          <thead>
            <tr>
              <th scope="col"><span className="sched-corner">Team</span></th>
              {days.map(day => <th key={day.toISOString()} scope="col" aria-label={dayHeading(day)}><span className={`wkg-day ${dayKey(day) === today ? "wkg-now" : ""}`}><span>{day.toLocaleDateString("en-US", {weekday: "short"})}</span> <b>{day.getDate()}</b></span></th>)}
            </tr>
            {canManage && halves.map(([half, names]) => <tr key={half} className="wkg-cover">
              <th scope="row">{names.map((name, i) => <Fragment key={name}>{i > 0 && " / "}<span>{name}</span></Fragment>)}</th>
              {days.map((day, i) => { const short = coverage[i].short.filter(s => s.half === half), n = coverage[i].people[half];
                return <td key={day.toISOString()} className={short.length ? "short" : ""} title={short.length ? shortWords(short, true).join(" · ") : undefined}>{short.length ? (dayKey(day) >= today ? <button type="button" aria-haspopup="dialog" onClick={e => askShort(day, half, short, e.currentTarget)}>{shortWords(short)[0]}</button> : <span>{shortWords(short)[0]}</span>) : <><span>{n === 1 ? "1 person" : orDash(n, `${n} people`)}</span>{needsSet(day, half) && <Check size={12} aria-label="Enough people" />}</>}</td>; })}
            </tr>)}
          </thead>
          <tbody>
          {trainings.length > 0 && <tr className="sched-trn-row">
            <th scope="row"><span className="sched-trn-corner">Team training</span></th>
            {days.map(day => <td key={day.toISOString()}>{trainings.filter(t => dayKey(new Date(t.starts_at)) === dayKey(day)).map(trainingBand)}</td>)}
          </tr>}
          {openHere.length > 0 && <tr className="wkg-row wkg-openrow">
            <th scope="row"><span className="wkg-person"><b>Open shifts</b></span></th>
            {days.map(day => <td key={day.toISOString()}>{openOn(day).map(o => <button key={o.id} type="button" className={`wkg-shift draft ${paint(o.position, settings)}`} title={o.position} onClick={e => setSheet({kind: "open", id: o.id, at: under(e.currentTarget)})}><b>{shiftLabel(o)}</b>{openTag(o) || <small className="wkg-tag">{o.position}</small>}</button>)}</td>)}
          </tr>}
          {rows.length ? groups.map((group, g) => <Fragment key={`${group.key}-${g}`}>
            {group.label && <tr className={`wkg-group ${group.color ? `pos pos-${group.color}` : ""}`}><th scope="rowgroup" colSpan={8}><span className="wkg-group-in"><i aria-hidden="true" /><b>{group.label}</b><span className="muted">{`(${group.people.length})`}</span></span></th></tr>}
            {group.people.map(person => {
              const theirHours = hours.get(person.user_id) ?? 0;
              const t = training.get(person.user_id), first = days.map(dayKey).find(d => inTraining(t, d));
              return <tr key={person.user_id} className="wkg-row">
                <th scope="row"><span className="wkg-person"><b data-no-translate>{person.name}</b>{first && <TrainingTag t={t} day={first} until />}{theirHours > settings.overtime_weekly ? <small className="bad" title="Overtime">{formatHours(theirHours)}</small> : <small>{orDash(theirHours, formatHours(theirHours))}</small>}</span></th>
                {days.map(day => {
                  const key = cellKey(person.user_id, day);
                  const theirs = theirsOn(person, day);
                  const blocks = canManage ? dayBlocks(person.user_id, day, unavailable, timeOff) : [];
                  const locked = blocks.some(b => b.kind === "time_off");
                  const trained = trainings.filter(t => t.people.includes(person.user_id) && dayKey(new Date(t.starts_at)) === dayKey(day));
                  return <td key={key} data-cell={key} className={drag?.target === key ? "drop" : ""}>
                    {!theirs.length && blocks.slice(0, 1).map((block, i) => <span key={i} className={`wkg-block ${block.kind}`} title={block.kind === "time_off" && nameOf(block.by) ? `Approved by ${nameOf(block.by)}` : block.label}><span>{BLOCK_TEXT[block.kind]}</span>{block.kind === "unavailable" && block.label !== "All day" && <small>{block.label}</small>}</span>)}
                    {trained.map(t => <span key={t.id} className={`wkg-block ${t.published ? "training" : "training draft"}`} title={t.title}><span>Training</span><small>{shiftLabel(t)}</small></span>)}
                    {theirs.map(shift => {
                      const warnings = warningsOf.get(shift.id) ?? [];
                      return <button key={shift.id} type="button" disabled={!mayEdit(shift.position)} title={storyOf(shift, warnings)}
                        onPointerDown={e => grab(e, shift)} onContextMenu={e => { if (canManage) e.preventDefault(); }}
                        onClick={() => { if (!dragged.current) tapShift(shift); }}
                        className={`${shiftClass(shift, warnings)} ${drag?.shift.id === shift.id && !drag.copy ? "lifting" : ""}`}>
                        <b>{shiftLabel(shift)}</b>{kindOf(shift.shift_kind) && <i data-no-translate>{KIND_LETTER[kindOf(shift.shift_kind)!]}</i>}{tagOf(shift, warnings)}
                      </button>;
                    })}
                    {canManage && !locked && <button type="button" className={`wkg-add ${theirs.length || blocks.length || trained.length ? "more" : ""}`} aria-label={`Add a shift for ${person.name} on ${dayHeading(day)}`} onClick={e => addTo(person, day, e.currentTarget)}><Plus size={14} aria-hidden="true" /></button>}
                  </td>;
                })}
              </tr>;
            })}
          </Fragment>) : <tr><td colSpan={8} className="muted">Nobody matches that search.</td></tr>}
          </tbody>
          <tfoot><tr><th scope="row"><span className="wkg-person"><b>Hours</b><small>{orDash(total, formatHours(total))}</small></span></th>{days.map(day => { const h = dayTotals(sideShifts, day).hours; return <td key={day.toISOString()}>{orDash(h, formatHours(h))}</td>; })}</tr></tfoot>
        </table>
      </div>
      {/* Phone: one day at a time, or everyone's week in small boxes. */}
      <div className="wkg-phone">
        {byPerson ? <>
          <div className="wkg-strip-head" aria-hidden="true">{days.map(day => <span key={day.toISOString()} className={dayKey(day) === today ? "wkg-now" : ""}><span>{day.toLocaleDateString("en-US", {weekday: "short"})}</span> <b>{day.getDate()}</b></span>)}</div>
          <ul className="wkg-people">{rows.map(person => <li key={person.user_id}>
            <span className="wkg-who"><b data-no-translate>{person.name}</b><small>{person.role.trim() || "No role"}</small><small className={(hours.get(person.user_id) ?? 0) > settings.overtime_weekly ? "bad" : ""}>{formatHours(hours.get(person.user_id) ?? 0)}</small></span>
            <span className="wkg-strip">{days.map(day => {
              const theirs = theirsOn(person, day), key = dayKey(day);
              const block = canManage ? dayBlocks(person.user_id, day, unavailable, timeOff)[0] : undefined;
              if (!theirs.length) return <button key={key} type="button" className={`wkg-box ${block ? `away ${block.kind}` : ""}`} disabled={!canManage || block?.kind === "time_off"} aria-label={block ? `${dayHeading(day)}: ${BLOCK_TEXT[block.kind]}` : `Add a shift for ${person.name} on ${dayHeading(day)}`} onClick={e => addTo(person, day, e.currentTarget)}>{block?.kind === "time_off" ? "Off" : ""}</button>;
              const bad = theirs.flatMap(s => warningsOf.get(s.id) ?? []);
              const letters = [...new Set(theirs.flatMap(s => halvesOf(s, settings)))].sort().map(h => letterOf(h, day)).join("");
              return <button key={key} type="button" className={`wkg-box ${paint(theirs[0].position, settings)} on ${theirs.some(s => !s.published) ? "draft" : ""} ${bad.length ? "bad" : ""}`} disabled={!mayEdit(theirs[0].position)} aria-label={`${dayHeading(day)}: ${theirs.map(shiftLabel).join(", ")}`} onClick={() => tapShift(theirs[0])}>{bad.includes("time_off") ? "Off" : <span data-no-translate>{letters}</span>}</button>;
            })}</span>
          </li>)}</ul>
          <p className="muted wkg-foot">{canManage ? "L lunch, D dinner. Outlined is a draft. Tap a box to add or change." : "L lunch, D dinner."}</p>
        </> : (() => {
          const pick = phoneDay >= 0 ? phoneDay : Math.max(0, days.findIndex(d => dayKey(d) === today));
          const day = days[pick];
          const list = rows.flatMap(person => theirsOn(person, day).map(shift => ({person, shift})));
          const free = canManage ? freeThatDay(rows, day, shifts, unavailable, timeOff) : [];
          const shortNow = coverage[pick].short;
          const served = servicesOn(day, settings);
          const freeHalf: Half = !served.some(s => s.name === "Dinner") || (shortNow.length > 0 && shortNow.every(s => s.half === 0)) ? 0 : 1;
          const choice = choiceFor(freeHalf, day, settings);
          const away = canManage ? rows.flatMap(person => dayBlocks(person.user_id, day, unavailable, timeOff).slice(0, 1).map(block => ({person, block}))) : [];
          const cut = <T,>(key: string, all: T[]) => canManage && !opened.has(key) && all.length > 6 ? all.slice(0, 5) : all;
          const more = (key: string, all: unknown[]) => canManage && !opened.has(key) && all.length > 6 && <button type="button" className="wkg-seemore" onClick={() => setOpened(new Set([...opened, key]))}>{`See ${all.length - 5} more`}</button>;
          return <>
            <div className="wkg-daypick" role="group" aria-label="Day">{days.map((d, i) => { const n = dayTotals(sideShifts, d).people; return <button key={d.toISOString()} type="button" aria-pressed={i === pick} className={`${canManage && coverage[i].short.length ? "short" : ""} ${dayKey(d) === today ? "wkg-now" : ""}`} onClick={() => { setPhoneDay(i); setOpened(new Set()); }}><span>{d.toLocaleDateString("en-US", {weekday: "short"})}</span><b>{d.getDate()}</b><small aria-label={n === 1 ? "1 person" : `${n} people`}>{n}</small></button>; })}</div>
            {trainings.filter(t => dayKey(new Date(t.starts_at)) === dayKey(day)).map(trainingBand)}
            {([1, 0] as Half[]).map(half => {
              const here = list.filter(({shift}) => halvesOf(shift, settings).includes(half));
              const short = canManage ? shortNow.filter(s => s.half === half) : [];
              if (!here.length && !short.length) return null;
              return <section key={half} className="wkg-card">
                <p className="wkg-card-head"><b>{half ? "Dinner" : daytimeName(day, settings)}</b><span className="muted">{here.length === 1 ? "1 person" : `${here.length} people`}</span>{short.length > 0 ? (dayKey(day) >= today ? <button type="button" className="bad" onClick={e => askShort(day, half, short, e.currentTarget)}>{shortWords(short)[0]}</button> : <span className="bad">{shortWords(short)[0]}</span>) : canManage && needsSet(day, half) && <Check size={14} aria-label="Enough people" />}</p>
                {cut(`h${half}`, here).map(({person, shift}) => { const warnings = warningsOf.get(shift.id) ?? [];
                  return <button key={shift.id} type="button" disabled={!mayEdit(shift.position)} className={`wkg-line ${paint(shift.position, settings)} ${shift.published ? "" : "draft"}`} onClick={() => tapShift(shift)}>
                    <span className="wkg-line-bar" aria-hidden="true" /><span className="wkg-line-who"><b data-no-translate>{person.name}</b><small>{shift.position}</small></span>{tagOf(shift, warnings)}<b className="wkg-time">{shiftLabel(shift)}</b>
                  </button>; })}
                {more(`h${half}`, here)}
              </section>;
            })}
            {openOn(day).length > 0 && <section className="wkg-card">
              <p className="wkg-card-head"><b>Open shifts</b></p>
              {openOn(day).map(o => <button key={o.id} type="button" className={`wkg-line draft ${paint(o.position, settings)}`} onClick={() => setSheet({kind: "open", id: o.id, at: null})}><span className="wkg-line-bar" aria-hidden="true" /><span className="wkg-line-who"><b>{o.position}</b></span>{openTag(o)}<b className="wkg-time">{shiftLabel(o)}</b></button>)}
            </section>}
            {!list.length && <p className="panel sched-empty muted">No shifts this day.</p>}
            {free.length > 0 && <><p className="wkg-label">{`Free on ${WEEKDAYS[day.getDay()]}`}</p>
              <section className="wkg-card">{cut("free", free).map(person => <div key={person.user_id} className="wkg-line free">
                <span className="wkg-line-who"><b data-no-translate>{person.name}</b><small><span>{person.role.trim() || "No role"}</span>{` · ${formatHours(hours.get(person.user_id) ?? 0)}`}</small></span>
                <button type="button" className="btn secondary" onClick={e => addTo(person, day, e.currentTarget, freeHalf)}><Plus size={13} aria-hidden="true" /><span>{choice.name}</span></button>
              </div>)}{more("free", free)}</section></>}
            {canManage && <button type="button" className="btn secondary wkg-other" onClick={() => openNew(null, day)}><Plus size={13} aria-hidden="true" />Add another shift</button>}
            {away.length > 0 && <div className="sched-dayaway"><p className="wkg-label">Away</p>{away.map(({person, block}) => <p key={person.user_id} className="text-sm"><b>{person.name}</b><span className="muted">{` · ${BLOCK_TEXT[block.kind]}${block.kind === "time_off" && nameOf(block.by) ? `, approved by ${nameOf(block.by)}` : ""}`}</span></p>)}</div>}
          </>;
        })()}
      </div>
      </>}
    {canManage && !!shifts?.length && <p className="muted wkg-foot">{`${working} ${working === 1 ? "person" : "people"} · ${formatHours(total)} this week`}</p>}
    {canManage && !!shifts?.length && <p className="muted wkg-foot wkg-wide">Drag a shift to move it. Hold Alt (Option on a Mac) as you drop to copy it.</p>}
    {canManage && !access.all && access.kitchen !== access.foh && <p className="muted wkg-foot">{access.kitchen ? "You publish the kitchen. You can change front-of-house shifts too: they stay drafts until front of house publishes them." : "You publish front of house. You can change kitchen shifts too: they stay drafts until the kitchen publishes them."}</p>}

    {drag && <div className={`wkg-shift wkg-ghost ${paint(drag.shift.position, settings)} ${drag.shift.published && !drag.copy ? "" : "draft"}`} aria-hidden="true"
      style={{left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.width}}>
      <b>{shiftLabel(drag.shift)}</b>
      {drag.copy && <em>Copy</em>}
    </div>}

    {sheet?.kind === "add" && (() => { const position = forPerson(sheet.person.user_id).position; return <QuickAdd key={`${sheet.person.user_id}${dayKey(sheet.day)}`} person={sheet.person} position={position} day={sheet.day} half={sheet.half} at={sheet.at} week={week} restaurantId={restaurantId} busy={busy}
      note={mayPublish(position) ? undefined : otherSideNote(position)} onClose={closeSheet} onAdd={addRows}
      onOther={choice => { const {person, day} = sheet; closeSheet(); openNew(person, day); setDraft(d => d && {...d, start: choice.start, end: choice.end}); }} />; })()}
    {sheet?.kind === "shift" && <ShiftActions shift={sheet.shift} name={nameOf(sheet.shift.user_id) || "Team member"} week={week} busy={busy} mayRemove={mayDelete(sheet.shift, access, settings)} onClose={closeSheet}
      onTime={() => { const {shift} = sheet; closeSheet(); openShift(shift); }} onGive={() => setSheet({kind: "give", shift: sheet.shift, at: null})} onCopy={() => setSheet({kind: "copy", shift: sheet.shift})}
      onCall={() => toggleCall(sheet.shift)} onRemove={() => { const {shift} = sheet; closeSheet(); removeShift(shift); }} />}
    {sheet?.kind === "give" && <GiveTo shift={sheet.shift} name={nameOf(sheet.shift.user_id) || "Team member"} week={week} at={sheet.at} busy={busy} onClose={closeSheet} onGive={person => giveTo(sheet.shift, person)}
      onOther={() => { const {shift} = sheet; closeSheet(); openShift(shift); setChoosingWho(true); }} />}
    {sheet?.kind === "copy" && <CopyDays shift={sheet.shift} name={nameOf(sheet.shift.user_id) || "Team member"} week={week} busy={busy} onClose={closeSheet} onCopy={picked => addRows(picked.map(day => ({restaurant_id: restaurantId, user_id: sheet.shift.user_id, position: sheet.shift.position, note: sheet.shift.note, ...(sheet.shift.shift_kind ? {shift_kind: sheet.shift.shift_kind} : {}), ...movedShift(sheet.shift, day)})))} />}
    {sheet?.kind === "start" && <StartWeek restaurantId={restaurantId} userId={userId} start={start} week={week} mayPublish={mayPublish} weekOf={weekOf} busy={busy} at={sheet.at} onFill={fillWeek} onNext={sendToNextWeek} onMessage={setMessage} onClose={closeSheet} />}
    {sheet?.kind === "needs" && <NeedsSheet restaurantId={restaurantId} needs={settings.staff_needs} positions={needPositions} at={sheet.at} onClose={closeSheet} onSaved={staff_needs => { onSettings({...settings, staff_needs}); closeSheet(); setMessage("Saved. The week shows red when a shift is short."); }} />}
    {sheet?.kind === "post" && <PostOpen day={sheet.day} half={sheet.half} short={sheet.short} week={week} positions={needPositions.filter(mayPublish)} restaurantId={restaurantId} busy={busy} at={sheet.at} onPost={postOpen} onClose={closeSheet} />}
    {sheet?.kind === "open" && (() => { const o = open.find(o => o.id === sheet.id); return o && <OpenInfo shift={o} at={sheet.at} busy={busy} onClose={closeSheet} onTakeBack={takeBack} onDecide={(shift, person, yes) => void act(async () => { if (await decideOpen(shift, person, yes) && yes) { setSheet(null); await load(); } })} />; })()}
    {sheet?.kind === "fix" && <FixList list={toFix} week={week} at={sheet.at} busy={busy} mayRemove={shift => mayDelete(shift, access, settings)} onClose={closeSheet} onGive={shift => setSheet({kind: "give", shift, at: sheet.at})} onRemove={removeShift} />}
    {sheet?.kind === "review" && <Review drafts={toPublish} trainings={trainings.filter(t => !t.published)} week={week} at={sheet.at} busy={busy} fixes={toFix.length} onClose={closeSheet} onFix={() => setSheet({kind: "fix", at: sheet.at})} onPublish={() => { closeSheet(); publish(); }}
      other={otherDrafts > 0 ? `${side === "foh" ? "The kitchen" : "Front of house"} has ${otherDrafts} ${otherDrafts === 1 ? "draft" : "drafts"}. ${otherDrafts === 1 ? "It's" : "They're"} published from the ${side === "foh" ? "BOH" : "FOH"} tab or Everyone.` : undefined} />}

    {undo && <div className="sched-undo" role="status"><span>{undo.text}</span>{undo.back && <button type="button" onClick={putBack}>Undo</button>}</div>}
    {draft && <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="shift-title">
      <form className="panel sched-form" onSubmit={save}>
        <div className="mb-3 flex items-center">
          <h2 id="shift-title" className="text-lg font-semibold">{draft.id ? "Edit shift" : "New shift"}</h2>
          <button type="button" className="ml-auto muted" aria-label="Close" onClick={() => setDraft(null)}><X size={18} /></button>
        </div>
        {!!draft.position && !mayPublish(draft.position) && <p className="notice mb-4 text-sm">{otherSideNote(draft.position)}</p>}
        <fieldset disabled={busy}>
          {(() => {
            // Who: people off that day say so in the list, and the reason sits under the name (Gaby, Dec 27).
            const off = draft.user_id ? approvedOffOn(draft.user_id, draft.day, timeOff) : null;
            const chosen = people.find(p => p.user_id === draft.user_id);
            // A position tapped before the person stays; otherwise the shift takes the one they were hired for.
            const choose = (id: string) => {
              const own = ownPosition(id);
              setDraft({...draft, user_id: id, ...(!draft.user_id && draft.position ? {covering: !own || !samePosition(own, draft.position)} : forPerson(id))});
              setChoosingWho(false);
            };
            return <div className="sched-pillfield">
              <span id="shift-who-label" className="sched-label">Who</span>
              <button type="button" className={`shift-who${off ? " off" : ""}`} aria-labelledby="shift-who-label shift-who-name" aria-expanded={choosingWho} aria-describedby={off ? "shift-who-off" : undefined} onClick={() => setChoosingWho(open => !open)}>
                {draft.user_id ? <span id="shift-who-name" data-no-translate={chosen ? true : undefined}>{chosen?.name ?? "Team member"}</span> : <span id="shift-who-name" className="empty">Choose a person</span>}
                {choosingWho ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
              </button>
              {choosingWho && <ul className="shift-who-list">{people.map(p => <li key={p.user_id}>
                <button type="button" aria-pressed={p.user_id === draft.user_id} onClick={() => choose(p.user_id)}>
                  <span><b data-no-translate>{p.name}</b>{!!p.role.trim() && <small>{p.role}</small>}</span>
                  {!!approvedOffOn(p.user_id, draft.day, timeOff) && <span className="shift-who-tag">Off this day</span>}
                </button>
              </li>)}</ul>}
              {off && <p id="shift-who-off" role="alert" className="shift-who-msg">{offSentence(draft.user_id, draft.day, off)}</p>}
            </div>;
          })()}
          {(() => {
            // A shift starts as the position the person was hired for (set in Team). Another one is a choice, and says so.
            const own = ownPosition(draft.user_id);
            const seen = new Map<string, string>();
            for (const name of [own, ...people.map(p => p.role.trim()), draft.position]) if (name && !seen.has(name.toLowerCase()) && (samePosition(name, draft.position) || mayEdit(name))) seen.set(name.toLowerCase(), name);
            const chips = [...seen.values()].sort((x, y) => Number(samePosition(y, own)) - Number(samePosition(x, own)) || x.localeCompare(y));
            const pick = (name: string) => setDraft({...draft, position: name, covering: !own || !samePosition(own, name)});
            const covering = !!own && !samePosition(own, draft.position);
            return <div className="sched-pillfield" role="group" aria-labelledby="shift-position-label">
              <span id="shift-position-label" className="sched-label">Position</span>
              <div className="category-tabs">
                {chips.map(name => <button key={name} type="button" aria-pressed={!!draft.position && samePosition(name, draft.position)} onClick={() => pick(name)}>{name}</button>)}
                <button type="button" aria-pressed={otherPosition} aria-expanded={otherPosition} onClick={() => setOtherPosition(open => !open)}>Other</button>
              </div>
              {otherPosition && <span className="sched-pill"><span>{draft.position || "Choose a position"}</span><ChevronDown size={14} aria-hidden="true" />
                <select id="shift-position" aria-label="Other position" value={draft.position} onChange={e => pick(e.target.value)}>{!draft.position && <option value="" disabled>Choose a position</option>}{(!draft.position || editablePositions.includes(draft.position) ? editablePositions : [draft.position, ...editablePositions]).map(p => <option key={p}>{p}</option>)}</select>
              </span>}
              {!!draft.user_id && <p className="muted sched-hint">{!own ? "No position on their profile yet. Set it in Team." : covering ? `Covering ${draft.position}. Hired as ${own}.` : `Hired as ${own}.`}</p>}
            </div>;
          })()}
          {SHIFT_TYPES_READY && <div className="sched-pillfield" role="group" aria-labelledby="shift-kind-label">
            <span id="shift-kind-label" className="sched-label">Shift type</span>
            <div className="category-tabs">
              {SHIFT_KINDS.map(kind => <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => {
                if (draft.kind === kind) return setDraft({...draft, kind: null});
                const usual = settings.shift_kind_hours[kind];
                setDraft({...draft, kind, ...(usual ? {start: usual.start, end: usual.end} : {})});
              }}>{KIND_LABEL[kind]}</button>)}
            </div>
            {draft.kind && <p className="muted sched-hint">{settings.shift_kind_hours[draft.kind] ? `${KIND_LABEL[draft.kind]} · ${timeText(settings.shift_kind_hours[draft.kind]!.start)} – ${timeText(settings.shift_kind_hours[draft.kind]!.end)}` : "Set the usual hours of each type in the schedule settings."}</p>}
          </div>}
          {ON_CALL_READY && <div className="sched-pillfield" role="group" aria-labelledby="shift-oncall-label">
            <span id="shift-oncall-label" className="sched-label">On call</span>
            <div className="category-tabs">
              <button type="button" aria-pressed={!draft.onCall} onClick={() => setDraft({...draft, onCall: false})}>Working</button>
              <button type="button" aria-pressed={draft.onCall} onClick={() => setDraft({...draft, onCall: true})}>On call</button>
            </div>
            {draft.onCall && <>
              <p className="muted sched-hint">They check in with you to find out if they're needed. The shift doesn't count toward hours until you call them in.</p>
              <div className="category-tabs" role="group" aria-label="Your answer">
                <button type="button" aria-pressed={!draft.answer} onClick={() => setDraft({...draft, answer: null})}>No answer yet</button>
                <button type="button" aria-pressed={draft.answer === "needed"} onClick={() => setDraft({...draft, answer: "needed"})}>Come in</button>
                <button type="button" aria-pressed={draft.answer === "released"} onClick={() => setDraft({...draft, answer: "released"})}>Not needed</button>
              </div>
            </>}
          </div>}
          {settings.shift_presets.length > 0 && <div className="sched-presets" role="group" aria-label="Quick shifts">{settings.shift_presets.map(preset =>
            <button key={preset.name} type="button" className="word-chip" aria-pressed={draft.start === preset.start && draft.end === preset.end} onClick={() => setDraft({...draft, start: preset.start, end: preset.end})}>{preset.name}<small>{presetLabel(preset)}</small></button>)}</div>}
          <div className="sched-when">
            <PillField label="Day" htmlFor="shift-day" text={dayText(draft.day)} icon={<ChevronDown size={14} aria-hidden="true" />}>
              <select id="shift-day" required value={draft.day} onChange={e => setDraft({...draft, day: e.target.value})}>{[...new Set([...days.map(dayKey), draft.day])].sort().map(key => <option key={key} value={key}>{dayText(key)}</option>)}</select>
            </PillField>
            <TimeStepper label="Starts" value={draft.start} onChange={start => setDraft(d => d && {...d, start})} />
            <TimeStepper label="Ends" value={draft.end} onChange={end => setDraft(d => d && {...d, end})} />
          </div>
          {(() => {
            const [y, m, d] = draft.day.split("-").map(Number);
            const {from, to} = draft.day && draft.start && draft.end ? shiftTimes(new Date(y, m - 1, d), draft.start, draft.end) : {from: null, to: null};
            const length = from && to ? Math.round((to.getTime() - from.getTime()) / 36e5 * 100) / 100 : 0;
            const overnight = !!from && !!to && to.getDate() !== from.getDate();
            return <>
              {length > 16
                ? <p role="alert" className="notice bad mb-4 text-xs">{`That's ${length} hours${overnight ? ", ending the next day" : ""}. Check AM and PM: a shift can be at most 16 hours.`}</p>
                : <p className="muted mb-4 text-xs">{length ? `${length} ${length === 1 ? "hour" : "hours"}${overnight ? ", ending the next day" : ""}.` : "An end time before the start means the shift closes after midnight."}</p>}
              <div className="sched-actions">
                <button className="btn" disabled={!draft.user_id || length > 16 || !!approvedOffOn(draft.user_id, draft.day, timeOff)}>{draft.id ? "Save changes" : !draft.position || mayPublish(draft.position) ? "Add shift" : "Add draft"}</button>
                {draft.id && (() => { const was = shifts?.find(s => s.id === draft.id); return !was || mayDelete(was, access, settings); })() && <button type="button" className="btn secondary" onClick={remove}>Remove shift</button>}
              </div>
              {draft.id && (() => { const was = shifts?.find(s => s.id === draft.id); return !!was && !mayDelete(was, access, settings); })() && <p className="muted mt-3 text-xs">{`A published ${isKitchen(draft.position, settings) ? "kitchen" : "front-of-house"} shift can't be deleted from here. Change it, or ask ${isKitchen(draft.position, settings) ? "the kitchen" : "front of house"}.`}</p>}
            </>;
          })()}
        </fieldset>
      </form>
    </div>}
    {trainingDraft && <TrainingSheet restaurantId={restaurantId} draft={trainingDraft} setDraft={setTrainingDraft} days={days} team={people} settings={settings} positions={positions}
      onDone={async message => { setTrainingDraft(null); setMessage(message); await load(); }} />}
    {editingSettings && access.all && <SettingsSheet restaurantId={restaurantId} settings={settings} positions={positions} missing={settingsMissing}
      onClose={() => setEditingSettings(false)} onSaved={saved => {onSettings(saved);setEditingSettings(false);setMessage("Schedule settings saved.");}} />}
  </div>;
}

// ── Team training (090): one training for everyone, a side, some positions or some people ──────
type TrainingDraft = {id?: string; title: string; place: string; note: string; day: string; start: string; end: string; audience: Audience; positions: string[]; people: string[]; was: string[]};
const newTrainingDraft = (day: Date): TrainingDraft => ({title: "", place: "", note: "", day: dayKey(day), start: "15:00", end: "16:00", audience: "everyone", positions: [], people: [], was: []});
const trainingDraftOf = (t: TeamTraining): TrainingDraft => ({id: t.id, title: t.title, place: t.place, note: t.note, day: dayKey(new Date(t.starts_at)), start: clock(new Date(t.starts_at)), end: clock(new Date(t.ends_at)), audience: t.audience, positions: t.positions, people: t.people, was: t.people});
type TrainingRow = Omit<TeamTraining, "people"> & {schedule_training_people?: {user_id: string}[]};
const readTrainings = (rows: TrainingRow[] | null) => (rows ?? []).map(({schedule_training_people: who, ...t}) => ({...t, people: (who ?? []).map(p => p.user_id)}));
async function loadTrainings(restaurantId: string, from: Date, to: Date): Promise<TeamTraining[]> {
  const {data, error} = await supabase!.from("schedule_trainings").select("*, schedule_training_people(user_id)").eq("restaurant_id", restaurantId)
    .gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at");
  return error ? [] : readTrainings(data as TrainingRow[]);
}

function TrainingSheet({restaurantId, draft, setDraft, days, team, settings, positions, onDone}: {restaurantId: string; draft: TrainingDraft; setDraft: (draft: TrainingDraft | null) => void; days: Date[]; team: Person[]; settings: ScheduleSettings; positions: string[]; onDone: (message: string) => Promise<void>}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = (change: Partial<TrainingDraft>) => setDraft({...draft, ...change});
  const invited = invitedPeople(draft.audience, team, settings, draft.positions, draft.people);
  const [y, m, d] = draft.day.split("-").map(Number);
  const {from, to} = shiftTimes(new Date(y, m - 1, d), draft.start, draft.end);
  const length = Math.round((to.getTime() - from.getTime()) / 36e5 * 100) / 100;
  const toggle = (list: string[], item: string) => list.includes(item) ? list.filter(x => x !== item) : [...list, item];
  async function run(work: () => Promise<string>) {
    setBusy(true); setError("");
    try { await onDone(await work()); } catch (e) { setError(e instanceof Error && /schedule_training/.test(e.message) ? "Team trainings need database update 090." : e instanceof Error ? e.message : "That didn't save. Try again."); }
    finally { setBusy(false); }
  }
  const save = (event: FormEvent) => { event.preventDefault(); void run(async () => {
    const row = {restaurant_id: restaurantId, title: draft.title.trim(), place: draft.place.trim(), note: draft.note.trim(), audience: draft.audience, positions: draft.audience === "positions" ? draft.positions : [], starts_at: from.toISOString(), ends_at: to.toISOString()};
    const saved = draft.id ? await supabase!.from("schedule_trainings").update(row).eq("id", draft.id).select("id").single() : await supabase!.from("schedule_trainings").insert(row).select("id").single();
    if (saved.error) throw new Error(saved.error.message);
    const id = (saved.data as {id: string}).id;
    const before = draft.was;
    const gone = before.filter(uid => !invited.includes(uid));
    const added = invited.filter(uid => !before.includes(uid));
    if (gone.length) { const r = await supabase!.from("schedule_training_people").delete().eq("training_id", id).in("user_id", gone); if (r.error) throw new Error(r.error.message); }
    if (added.length) { const r = await supabase!.from("schedule_training_people").insert(added.map(user_id => ({training_id: id, user_id}))); if (r.error) throw new Error(r.error.message); }
    return draft.id ? "Training saved. Publish to tell the team." : "Training added. Publish to tell the team.";
  }); };
  const remove = () => void run(async () => {
    const r = await supabase!.from("schedule_trainings").delete().eq("id", draft.id!);
    if (r.error) throw new Error(r.error.message);
    return "Training deleted.";
  });
  return <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="training-title">
    <form className="panel sched-form" onSubmit={save}>
      <div className="mb-3 flex items-center">
        <h2 id="training-title" className="text-lg font-semibold">Team training</h2>
        <button type="button" className="ml-auto muted" aria-label="Close" onClick={() => setDraft(null)}><X size={18} /></button>
      </div>
      <Notice text={error} error />
      <fieldset disabled={busy}>
        <Field label="What it is"><input id="training-what" required maxLength={80} placeholder="Allergen training" value={draft.title} onChange={e => set({title: e.target.value})} /></Field>
        <div className="sched-when">
          <PillField label="Day" htmlFor="training-day" text={dayText(draft.day)} icon={<ChevronDown size={14} aria-hidden="true" />}>
            <select id="training-day" required value={draft.day} onChange={e => set({day: e.target.value})}>{[...new Set([...days.map(dayKey), draft.day])].sort().map(key => <option key={key} value={key}>{dayText(key)}</option>)}</select>
          </PillField>
          <TimeStepper label="Starts" value={draft.start} onChange={start => set({start})} />
          <TimeStepper label="Ends" value={draft.end} onChange={end => set({end})} />
        </div>
        <Field label="Where (optional)"><input id="training-where" maxLength={60} placeholder="Dining room" value={draft.place} onChange={e => set({place: e.target.value})} /></Field>
        <div className="sched-pillfield" role="group" aria-labelledby="training-who-label">
          <span id="training-who-label" className="sched-label">Who goes</span>
          <div className="category-tabs">{AUDIENCES.map(([key, label]) => <button key={key} type="button" aria-pressed={draft.audience === key} onClick={() => set({audience: key})}>{label}</button>)}</div>
          {draft.audience === "positions" && <div className="category-tabs" role="group" aria-label="Positions">{positions.filter(job => team.some(p => p.role.trim().toLowerCase() === job.toLowerCase())).map(job =>
            <button key={job} type="button" aria-pressed={draft.positions.includes(job)} onClick={() => set({positions: toggle(draft.positions, job)})}>{job}</button>)}</div>}
          {draft.audience === "people" && <div className="category-tabs" role="group" aria-label="People">{[...team].sort((a, b) => a.name.localeCompare(b.name)).map(p =>
            <button key={p.user_id} type="button" aria-pressed={draft.people.includes(p.user_id)} onClick={() => set({people: toggle(draft.people, p.user_id)})}>{p.name}</button>)}</div>}
          <p className="muted sched-hint">{invited.length === 1 ? "1 person. Paid hours: they count toward the week." : `${invited.length} people. Paid hours: they count toward the week.`}</p>
        </div>
        <Field label="Note (optional)"><textarea id="training-note" maxLength={300} rows={2} placeholder="Bring your allergen card." value={draft.note} onChange={e => set({note: e.target.value})} /></Field>
        {length > 12
          ? <p role="alert" className="notice bad text-xs">{`That's ${length} hours. Check AM and PM: a training can be at most 12 hours.`}</p>
          : <p className="muted text-xs">{`${length} ${length === 1 ? "hour" : "hours"}.`}</p>}
        <div className="sched-actions">
          <button className="btn" disabled={length > 12 || !invited.length || !draft.title.trim()}>{draft.id ? "Save changes" : "Add training"}</button>
          {draft.id && <button type="button" className="btn secondary" onClick={remove}>Delete training</button>}
        </div>
      </fieldset>
    </form>
  </div>;
}

// ── The gear: this restaurant's schedule settings ───────────────────────────────────────────────
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
function SettingsSheet({restaurantId, settings, positions, missing, onClose, onSaved}: {restaurantId: string; settings: ScheduleSettings; positions: string[]; missing: boolean; onClose: () => void; onSaved: (settings: ScheduleSettings) => void}) {
  const [form, setForm] = useState<ScheduleSettings>(settings);
  const [daily, setDaily] = useState(settings.overtime_daily !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(missing ? "Schedule settings need database update 044." : "");
  const setColor = (position: string, color: string | null) => setForm(current => {
    const colors = Object.fromEntries(Object.entries(current.position_colors).filter(([name]) => name.toLowerCase() !== position.toLowerCase()));
    return {...current, position_colors: color ? {...colors, [position]: color} : colors};
  });
  const setPreset = (index: number, change: Partial<ShiftPreset>) => setForm(current => ({...current, shift_presets: current.shift_presets.map((p, i) => i === index ? {...p, ...change} : p)}));
  const USUAL: Record<ShiftKind, {start: string; end: string}> = {opener: {start: "11:00", end: "17:00"}, mid: {start: "13:00", end: "21:00"}, closer: {start: "17:00", end: "23:00"}};
  const setKind = (kind: ShiftKind, hours: {start: string; end: string} | null) => setForm(current => {
    const next = {...current.shift_kind_hours};
    if (hours) next[kind] = hours; else delete next[kind];
    return {...current, shift_kind_hours: next};
  });
  // Services (078): a day moved from Lunch to Brunch (or back) says so under the days, until the next tap.
  const [moved, setMoved] = useState<{day: number; from: ServiceName; to: ServiceName} | null>(null);
  const tapDay = (name: ServiceName, day: number) => {
    const {services, movedFrom} = toggleDay(form.services!, name, day);
    setForm({...form, services});
    setMoved(movedFrom ? {day, from: movedFrom, to: name} : null);
  };
  const setService = (name: ServiceName, on: boolean) => {
    setMoved(null);
    setForm(current => {
      const all = current.services!, rule = all[name];
      // Turned back on with no days: its usual days, minus any the other daytime service already has.
      const other = name === "Lunch" ? all.Brunch : name === "Brunch" ? all.Lunch : null;
      const days = rule.days.length ? rule.days : STARTING_SERVICES[name].days.filter(d => !(other?.on && other.days.includes(d)));
      return {...current, services: {...all, [name]: {...rule, on, days}}};
    });
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    const presets = form.shift_presets.map(p => ({...p, name: p.name.trim()})).filter(p => p.name);
    if (new Set(presets.map(p => p.name.toLowerCase())).size !== presets.length) return setError("Give each quick shift a different name.");
    const row = {
      restaurant_id: restaurantId, week_start: form.week_start, position_colors: form.position_colors,
      overtime_weekly: form.overtime_weekly, overtime_daily: daily ? form.overtime_daily ?? 8 : null,
      shift_presets: presets, team_sees_all: form.team_sees_all, change_cutoff_hours: form.change_cutoff_hours,
      // Only sent when there is something to say, so the rest of the settings still save before database update 053.
      ...(Object.keys(form.shift_kind_hours).length || Object.keys(settings.shift_kind_hours).length ? {shift_kind_hours: form.shift_kind_hours} : {}),
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone || null,
      kitchen_positions: form.kitchen_positions,
      // Only sent once chosen, so the rest of the settings still save before database update 060.
      ...(form.server_positions || settings.server_positions ? {server_positions: form.server_positions} : {}),
      ...(form.sa_positions || settings.sa_positions ? {sa_positions: form.sa_positions} : {}),
      ...(form.dinner_starts !== null || settings.dinner_starts !== null ? {dinner_starts: form.dinner_starts} : {}),
      // Only sent once set, so the rest of the settings still save before database update 078.
      ...(form.services || settings.services ? {services: form.services && Object.fromEntries(SERVICE_NAMES.map(n => [n, {...form.services![n], on: form.services![n].on && form.services![n].days.length > 0}]))} : {}),
    };
    setBusy(true); setError("");
    const result = await supabase!.from("schedule_settings").upsert(row);
    setBusy(false);
    if (result.error) return setError(/server_positions|sa_positions/.test(result.error.message) ? "Choosing servers and S.A.s needs database update 060." : /services/.test(result.error.message) ? "Services need database update 078." : /dinner_starts/.test(result.error.message) ? "When dinner starts needs database update 063." : /shift_kind_hours/.test(result.error.message) ? "Shift types need database update 053." : /schedule_settings|PGRST205|42P01/.test(result.error.message) ? "Schedule settings need database update 044." : result.error.message);
    onSaved(readSettings({...row, staff_needs: settings.staff_needs}));
  }
  return <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <form className="panel sched-form sched-settings" onSubmit={save}>
      <div className="mb-3 flex items-center">
        <h2 id="settings-title" className="text-lg font-semibold">Schedule settings</h2>
        <button type="button" className="ml-auto muted" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <fieldset disabled={busy}>
        <Field label="The week starts on"><select id="settings-week" value={form.week_start} onChange={e => setForm({...form, week_start: Number(e.target.value)})}>
          {WEEK_ORDER.map(d => <option key={d} value={d}>{WEEKDAYS[d]}</option>)}
        </select></Field>
        <p className="muted -mt-2 mb-5 text-xs">{`Weeks run ${WEEKDAYS[form.week_start]} to ${WEEKDAYS[(form.week_start + 6) % 7]}: the grid, Copy last week, publishing and weekly overtime all follow it.`}</p>

        <fieldset className="mb-5">
          <legend className="mb-1 flex w-full items-center text-sm font-semibold">Position colours
            <button type="button" className="ml-auto text-xs underline" onClick={() => setForm({...form, position_colors: Object.fromEntries(positions.map(name => [name, colorFor(name, form.position_colors) ?? colorFor(name, SUGGESTED_COLORS)]).filter(([, c]) => c))})}>Use suggested colours</button>
          </legend>
          <p className="muted mb-2 text-xs">A shift takes the colour of its position, so someone who bartends on Friday shows red that day.</p>
          {positions.map(name => { const current = colorFor(name, form.position_colors); return <div key={name} className="set-row">
            <b>{name}</b>
            <span className="set-swatches" role="radiogroup" aria-label={`Colour for ${name}`}>
              <button type="button" role="radio" aria-checked={!current} className="swatch none" title="No colour" aria-label="No colour" onClick={() => setColor(name, null)} />
              {Object.entries(PALETTE).map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={current === key} className={`swatch pos-${key}`} title={label} aria-label={label} onClick={() => setColor(name, key)} />)}
            </span>
          </div>; })}
        </fieldset>

        <fieldset className="mb-5">
          <legend className="mb-1 block text-sm font-semibold">Kitchen positions</legend>
          <p className="muted mb-2 text-xs">The head chef or sous chef builds these (Schedule: kitchen); everything else is front of house (Schedule: front of house). Team access builds both.</p>
          <div className="word-chips">{positions.map(name => { const on = isKitchen(name, form); return <button key={name} type="button" className="word-chip" aria-pressed={on}
            onClick={() => { const list = form.kitchen_positions ?? KITCHEN_POSITIONS; setForm({...form, kitchen_positions: on ? list.filter(k => k.trim().toLowerCase() !== name.trim().toLowerCase()) : [...list, name]}); }}>{name}</button>; })}</div>
        </fieldset>

        <fieldset className="mb-5">
          <legend className="mb-1 block text-sm font-semibold">Servers and S.A.s</legend>
          <p className="muted mb-2 text-xs">Who shows as a server and who as an S.A. on Side work and Sections. Pick your own positions; a position is one or the other.</p>
          {([["server", "Servers", "server_positions"], ["sa", "S.A.s", "sa_positions"]] as const).map(([role, label, key]) => <div key={role} className="mb-3">
            <p className="mb-1 text-xs font-semibold">{label}</p>
            <div className="word-chips">{positions.filter(name => !isKitchen(name, form)).map(name => { const on = roleOf(name, form) === role; return <button key={name} type="button" className="word-chip" aria-pressed={on}
              onClick={() => {
                // Save both lists as they look now, so changing one never silently changes the other.
                const current = (r: "server" | "sa") => positions.filter(p => roleOf(p, form) === r);
                const other = role === "server" ? "sa" : "server", otherKey = role === "server" ? "sa_positions" : "server_positions";
                const mine = on ? current(role).filter(p => p.trim().toLowerCase() !== name.trim().toLowerCase()) : [...current(role), name];
                const theirs = current(other).filter(p => on || p.trim().toLowerCase() !== name.trim().toLowerCase());
                setForm({...form, [key]: mine, [otherKey]: theirs});
              }}>{name}</button>; })}</div>
          </div>)}
        </fieldset>

        <fieldset className="mb-5 svc-set">
          <legend className="mb-1 block text-sm font-semibold">Services</legend>
          <p className="muted mb-2 text-xs">The meals you serve and when they open. The dashboard, Tonight, Side work and Sections follow these.</p>
          {!form.services ? <>
            <Field label="Dinner starts at"><select id="settings-dinner" value={form.dinner_starts ?? 16} onChange={e => setForm({...form, dinner_starts: Number(e.target.value)})}>
              {Array.from({length: 10}, (_, i) => i + 12).map(h => <option key={h} value={h}>{new Date(2026, 0, 1, h).toLocaleTimeString(undefined, {hour: "numeric"})}</option>)}
            </select></Field>
            <p className="muted -mt-2 mb-3 text-xs">Until you set your services: Lunch on weekdays, Brunch on weekends, and Dinner from this hour.</p>
            <button type="button" className="btn secondary" onClick={() => setForm({...form, services: STARTING_SERVICES})}><Plus size={15} />Set your services</button>
          </> : <>
            {SERVICE_NAMES.map(name => { const rule = form.services![name]; return <div key={name} className={`svc-card${rule.on ? "" : " off"}`}>
              <div className="svc-head">
                <span><b>{name}</b><small>{rule.on ? `${daysWords(rule.days)} · opens ${clockOf(minutesOf(rule.opens))}` : "Not served"}</small></span>
                <button type="button" role="switch" aria-checked={rule.on} aria-label={name} className="ev-switch" onClick={() => setService(name, !rule.on)}><i aria-hidden="true" /></button>
              </div>
              {rule.on && <>
                <div className="svc-days" role="group" aria-label={name}>{[1, 2, 3, 4, 5, 6, 0].map(d => <button key={d} type="button" className="word-chip" aria-pressed={rule.days.includes(d)} onClick={() => tapDay(name, d)}>{SHORT_DAYS[d]}</button>)}</div>
                {moved?.to === name && <p className="svc-moved">{`${WEEKDAYS[moved.day]} moved from ${moved.from} to ${name}. A day has one daytime service.`}</p>}
                <label className="set-inline svc-time"><span>Opens at</span><TimePill label={`${name} opens at`} value={rule.opens} onChange={opens => setForm(f => ({...f, services: {...f.services!, [name]: {...f.services![name], opens}}}))} /></label>
              </>}
            </div>; })}
            <div className="svc-week">
              <p className="text-sm font-semibold">Your week</p>
              {weekLines(form.services).map(({day, items}) => <div key={day} className="svc-week-row"><b>{SHORT_DAYS[day]}</b><span>{items.length ? items.map(i => <span key={i.name} className={`svc-pill${i.name === "Dinner" ? " dinner" : ""}`}>{`${i.name} ${clockOf(minutesOf(i.opens))}`}</span>) : <span className="muted">Closed</span>}</span></div>)}
              {splitTimes(form.services).map(({minutes, days}) => { const brunch = days.every(d => form.services!.Brunch.on && form.services!.Brunch.days.includes(d)), lunch = days.every(d => form.services!.Lunch.on && form.services!.Lunch.days.includes(d));
                return <p key={minutes} className="muted mt-2 text-xs">{`${daysWords(days)}: shifts that start before ${clockOf(minutes)} are ${brunch ? "Brunch" : lunch ? "Lunch" : "Lunch or Brunch"}; after that, Dinner.`}</p>; })}
              {splitTimes(form.services).length > 0 && <p className="muted mt-1 text-xs">That's halfway between the two openings.</p>}
            </div>
          </>}
        </fieldset>

        <fieldset className="mb-5">
          <legend className="mb-2 block text-sm font-semibold">Overtime</legend>
          <div className="set-inline"><span>After</span><input id="settings-weekly" aria-label="Weekly overtime hours" type="number" min={1} max={100} step={0.5} required value={form.overtime_weekly} onChange={e => setForm({...form, overtime_weekly: Number(e.target.value)})} /><span>hours a week</span></div>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={daily} onChange={e => {setDaily(e.target.checked);if (e.target.checked && form.overtime_daily === null) setForm({...form, overtime_daily: 8});}} />Also count overtime by the day</label>
          {daily && <div className="set-inline mt-2"><span>After</span><input id="settings-daily" aria-label="Daily overtime hours" type="number" min={1} max={24} step={0.5} required value={form.overtime_daily ?? 8} onChange={e => setForm({...form, overtime_daily: Number(e.target.value)})} /><span>hours in a day</span></div>}
        </fieldset>

        {SHIFT_TYPES_READY && <fieldset className="mb-5">
          <legend className="mb-1 block text-sm font-semibold">Shift types</legend>
          <p className="muted mb-2 text-xs">Tag a shift Opener, Mid or Closer. Give each its usual hours and tapping it in the shift pop-up fills them in.</p>
          {SHIFT_KINDS.map(kind => { const hours = form.shift_kind_hours[kind]; return <div key={kind} className="set-preset set-kind">
            <b>{KIND_LABEL[kind]}</b>
            {hours ? <>
              <TimePill label={`${KIND_LABEL[kind]} starts`} value={hours.start} onChange={start => setKind(kind, {...hours, start})} />
              <TimePill label={`${KIND_LABEL[kind]} ends`} value={hours.end} onChange={end => setKind(kind, {...hours, end})} />
              <button type="button" className="muted" aria-label={`Remove the hours of ${KIND_LABEL[kind]}`} onClick={() => setKind(kind, null)}><X size={16} /></button>
            </> : <button type="button" className="btn secondary set-kind-add" onClick={() => setKind(kind, USUAL[kind])}><Plus size={15} />Set usual hours</button>}
          </div>; })}
        </fieldset>}

        <fieldset className="mb-5">
          <legend className="mb-1 block text-sm font-semibold">Quick shifts</legend>
          <p className="muted mb-2 text-xs">Offered when you add a shift. The first one is what a new shift starts with.</p>
          {form.shift_presets.map((preset, i) => <div key={i} className="set-preset">
            <input aria-label="Quick shift name" maxLength={30} placeholder="Dinner" value={preset.name} onChange={e => setPreset(i, {name: e.target.value})} />
            <TimePill label="Starts" value={preset.start} onChange={start => setPreset(i, {start})} />
            <TimePill label="Ends" value={preset.end} onChange={end => setPreset(i, {end})} />
            <button type="button" className="muted" aria-label={`Remove quick shift ${preset.name}`.trim()} onClick={() => setForm({...form, shift_presets: form.shift_presets.filter((_, j) => j !== i)})}><X size={16} /></button>
          </div>)}
          {form.shift_presets.length < 12 && <button type="button" className="btn secondary mt-1" onClick={() => setForm({...form, shift_presets: [...form.shift_presets, {name: "", start: "17:00", end: "23:00"}]})}><Plus size={15} />Add a quick shift</button>}
        </fieldset>

        <fieldset className="mb-5">
          <legend className="mb-2 block text-sm font-semibold">Shift changes</legend>
          <div className="set-inline"><span>Close</span><input id="settings-cutoff" aria-label="Hours before the shift" type="number" min={0} max={336} step={1} required value={form.change_cutoff_hours} onChange={e => setForm({...form, change_cutoff_hours: Math.max(0, Math.round(Number(e.target.value)))})} /><span>hours before the shift</span></div>
          <p className="muted mt-2 text-xs">Releasing, offering and swapping stop then; after that it's a conversation with the manager. 0 keeps them open until the shift starts. A manager always approves, and a released shift only goes to someone in the same position.</p>
        </fieldset>

        <fieldset className="mb-5">
          <legend className="mb-2 block text-sm font-semibold">What the team sees</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="team-sees" checked={form.team_sees_all} onChange={() => setForm({...form, team_sees_all: true})} />Everyone's published shifts</label>
          <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="team-sees" checked={!form.team_sees_all} onChange={() => setForm({...form, team_sees_all: false})} />Only their own shifts</label>
        </fieldset>

        {error && <p role="alert" className="verdict-bad mb-3 text-sm">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className="btn">Save settings</button>
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        </div>
      </fieldset>
    </form>
  </div>;
}

// "4:30p–10:30p" in a narrow day: the end time drops to the next line instead of being cut off.
function Hours({shift}: {shift: Pick<Shift, "starts_at" | "ends_at">}) {
  const [from, to] = shiftLabel(shift).split("–");
  return <>{from}–<wbr />{to}</>;
}

// The cell under the pointer while dragging: the ghost card ignores the pointer, so this finds the grid.
function cellAt(x: number, y: number) {
  return (document.elementFromPoint(x, y)?.closest("[data-cell]") as HTMLElement | null)?.dataset.cell ?? null;
}

// ── My shifts, and changing them ────────────────────────────────────────────────────────────────
const KIND_TEXT = {release: "Released", offer: "Offered", swap: "Swap"} as const;
const STATUS_WORDS = {
  open: "Waiting for someone in the same area", asked: "Waiting for their answer", pending: "Waiting for the manager",
  approved: "Approved", denied: "Not approved", declined: "They said no", cancelled: "Cancelled",
} as const;

// A request on one of your shifts, in plain words: short for the row, longer for the ••• sheet (Gaby, Dec 16).
function changeShort(c: ShiftChange, me: string) {
  const other = c.requested_by === me ? c.taker_name || "them" : c.requester_name || "Someone";
  if (c.status === "pending") return "Waiting for your manager";
  if (c.requested_by !== me) return c.kind === "swap" ? `${other} asked to swap` : `${other} asked you to cover`;
  if (c.kind === "release") return "Released · waiting for someone to take it";
  return c.kind === "swap" ? `Swap asked · waiting for ${other}` : `Asked ${other} to cover · waiting for an answer`;
}
function changeLong(c: ShiftChange, me: string) {
  const next = c.status === "pending" ? "Waiting for your manager to approve it." : c.status === "open" ? "Once someone takes it, your manager approves." : "Waiting for an answer, then your manager.";
  if (c.requested_by !== me) return `${c.requester_name || "Someone"} asked you about this shift. Answer it under Waiting for you.`;
  if (c.kind === "release") return `You released this shift for anyone working as ${c.shift_position}. ${next}`;
  if (c.kind === "offer") return `You asked ${c.taker_name || "them"} to cover this shift. ${next}`;
  const theirs = c.swap_starts && c.swap_ends ? when(c.swap_starts, c.swap_ends) : "their shift";
  return `Swap asked: you'd work ${c.taker_name || "their"}'s ${theirs}; ${c.taker_name || "they"} would work this one. ${next}`;
}

// One change, the same way everywhere: what, when, who, and where it stands.
// The date first, in a small calendar tile like My shifts, then who and what, and the state in colour
// (mockup docs/mockups/horario-mejoras.html): waiting is cobalt, approved green, not approved red.
const STATUS_TONE: Record<ShiftChange["status"], string> = {open: "wait", asked: "wait", pending: "wait", approved: "ok", denied: "no", declined: "no", cancelled: "off"};
function DateTile({iso, month}: {iso: string; month?: boolean}) {
  const day = new Date(iso);
  return <span className="sched-tile" aria-hidden="true"><small>{month ? day.toLocaleDateString("en-US", {month: "short"}) : day.toLocaleDateString("en-US", {weekday: "short"})}</small><b>{day.getDate()}</b></span>;
}
function ChangeCard({change, children}: {change: ShiftChange; children?: React.ReactNode}) {
  const who = change.requester_name || "Team member";
  const title = change.kind === "release" ? `${who} released a shift` : change.kind === "swap" ? `${who} ⇄ ${change.taker_name || "Team member"}` : `${who} → ${change.taker_name || "Team member"}`;
  return <li className={`panel sched-change-card ${change.status}`}>
    <DateTile iso={change.shift_starts} />
    <span className="sched-change-body">
      <b className="sched-change-title">{title}</b>
      <span className="sched-change-when">{`${KIND_TEXT[change.kind]} · ${shiftLabel({starts_at: change.shift_starts, ends_at: change.shift_ends})} · ${change.shift_position}`}</span>
      {change.kind === "swap" && change.swap_starts && change.swap_ends && <span className="sched-change-when"><ArrowLeftRight size={12} aria-hidden="true" className="mr-1 inline" />{`${when(change.swap_starts, change.swap_ends)} · ${change.swap_position}`}</span>}
      {change.note && <span className="sched-change-note">{`“${change.note}”`}</span>}
      <span className="sched-change-tags">
        <span className={`sched-status ${STATUS_TONE[change.status]}`}>{change.status === "approved" ? <Check size={12} aria-hidden="true" /> : change.status === "denied" || change.status === "declined" ? <X size={12} aria-hidden="true" /> : null}{STATUS_WORDS[change.status]}</span>
        {change.other_area && <span className="sched-status off">Other area</span>}
      </span>
      {isLive(change) && change.taker_overtime && change.taker_name !== undefined && <small className="sched-overtime"><AlertTriangle size={12} aria-hidden="true" />{`If approved, ${change.taker_name || "they"} will have ${formatHours(Number(change.taker_hours))} that week: overtime`}</small>}
      {isLive(change) && change.requester_overtime && <small className="sched-overtime"><AlertTriangle size={12} aria-hidden="true" />{`If approved, ${change.requester_name || "they"} will have ${formatHours(Number(change.requester_hours))} that week: overtime`}</small>}
      {children && <span className="sched-change-acts">{children}</span>}
    </span>
  </li>;
}

type Removed = {id: string; position: string; starts_at: string; ends_at: string; removed_by: string | null};
function MyShifts({restaurantId, userId, settings, changes, reloadChanges, setMessage, onOpenChat, open, reloadOpen, canManage}: {open: OpenShift[]; reloadOpen: () => Promise<void>; canManage: boolean; restaurantId: string; userId: string; settings: ScheduleSettings; changes: ShiftChange[]; reloadChanges: () => Promise<void>; setMessage: (text: string) => void; onOpenChat?: () => void}) {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [changingShift, setChangingShift] = useState<Shift | null>(null);
  const [myTrainings, setMyTrainings] = useState<TeamTraining[]>([]);
  const [removed, setRemoved] = useState<Removed[]>([]);
  const seenKey = `heat-sched-removed:${userId}`;
  const [seenRemoved, setSeenRemoved] = useState<string[]>([]);
  useEffect(() => { try { setSeenRemoved(JSON.parse(localStorage.getItem(seenKey) ?? "[]") as string[]); } catch { setSeenRemoved([]); } }, [seenKey]);
  const okRemoved = (id: string) => { const next = [...seenRemoved, id].slice(-50); setSeenRemoved(next); try { localStorage.setItem(seenKey, JSON.stringify(next)); } catch {} };
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const loadShifts = useCallback(async () => {
    const from = new Date(); from.setHours(0, 0, 0, 0);
    const {data} = await supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("published", true)
      .gte("starts_at", from.toISOString()).lt("starts_at", addDays(from, 28).toISOString()).order("starts_at");
    const now = withChanging((data ?? []) as Shift[], await changingShifts(supabase!, restaurantId, from, addDays(from, 28), userId));
    setShifts(now);
    // Shifts taken off the schedule lately (100). Days off they asked for aren't news, and neither is a shift that came back.
    const [gone, off] = await Promise.all([
      supabase!.from("schedule_removals").select("id,position,starts_at,ends_at,removed_by").eq("restaurant_id", restaurantId).eq("user_id", userId)
        .gt("ends_at", new Date().toISOString()).gte("removed_at", addDays(new Date(), -7).toISOString()).order("starts_at"),
      supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("status", "approved").gte("ends_on", dayKey(from)),
    ]);
    setRemoved(gone.error || !Array.isArray(gone.data) ? [] : (gone.data as Removed[]).filter(r => r.removed_by !== userId && !approvedOffOn(userId, dayKey(new Date(r.starts_at)), (off.data ?? []) as TimeOff[]) && !now.some(s => s.starts_at === r.starts_at)));
    // Published team trainings I'm invited to (090).
    const mine = await supabase!.from("schedule_trainings").select("*, schedule_training_people!inner(user_id)").eq("restaurant_id", restaurantId).eq("published", true)
      .eq("schedule_training_people.user_id", userId).gte("starts_at", from.toISOString()).lt("starts_at", addDays(from, 28).toISOString()).order("starts_at");
    setMyTrainings(mine.error ? [] : readTrainings(mine.data as TrainingRow[]));
  }, [restaurantId, userId]);
  useEffect(() => { void loadShifts(); }, [loadShifts]);
  async function act(id: string, call: PromiseLike<{error: {message: string} | null}>, done: string, event?: PushEvent) {
    setBusy(id); setError("");
    const {error} = await call;
    setBusy("");
    if (error) return setError(changeError(error.message));
    if (event) notify(event, id);
    setMessage(done);
    await Promise.all([reloadChanges(), loadShifts()]);
  }

  const want = async (shift: OpenShift, yes: boolean) => {
    setBusy(shift.id); setError("");
    const {error} = await supabase!.rpc("ask_open_shift", {open_shift: shift.id, want: yes});
    setBusy("");
    if (error) setError(needs100(error.message));
    else { if (yes) notify("open_shift_wanted", shift.id); setMessage(yes ? "Asked. Your manager decides." : "Request cancelled."); }
    await reloadOpen();
  };
  // A manager's list holds every position: here only the ones they work themselves.
  const openForMe = canManage ? open.filter(o => o.mine || (shifts ?? []).some(s => s.position.trim().toLowerCase() === o.position.trim().toLowerCase())) : open;
  const forMe = changes.filter(c => c.status === "asked" && c.taker_id === userId);
  const upForGrabs = changes.filter(c => c.status === "open" && c.requested_by !== userId);
  const mine = changes.filter(c => c.requested_by === userId || (c.taker_id === userId && c.status !== "asked"));
  // Requests still going stay at the top; finished ones (cancelled, not approved…) fold away at the bottom (Gaby, Dec 16).
  const liveMine = mine.filter(isLive);
  const pastMine = mine.filter(c => !isLive(c));
  const liveOn = (shift: Shift) => changes.find(c => isLive(c) && (c.shift_id === shift.id || c.swap_shift_id === shift.id));
  if (!shifts) return <p className="muted" role="status">Loading your shifts…</p>;
  const weeks: {key: number; label: string; shifts: Shift[]; trainings: TeamTraining[]}[] = [];
  const weekOf = (startsAt: string) => {
    const key = weekStart(new Date(startsAt), settings.week_start).getTime();
    let week = weeks.find(w => w.key === key);
    if (!week) {
      // Named by their dates: Osaka's schedule week starts on Thursday, so "Next week" could mean tomorrow.
      week = {key, label: `${dayHeading(new Date(key))} – ${dayHeading(addDays(new Date(key), 6))}`, shifts: [], trainings: []};
      weeks.push(week);
    }
    return week;
  };
  for (const shift of shifts) weekOf(shift.starts_at).shifts.push(shift);
  for (const training of myTrainings) weekOf(training.starts_at).trainings.push(training);
  weeks.sort((a, b) => a.key - b.key);

  return <div>
    <Notice text={error} error />
    {removed.filter(r => !seenRemoved.includes(r.id)).map(r => <div key={r.id} className="panel ms-gone" role="status">
      <span><b>Your shift was removed</b><small>{`${when(r.starts_at, r.ends_at)} · ${r.position}`}</small><small>Ask your manager if you have questions.</small></span>
      <button type="button" className="btn secondary" onClick={() => okRemoved(r.id)}>OK</button>
    </div>)}
    {forMe.length > 0 && <section className="mb-6">
      <p className="eyebrow muted mb-2">Waiting for you</p>
      <ul className="space-y-2">{forMe.map(c => <ChangeCard key={c.id} change={c}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("answer_shift_change", {change: c.id, accept: true}), "Done. Your manager approves it next.", "shift_change_pending")}>{c.kind === "swap" ? "Swap" : "I'll cover it"}</button>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("answer_shift_change", {change: c.id, accept: false}), "You said no.", "shift_change_declined")}>No</button>
      </ChangeCard>)}</ul>
    </section>}
    <OpenForMe open={openForMe} busy={!!busy} onWant={(shift, yes) => void want(shift, yes)} />
    {upForGrabs.length > 0 && <section className="mb-6">
      <p className="eyebrow muted mb-2">Up for grabs in your area</p>
      <ul className="space-y-2">{upForGrabs.map(c => <ChangeCard key={c.id} change={c}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("take_released_shift", {change: c.id}), "It's yours once your manager approves.", "shift_change_pending")}>Take it</button>
      </ChangeCard>)}</ul>
    </section>}
    {liveMine.length > 0 && <section className="mb-6">
      <p className="eyebrow muted mb-2">Your changes</p>
      <ul className="space-y-2">{liveMine.map(c => <ChangeCard key={c.id} change={c}>
        {c.requested_by === userId && isLive(c) && <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("cancel_shift_change", {change: c.id}), "Request cancelled. The shift is still yours.")}>Cancel</button>}
      </ChangeCard>)}</ul>
    </section>}

    {!shifts.length && !myTrainings.length ? <p className="panel p-5 muted">No shifts in the next four weeks yet. Your manager publishes the schedule here.</p> : <>
      {/* One white list per week, like a calendar (Gaby, Dec 16): day, time and role, and a small ••• for
          changes. Today is highlighted; shifts too close to change get one line under the list. */}
      {weeks.map(week => <section key={week.key} className="ms-week">
        <p className="ms-week-head"><b>{week.label}</b><span>{`${week.shifts.length === 1 ? "1 shift" : `${week.shifts.length} shifts`}${week.trainings.length ? ` · ${week.trainings.length === 1 ? "1 training" : `${week.trainings.length} trainings`}` : ""} · ${formatHours(week.shifts.reduce((sum, s) => sum + countedHours(s), 0) + week.trainings.reduce((sum, t) => sum + trainingExtraHours(t, week.shifts), 0))}`}</span></p>
        <ul className="ms-list">{[...week.shifts.map(shift => ({at: shift.starts_at, shift})), ...week.trainings.map(training => ({at: training.starts_at, training}))].sort((a, b) => a.at.localeCompare(b.at)).map(item => {
          if ("training" in item) {
            const t = item.training;
            const start = new Date(t.starts_at);
            const today = start.toDateString() === new Date().toDateString();
            return <li key={t.id} className={`ms-row ms-trn${today ? " ms-now" : ""}`}>
              <span className="ms-day" aria-label={dayHeading(start)}><small>{start.toLocaleDateString("en-US", {weekday: "short"})}</small><b>{start.getDate()}</b></span>
              <span className="ms-info">
                <b>{`${shiftLabel(t)} · ${formatHours(shiftHours(t))}`}</b>
                <small>{`Training · ${t.title}${t.place ? ` · ${t.place}` : ""}`}</small>
                {t.note && <small>{t.note}</small>}
              </span>
              {today && <span className="ms-today">Today</span>}
            </li>;
          }
          const shift = item.shift;
          const live = liveOn(shift);
          const open = changeWindowOpen(shift.starts_at, settings.change_cutoff_hours);
          const start = new Date(shift.starts_at);
          const today = start.toDateString() === new Date().toDateString();
          const ahead = Date.parse(shift.starts_at) > Date.now();
          return <li key={shift.id} className={`ms-row${today ? " ms-now" : ""}`}>
            <span className="ms-day" aria-label={dayHeading(start)}><small>{start.toLocaleDateString("en-US", {weekday: "short"})}</small><b>{start.getDate()}</b></span>
            <span className="ms-info">
              <b>{`${shiftLabel(shift)} · ${formatHours(shiftHours(shift))}`}</b>
              <small>{shift.position}{kindOf(shift.shift_kind) ? ` · ${KIND_LABEL[kindOf(shift.shift_kind)!]}` : ""}{!shift.changing && !live && !open && ahead ? " · Too soon to change here" : ""}</small>
              {shift.changing && <ChangingNote />}
              {shift.on_call && <OnCallNote shift={shift} />}
              {live && <small className="sched-change ms-status"><ArrowLeftRight size={12} aria-hidden="true" />{changeShort(live, userId)}</small>}
            </span>
            {today && <span className="ms-today">Today</span>}
            {ahead && !shift.changing && <button type="button" className="ms-more" aria-label={`Change your shift on ${dayHeading(start)}`} onClick={() => setChangingShift(shift)}><Ellipsis size={16} aria-hidden="true" /></button>}
          </li>;
        })}</ul>
      </section>)}
      {pastMine.length > 0 && <details className="panel team-fold ms-past"><summary>{`Past changes · ${pastMine.length}`}</summary><div className="team-fold-body">
        <ul className="space-y-2">{pastMine.map(c => <ChangeCard key={c.id} change={c} />)}</ul>
      </div></details>}
    </>}

    {changingShift && <ChangeSheet shift={changingShift} live={liveOn(changingShift)} userId={userId} tooSoon={!changeWindowOpen(changingShift.starts_at, settings.change_cutoff_hours)}
      onOpenChat={onOpenChat} busy={!!busy} onClose={() => setChangingShift(null)}
      onCancel={async change => {setChangingShift(null); await act(change.id, supabase!.rpc("cancel_shift_change", {change: change.id}), "Request cancelled. The shift is still yours.");}}
      onDone={async (message, id, event) => {
      setChangingShift(null); notify(event, id); setMessage(message); await Promise.all([reloadChanges(), loadShifts()]);
    }} />}
  </div>;
}

// "Gabriela Ruiz" → "GR"; "Nina" → "NI".
const initialsOf = (name: string) => { const parts = name.trim().split(/\s+/).filter(Boolean); return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase(); };
const plainName = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
type Person2 = {user_id: string; name: string; role: string; same_area: boolean; busy: boolean; hours?: number | string; overtime?: boolean};
type SwapChoice = {shift_id: string; user_id: string; name: string; role: string; shift_position: string; starts_at: string; ends_at: string; same_area: boolean; hours?: number | string; overtime?: boolean};
// "· 42h that week · Overtime": what taking the shift does to someone's week, when the database says.
const weekNote = (hours?: number | string, overtime?: boolean) => hours === undefined || hours === null ? "" : ` · ${formatHours(Number(hours))} that week${overtime ? " · Overtime" : ""}`;

// "Can't make it?": release to the area, give it to someone, or swap. Same area first; the rest of
// the team appears only when asked for, and the manager sees that it crosses areas.
function ChangeSheet({shift, live, userId, tooSoon, busy: outerBusy, onOpenChat, onCancel, onClose, onDone}: {shift: Shift; live?: ShiftChange; userId: string; tooSoon: boolean; busy: boolean; onOpenChat?: () => void; onCancel: (change: ShiftChange) => Promise<void>; onClose: () => void; onDone: (message: string, id: string, event: PushEvent) => Promise<void>}) {
  // Two steps (Gaby, Dec 16): first pick what you need, each choice saying what it means; then the details.
  const [kind, setKind] = useState<"offer" | "swap" | "release" | null>(null);
  const [people, setPeople] = useState<Person2[] | null>(null);
  const [choices, setChoices] = useState<SwapChoice[] | null>(null);
  const [others, setOthers] = useState(false);
  const [pick, setPick] = useState("");
  // In a swap, someone free at that time can just work it (Diego, Dec 18): it goes as a cover, nothing owed back.
  const [cover, setCover] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (live || tooSoon) return;
    void Promise.all([
      supabase!.rpc("shift_change_people", {shift: shift.id}),
      supabase!.rpc("shift_swap_choices", {shift: shift.id}),
    ]).then(([who, swaps]) => {
      if (who.error) setError(changeError(who.error.message));
      setPeople((who.data ?? []) as Person2[]);
      setChoices((swaps.data ?? []) as SwapChoice[]);
    });
  }, [shift.id, live, tooSoon]);
  // Search by name (accents don't matter). While searching, people from other areas show too, marked.
  const [query, setQuery] = useState("");
  const q = plainName(query.trim());
  const matches = (name: string) => !q || plainName(name).includes(q);
  const visiblePeople = (people ?? []).filter(p => (others || q || p.same_area) && matches(p.name));
  // The swap, step 1: one row per teammate with shifts to trade; step 2 is their week (Diego, Dec 18).
  const [swapWith, setSwapWith] = useState("");
  const [week, setWeek] = useState<Date | null>(null);
  const swapPeople = [...(choices ?? []).reduce((all, c) => {
    const start = weekStart(new Date(c.starts_at)).getTime();
    const had = all.get(c.user_id);
    all.set(c.user_id, had ? {...had, count: had.count + 1, same_area: had.same_area || c.same_area, firstWeek: Math.min(had.firstWeek, start), lastWeek: Math.max(had.lastWeek, start)}
      : {user_id: c.user_id, name: c.name, role: c.role, same_area: c.same_area, count: 1, firstWeek: start, lastWeek: start});
    return all;
  }, new Map<string, {user_id: string; name: string; role: string; same_area: boolean; count: number; firstWeek: number; lastWeek: number}>()).values()]
    .sort((a, b) => Number(b.same_area) - Number(a.same_area) || a.name.localeCompare(b.name));
  const visibleSwapPeople = swapPeople.filter(p => (others || q || p.same_area) && matches(p.name));
  const swapPerson = swapPeople.find(p => p.user_id === swapWith);
  const theirShifts = (choices ?? []).filter(c => c.user_id === swapWith);
  const freePeople = (people ?? []).filter(p => !p.busy && (others || q || p.same_area) && matches(p.name));
  const coverPerson = kind === "swap" && cover ? (people ?? []).find(p => p.user_id === cover) : undefined;
  const hiddenCount = kind === "offer" ? (people ?? []).filter(p => !p.same_area).length : kind === "swap" ? swapPeople.filter(p => !p.same_area).length + (people ?? []).filter(p => !p.busy && !p.same_area).length : 0;
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!kind) return;
    if (kind !== "release" && !pick && !coverPerson) return setError(kind === "offer" ? "Choose who covers it." : "Choose who works it, or the shift to swap for.");
    setBusy(true); setError("");
    const result = kind === "release" ? await supabase!.rpc("release_shift", {shift: shift.id, note})
      : kind === "offer" ? await supabase!.rpc("offer_shift", {shift: shift.id, to_user: pick, note})
      : coverPerson ? await supabase!.rpc("offer_shift", {shift: shift.id, to_user: coverPerson.user_id, note})
      : await supabase!.rpc("swap_shift", {shift: shift.id, their_shift: pick, note});
    setBusy(false);
    if (result.error) return setError(changeError(result.error.message));
    await onDone(kind === "release" ? "Released. Someone in your area can take it; your manager approves." : "Sent. They answer, then your manager approves.",
      result.data as string, kind === "release" ? "shift_released" : "shift_offered");
  }
  const pickedSwap = kind === "swap" ? (choices ?? []).find(c => c.shift_id === pick) : undefined;
  const pickedName = kind === "offer" ? (people ?? []).find(p => p.user_id === pick)?.name : coverPerson ? coverPerson.name : kind === "swap" ? (choices ?? []).find(c => c.shift_id === pick)?.name : undefined;
  const titles = {offer: "Ask someone to cover", swap: "Swap with someone", release: "Release it"} as const;
  const sub = `${dayHeading(new Date(shift.starts_at))} · ${shiftLabel(shift)} · ${shift.position}`;
  return <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="change-title">
    <form className="panel sched-form ms-sheet" onSubmit={send}>
      <div className="ms-sheet-head">
        <span className="min-w-0 flex-1">
          {kind && <button type="button" className="ms-back" onClick={() => {setKind(null);setPick("");setCover("");setError("");setOthers(false);setQuery("");setSwapWith("");}}><ChevronLeft size={14} aria-hidden="true" />Back</button>}
          <h2 id="change-title">{kind ? titles[kind] : `${dayHeading(new Date(shift.starts_at))} · ${shiftLabel(shift)}`}</h2>
          <small>{kind ? sub : shift.position}</small>
        </span>
        <button type="button" className="ms-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      {live ? <>
        <p className="ms-box">{changeLong(live, userId)}</p>
        <div className="ms-buttons">
          {live.requested_by === userId && <button type="button" className="btn secondary ms-danger" disabled={outerBusy} onClick={() => void onCancel(live)}>Cancel the request</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
        </div>
        <p className="muted ms-hint">Until your manager approves, the shift is still yours.</p>
      </> : tooSoon ? <>
        <p className="ms-box">This shift starts too soon to change it in the app. Message your manager to sort it out.</p>
        <div className="ms-buttons">
          {onOpenChat && <button type="button" className="btn" onClick={() => {onClose(); onOpenChat();}}>Message a manager</button>}
          <button type="button" className="btn secondary" onClick={onClose}>Close</button>
        </div>
      </> : !kind ? <>
        <ul className="ms-actions">
          {([["offer", UserRound, "They take the shift; you're off."], ["swap", ArrowLeftRight, "You trade shifts with a teammate."], ["release", Hand, `Anyone working as ${shift.position} can pick it up.`]] as const).map(([key, Icon, text]) => <li key={key}>
            <button type="button" onClick={() => {setKind(key);setPick("");setError("");}}>
              <span className="ms-ic" aria-hidden="true"><Icon size={16} /></span>
              <span className="min-w-0 flex-1"><b>{titles[key]}</b><small>{text}</small></span>
              <ChevronRight size={16} aria-hidden="true" className="ms-chev" />
            </button>
          </li>)}
        </ul>
        <p className="muted ms-hint">Until your manager approves, the shift is still yours.</p>
      </> : <fieldset disabled={busy}>
        {kind === "release" && <p className="ms-text">{`Anyone working as ${shift.position} can take it. It stays yours until someone does and your manager approves.`}</p>}
        {kind !== "release" && (!people || !choices ? <p className="muted ms-text" role="status">Loading your team…</p> : <>
          {kind === "swap" && swapPerson ? <>
            {/* The swap, step 2: the teammate's week, to pick the shift you take (mockup docs/mockups/horario-chat-mejoras.html). */}
            <button type="button" className="ms-link" onClick={() => {setSwapWith("");setPick("");}}><ChevronLeft size={14} aria-hidden="true" />Everyone</button>
            <p className="ms-label">{`${swapPerson.name}'s week`}</p>
            {week && <div className="ms-weeknav">
              <button type="button" className="ms-round" aria-label="Previous week" disabled={week.getTime() <= swapPerson.firstWeek} onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={16} aria-hidden="true" /></button>
              <span>{`${dayHeading(week)} – ${dayHeading(addDays(week, 6))}`}</span>
              <button type="button" className="ms-round" aria-label="Next week" disabled={week.getTime() >= swapPerson.lastWeek} onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={16} aria-hidden="true" /></button>
            </div>}
            {week && <ul className="ms-pickweek" role="radiogroup" aria-label="Which shift you take instead">{weekDays(week).map(day => {
              const onDay = theirShifts.filter(c => dayKey(new Date(c.starts_at)) === dayKey(day));
              return <li key={dayKey(day)}>
                <span className="ms-wd">{WEEKDAYS[day.getDay()].slice(0, 3)}<b>{day.getDate()}</b></span>
                {onDay.length ? <span className="ms-wshifts">{onDay.map(c => <label key={c.shift_id} className={`ms-opt${pick === c.shift_id ? " on" : ""}`}>
                  <input type="radio" className="sr-only" name="pick" value={c.shift_id} checked={pick === c.shift_id} onChange={() => setPick(c.shift_id)} />
                  {pick === c.shift_id && <Check size={14} aria-hidden="true" className="ms-opt-check" />}
                  <span className="ms-opt-time">{shiftLabel({starts_at: c.starts_at, ends_at: c.ends_at})}</span>
                  <small>{c.overtime ? `${c.shift_position} · Overtime` : c.shift_position}</small>
                </label>)}</span> : <span className="ms-free">Day off</span>}
              </li>;
            })}</ul>}
            {pickedSwap && <p className="ms-box">{`The swap: you work ${pickedSwap.name}'s ${when(pickedSwap.starts_at, pickedSwap.ends_at)} · ${pickedSwap.name} works your ${dayHeading(new Date(shift.starts_at))}.`}</p>}
            {theirShifts.some(c => c.overtime) && <p className="muted ms-hint">Overtime: your manager sees it before approving.</p>}
          </> : <>
            <p className="ms-label">{kind === "offer" ? "Who?" : "Who do you want to swap with?"}</p>
            <input className="ms-search" type="search" aria-label="Search by name" placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} />
            {kind === "swap" && freePeople.length > 0 && <>
              <p className="ms-label">{`Free on ${dayHeading(new Date(shift.starts_at))} · they can work it`}</p>
              <ul className="ms-people ms-free-people" role="radiogroup" aria-label="Who can work it">
                {freePeople.map(p => <li key={p.user_id}><button type="button" role="radio" aria-checked={cover === p.user_id} className={cover === p.user_id ? "on" : undefined} onClick={() => {setCover(cover === p.user_id ? "" : p.user_id);setPick("");setError("");}}>
                  <span className="ms-av" aria-hidden="true">{initialsOf(p.name)}</span>
                  <span className="min-w-0 flex-1"><b>{p.name}</b><small>{p.role}{weekNote(p.hours, p.overtime)}{!p.same_area ? " · Other area" : ""}</small></span>
                  {cover === p.user_id ? <span className="ms-pick-check" aria-hidden="true"><Check size={14} /></span> : <span className="ms-free-tag">Free then</span>}
                </button></li>)}
              </ul>
              {coverPerson && <p className="ms-box">{`${coverPerson.name} works your ${when(shift.starts_at, shift.ends_at)} and you're off. You don't owe a shift back.`}</p>}
              {visibleSwapPeople.length > 0 && <p className="ms-label">Or trade for one of their shifts</p>}
            </>}
            {(kind === "offer" ? visiblePeople : visibleSwapPeople).length === 0
              ? (kind === "swap" && freePeople.length ? null : <p className="ms-empty">{q ? "Nobody by that name. Check the spelling, or clear the search." : kind === "offer" ? "Nobody else in your area yet." : "No shifts in your area to swap for in the next four weeks."}</p>)
              : kind === "offer" ? <ul className="sched-pick ms-pick" role="radiogroup" aria-label="Who covers it">
              {visiblePeople.map(p => <li key={p.user_id}>
                <label className={`${p.busy ? "muted" : ""} ${p.overtime ? "overtime" : ""}`}><input type="radio" name="pick" value={p.user_id} disabled={p.busy} checked={pick === p.user_id} onChange={() => setPick(p.user_id)} />
                  <span className="min-w-0 flex-1"><b className="block">{p.name}</b><small className="muted">{p.role}{p.busy ? " · Working then" : weekNote(p.hours, p.overtime)}{!p.same_area ? " · Other area" : ""}</small></span></label>
              </li>)}
            </ul> : <ul className="ms-people" aria-label="Who to swap with">
              {visibleSwapPeople.map(p => <li key={p.user_id}><button type="button" onClick={() => {setSwapWith(p.user_id);setPick("");setCover("");setWeek(new Date(p.firstWeek));setError("");}}>
                <span className="ms-av" aria-hidden="true">{initialsOf(p.name)}</span>
                <span className="min-w-0 flex-1"><b>{p.name}</b><small>{p.role}{!p.same_area ? " · Other area" : ""}</small></span>
                <span className="ms-count">{p.count === 1 ? "1 shift" : `${p.count} shifts`}</span>
                <ChevronRight size={16} aria-hidden="true" className="ms-chev" />
              </button></li>)}
            </ul>}
            {!others && !q && hiddenCount > 0 && <button type="button" className="ms-link" onClick={() => setOthers(true)}>Show people from other areas</button>}
            {(others || q) && <p className="muted ms-hint">Someone from another area is marked for your manager, who decides.</p>}
            {(kind === "offer" ? visiblePeople : kind === "swap" && !swapPerson ? freePeople : []).some(p => p.overtime) && <p className="muted ms-hint">People who'd go into overtime with this shift are last. Your manager sees it before approving.</p>}
          </>}
        </>)}
        <Field label="Note (optional)"><input id="change-note" maxLength={300} value={note} placeholder="e.g. Family dinner" onChange={e => setNote(e.target.value)} /></Field>
        {error && <p role="alert" className="verdict-bad ms-hint">{error}</p>}
        <div className="ms-buttons">
          <button className="btn">{kind === "release" ? "Release shift" : coverPerson ? `Ask ${coverPerson.name} to work it` : kind === "swap" ? (pickedName ? `Ask ${pickedName} to swap` : "Ask to swap") : (pickedName ? `Ask ${pickedName} to cover` : "Ask them")}</button>
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
        </div>
        <p className="muted ms-hint">Until your manager approves, the shift is still yours.</p>
      </fieldset>}
    </form>
  </div>;
}

// The manager's side: everything waiting for a yes or no first, then what's still with the team.
function ChangeRequests({changes, reload, setMessage}: {changes: ShiftChange[]; reload: () => Promise<void>; setMessage: (text: string) => void}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function decide(change: ShiftChange, approve: boolean) {
    setBusy(change.id); setError("");
    const {error} = await supabase!.rpc("decide_shift_change", {change: change.id, approve});
    setBusy("");
    if (error) return setError(changeError(error.message));
    notify("shift_change_decided", change.id);
    setMessage(approve ? "Approved. The schedule is updated and they're told." : "Not approved. The shift stays as it was.");
    await reload();
  }
  const waiting = changes.filter(c => c.status === "pending");
  return <>
    <Notice text={error} error />
    <span className="section-chip">{waiting.length ? `Shift changes · ${waiting.length}` : "Shift changes"}</span>
    {waiting.length ? <ul className="sched-change-list">{waiting.map(c => <ChangeCard key={c.id} change={c}>
      <button type="button" className="btn" disabled={!!busy} onClick={() => void decide(c, true)}>Approve</button>
      <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void decide(c, false)}>Deny</button>
    </ChangeCard>)}</ul> : <p className="panel sched-empty muted">No shift changes waiting.</p>}
  </>;
}
// Nothing to answer here, so it sits folded at the end: changes still with the team, and the ones already closed.
function ChangeHistory({changes}: {changes: ShiftChange[]}) {
  const withTeam = changes.filter(c => c.status === "open" || c.status === "asked");
  const done = changes.filter(c => !isLive(c));
  const fold = (label: string, list: ShiftChange[]) => list.length > 0 && <details className="panel team-fold"><summary>{label}</summary><div className="team-fold-body"><ul className="sched-change-list">{list.map(c => <ChangeCard key={c.id} change={c} />)}</ul></div></details>;
  return <>{fold(`Still with the team · ${withTeam.length}`, withTeam)}{fold(`Last two weeks · ${done.length}`, done)}</>;
}

// On Home: the next shift, so nobody has to open the schedule to know when to come in.
// What an on-call shift asks of the person: check in, then the manager's answer once there is one.
function OnCallNote({shift}: {shift: Shift}) {
  return <small className={`sched-oncall ${shift.on_call_status ?? "waiting"} block`}>{
    shift.on_call_status === "needed" ? "On call: you're needed. Come in." :
    shift.on_call_status === "released" ? "On call: not needed. Enjoy the time off." :
    "On call: message your manager before the shift to ask if you're needed."}</small>;
}

export function NextShift({restaurantId, userId, onOpen}: {restaurantId: string; userId: string; onOpen: () => void}) {
  const [shift, setShift] = useState<Shift | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.all([supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("published", true)
      .gt("ends_at", new Date().toISOString()).lt("starts_at", addDays(new Date(), 8).toISOString()).order("starts_at").limit(1),
      changingShifts(supabase!, restaurantId, addDays(new Date(), -1), addDays(new Date(), 8), userId)])
      .then(([{data}, changing]) => {if (live) setShift(nextShift((data ?? []) as Shift[], changing));});
    return () => {live = false;};
  }, [restaurantId, userId]);
  if (!shift) return null;
  const started = Date.parse(shift.starts_at) <= Date.now();
  return <button type="button" className="panel report-handover" onClick={onOpen}>
    <span className="eyebrow muted">{started ? "On shift now" : "Your next shift"}</span>
    <span className="mt-1 block font-semibold">{`${dayHeading(new Date(shift.starts_at))} · ${shiftLabel(shift)}`}</span>
    <span className="muted block text-sm">{shift.position}{kindOf(shift.shift_kind) ? ` · ${KIND_LABEL[kindOf(shift.shift_kind)!]}` : ""}</span>
    {shift.on_call && <OnCallNote shift={shift} />}
    {shift.changing && <ChangingNote />}
  </button>;
}

// On a server's Home: their week, Monday to Sunday, with the next shift picked out. It stays out of
// the way for restaurants that don't use the schedule: nothing shows until a shift is published.
export function MyWeek({restaurantId, userId, onOpen}: {restaurantId: string; userId: string; onOpen: () => void}) {
  const {settings} = useScheduleSettings(restaurantId);
  const startsOn = settings?.week_start ?? 1;
  const [start, setStart] = useState(() => weekStart(new Date()));
  // The restaurant's own first day of the week, once its settings have loaded.
  useEffect(() => { setStart(weekStart(new Date(), startsOn)); }, [startsOn]);
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [off, setOff] = useState<TimeOff[]>([]);
  const [next, setNext] = useState<Shift | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const until = addDays(weekStart(new Date(), startsOn), 14);
    void Promise.all([supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("published", true)
      .gt("ends_at", new Date().toISOString()).lt("starts_at", until.toISOString()).order("starts_at").limit(1),
      changingShifts(supabase!, restaurantId, addDays(new Date(), -1), until, userId)])
      .then(([{data}, changing]) => {if (live) setNext(nextShift((data ?? []) as Shift[], changing));});
    return () => {live = false;};
  }, [restaurantId, userId, startsOn]);
  useEffect(() => {
    let live = true;
    const end = addDays(start, 7);
    void Promise.all([
      supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("published", true)
        .gte("starts_at", start.toISOString()).lt("starts_at", end.toISOString()).order("starts_at"),
      supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("status", "approved")
        .lte("starts_on", dayKey(addDays(start, 6))).gte("ends_on", dayKey(start)),
      changingShifts(supabase!, restaurantId, start, end, userId),
    ]).then(([week, away, changing]) => {
      if (!live) return;
      setShifts(withChanging((week.data ?? []) as Shift[], changing));
      setOff((away.data ?? []) as TimeOff[]);
    });
    return () => {live = false;};
  }, [restaurantId, userId, start]);
  // On a phone the days scroll sideways: start the strip at today rather than at Monday.
  const strip = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const list = strip.current, today = list?.querySelector<HTMLElement>(".today");
    if (list && today && list.scrollWidth > list.clientWidth) list.scrollLeft = today.offsetLeft - list.offsetLeft - 16;
  }, [shifts, next]);
  // Nothing published in this or next week, and nobody has looked further: the schedule isn't in use.
  if (!settings || next === undefined || (next === null && start.getTime() === weekStart(new Date(), startsOn).getTime() && !shifts?.length)) return null;
  const today = dayKey(new Date());
  const started = next ? Date.parse(next.starts_at) <= Date.now() : false;
  const total = (shifts ?? []).reduce((sum, s) => sum + countedHours(s), 0);
  return <section className="panel my-week mb-4" aria-label="Your week">
    <div className="my-week-head">
      <div className="min-w-0">
        <p className="eyebrow muted">{next ? (started ? "On shift now" : "Your next shift") : "Your week"}</p>
        {next ? <><p className="mt-1 font-semibold">{`${dayHeading(new Date(next.starts_at))} · ${shiftLabel(next)}`}<span className="muted font-normal">{` · ${next.position}`}</span></p>{next.on_call && <OnCallNote shift={next} />}{next.changing && <ChangingNote />}</>
          : <p className="muted mt-1 text-sm">No shifts coming up yet.</p>}
      </div>
      <button type="button" className="btn secondary shrink-0" onClick={onOpen}>Full schedule<ArrowRight size={15} aria-hidden="true" /></button>
    </div>
    <div className="my-week-bar">
      <button type="button" className="sched-icon" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}><ChevronLeft size={17} /></button>
      <b>{weekHeading(start)}</b>
      <button type="button" className="sched-icon" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}><ChevronRight size={17} /></button>
      <span className="my-week-total">{shifts ? formatHours(total) : ""}</span>
    </div>
    <ol ref={strip} className="my-week-days">{weekDays(start).map(day => {
      const key = dayKey(day);
      const theirs = (shifts ?? []).filter(s => dayKey(new Date(s.starts_at)) === key);
      const away = off.some(t => t.starts_on <= key && t.ends_on >= key);
      const isNext = !!next && theirs.some(s => s.id === next.id);
      return <li key={key} className={`my-week-day ${key === today ? "today" : ""} ${isNext ? "next" : ""} ${theirs.length ? "working" : ""}`} aria-label={dayHeading(day)}>
        <span className="my-week-date"><span>{day.toLocaleDateString("en-US", {weekday: "short"})}</span> <b>{day.getDate()}</b></span>
        {!shifts ? <small className="muted">…</small>
          : theirs.length ? theirs.map(s => <span key={s.id} className={`my-week-shift ${paint(s.position, settings)}${s.on_call ? " on-call" : ""}`}><b><Hours shift={s} /></b><small>{s.changing ? "Being changed" : s.on_call ? onCallText(s) : s.position}</small></span>)
          : <small className="muted">{away ? "Time off" : "Not served"}</small>}
      </li>;
    })}</ol>
  </section>;
}

// ── Availability ─────────────────────────────────────────────────────────────────────────────
// The week at a glance, one row a day (mockup docs/mockups/horario-mejoras.html); tap a day to change it:
// Available, Some hours (when you can't work) or All day, with an optional note. Saving replaces that day.
type AvailDraft = {weekday: number; mode: "free" | "hours" | "all"; from: string; to: string; note: string};
function Availability({restaurantId, userId, setMessage}: {restaurantId: string; userId: string; setMessage: (text: string) => void}) {
  const [blocks, setBlocks] = useState<Unavailability[] | null>(null);
  const [editing, setEditing] = useState<AvailDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const {data, error} = await supabase!.from("schedule_unavailability").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).order("weekday");
    if (error) setError(error.message); else setBlocks(data as Unavailability[]);
  }, [restaurantId, userId]);
  useEffect(() => {void load();}, [load]);
  const when = (block: Unavailability) => block.starts && block.ends ? `${timeText(block.starts.slice(0, 5))} – ${timeText(block.ends.slice(0, 5))}` : "All day";
  const order = [1, 2, 3, 4, 5, 6, 0];
  const open = (weekday: number) => {
    const first = (blocks ?? []).find(b => b.weekday === weekday);
    setError("");
    setEditing({weekday, mode: !first ? "free" : first.starts && first.ends ? "hours" : "all", from: first?.starts?.slice(0, 5) ?? "09:00", to: first?.ends?.slice(0, 5) ?? "16:00", note: first?.note ?? ""});
  };
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    if (editing.mode === "hours" && editing.to <= editing.from) return setError("The end time must be after the start.");
    setBusy(true); setError("");
    const gone = (blocks ?? []).filter(b => b.weekday === editing.weekday).map(b => b.id);
    const removed = gone.length ? await supabase!.from("schedule_unavailability").delete().in("id", gone) : {error: null};
    const added = !removed.error && editing.mode !== "free"
      ? await supabase!.from("schedule_unavailability").insert({restaurant_id: restaurantId, weekday: editing.weekday, starts: editing.mode === "hours" ? editing.from : null, ends: editing.mode === "hours" ? editing.to : null, note: editing.note.trim()}).select("*")
      : {error: null, data: null};
    setBusy(false);
    const problem = removed.error ?? added.error;
    if (problem) return setError(problem.message);
    const waits = ((added.data ?? []) as Unavailability[]).some(b => b.approved === false);
    setEditing(null); setMessage(waits ? "Saved. A manager has to accept it: talk to them directly." : "Availability updated"); await load();
  }
  return <div className="max-w-2xl sched-reqs">
    <p className="muted text-sm sched-flat">When you can't work, every week. For a one-off day, ask for time off instead.</p>
    {(blocks ?? []).some(b => b.approved === false) && <p className="avail-note">A manager has to accept your availability. Talk to a manager directly so they can. Until then, you can still be put on the schedule.</p>}
    {!editing && <Notice text={error} error />}
    {blocks ? <ul className="avail-week">{order.map(d => {
      const mine = blocks.filter(b => b.weekday === d);
      return <li key={d}><button type="button" onClick={() => open(d)} aria-label={`Change ${WEEKDAYS[d]}`}>
        <b className="avail-day">{WEEKDAYS[d].slice(0, 3)}</b>
        <span className="avail-state">{mine.length ? <span className="avail-busy"><span className="avail-off">Not available</span>{mine.map(b => <small key={b.id}>{b.note ? `${when(b)} · ${b.note}` : when(b)}</small>)}{mine.some(b => b.approved === false) && <span className="avail-wait">Waiting for a manager</span>}</span> : <span className="avail-free">Available</span>}</span>
        <ChevronRight size={16} aria-hidden="true" className="muted" />
      </button></li>;
    })}</ul> : <p className="muted" role="status">Loading…</p>}
    {editing && <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="avail-title">
      <form className="panel sched-form sched-offform" onSubmit={save}>
        <div className="flex items-center">
          <h2 id="avail-title" className="text-lg font-semibold">{WEEKDAYS[editing.weekday]}</h2>
          <button type="button" className="ml-auto muted" aria-label="Close" onClick={() => setEditing(null)}><X size={18} /></button>
        </div>
        {/* Two big choices first (mockup docs/mockups/horario-chat-mejoras.html), then when: all day or some hours. */}
        <div className="avail-choice" role="group" aria-label="This day">
          <button type="button" aria-pressed={editing.mode === "free"} onClick={() => setEditing({...editing, mode: "free"})}><Check size={14} aria-hidden="true" />Available</button>
          <button type="button" className="no" aria-pressed={editing.mode !== "free"} onClick={() => editing.mode === "free" && setEditing({...editing, mode: "all"})}><X size={14} aria-hidden="true" />Not available</button>
        </div>
        {editing.mode !== "free" && <>
          <p className="avail-label">When?</p>
          <div className="category-tabs avail-modes" role="group" aria-label="When">
            {([["all", "All day"], ["hours", "Some hours"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={editing.mode === key} onClick={() => setEditing({...editing, mode: key})}>{label}</button>)}
          </div>
        </>}
        {editing.mode === "hours" && <div className="sched-when">
          <TimeStepper label="Can't work from" value={editing.from} onChange={from => setEditing(e => e && {...e, from})} />
          <TimeStepper label="Until" value={editing.to} onChange={to => setEditing(e => e && {...e, to})} />
        </div>}
        {editing.mode !== "free" && <p className="avail-note">A manager has to accept this. Talk to a manager directly so they can. Until then, you can still be put on the schedule.</p>}
        {editing.mode !== "free" && <Field label="Note (optional)"><input id="avail-note" maxLength={200} placeholder="e.g. Classes" value={editing.note} onChange={e => setEditing({...editing, note: e.target.value})} /></Field>}
        <Notice text={error} error />
        <button className="btn sched-wide" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </div>}
  </div>;
}

// A manager accepts availability (094). Until then the person can still be put on the schedule; "Not accepted"
// takes it away, so they show as available again.
function AvailabilityDecisions({restaurantId, userId, setMessage}: {restaurantId: string; userId: string; setMessage: (text: string) => void}) {
  const [rows, setRows] = useState<(Unavailability & {created_at?: string})[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const [list, team] = await Promise.all([
      supabase!.from("schedule_unavailability").select("*").eq("restaurant_id", restaurantId).eq("approved", false).neq("user_id", userId).order("created_at"),
      supabase!.rpc("schedule_team", {rid: restaurantId}),
    ]);
    // Before update 094 there is nothing to accept: say nothing.
    setRows(list.error ? [] : (list.data ?? []) as Unavailability[]);
    setNames(new Map(((team.data ?? []) as Person[]).map(p => [p.user_id, p.name])));
  }, [restaurantId, userId]);
  useEffect(() => {void load();}, [load]);
  async function decide(id: string, approve: boolean) {
    setBusy(id); setError("");
    const {error} = await supabase!.rpc("decide_availability", {row_id: id, approve});
    setBusy("");
    if (error) return setError(error.message);
    setMessage(approve ? "Accepted. The schedule now counts it." : "Not accepted. They show as available again.");
    await load();
  }
  if (!rows.length) return null;
  const when = (b: Unavailability) => b.starts && b.ends ? `${timeText(b.starts.slice(0, 5))} – ${timeText(b.ends.slice(0, 5))}` : "All day";
  return <div className="avail-decide">
    <Notice text={error} error />
    <span className="section-chip">{`Availability to accept · ${rows.length}`}</span>
    <ul className="sched-change-list">{rows.map(b => <li key={b.id} className="panel sched-change-card">
      <span className="sched-change-body">
        <b className="sched-change-title">{names.get(b.user_id) ?? "Team member"}</b>
        <span className="sched-change-when">{`Not available ${WEEKDAYS[b.weekday]} · ${when(b)}`}</span>
        {b.note && <span className="sched-change-note">{`“${b.note}”`}</span>}
        <span className="sched-change-acts">
          <button type="button" className="btn" disabled={!!busy} onClick={() => void decide(b.id, true)}>Accept</button>
          <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void decide(b.id, false)}>Not accepted</button>
        </span>
      </span>
    </li>)}</ul>
  </div>;
}

// ── Time off ─────────────────────────────────────────────────────────────────────────────────
const STATUS_TEXT = {pending: "Waiting for approval", approved: "Approved", denied: "Not approved"} as const;

// "Approved by Gaby · Sat, Dec 20": decided_by and decided_at were always saved, now they show (Gaby, Dec 26).
function ApprovedBy({r, names}: {r: TimeOff; names: Map<string, string>}) {
  const by = r.decided_by ? names.get(r.decided_by) : "";
  if (!by) return null;
  return <span className="sched-approvedby">Approved by <b>{by}</b>{r.decided_at ? ` · ${dateLabel(dayKey(new Date(r.decided_at)))}` : ""}</span>;
}

// manager: a manager asking for their own time off. The wording says who approves it, and the button is plain because Approve on the same screen is the lime one.
function TimeOffRequests({restaurantId, userId, setMessage, manager = false}: {restaurantId: string; userId: string; setMessage: (text: string) => void; manager?: boolean}) {
  const [requests, setRequests] = useState<TimeOff[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const today = dayKey(new Date());
  // Who approved: names only, and only once something has been approved.
  useEffect(() => {
    if (!requests?.some(r => r.status === "approved" && r.decided_by)) return;
    let live = true;
    void supabase!.rpc("schedule_team", {rid: restaurantId}).then(({data}) => { if (live) setNames(new Map(((data ?? []) as Person[]).map(p => [p.user_id, p.name]))); });
    return () => {live = false;};
  }, [requests, restaurantId]);
  // Picked on a calendar (mockup docs/mockups/horario-mejoras.html): the first day, then the last (blank for one day).
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const blocks = useTimeOffBlocks(restaurantId);
  const clash = from ? blocksIn(blocks.list, from, to || from) : [];
  const load = useCallback(async () => {
    const {data, error} = await supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).gte("ends_on", today).order("starts_on");
    if (error) setError(error.message); else setRequests(data as TimeOff[]);
  }, [restaurantId, userId, today]);
  useEffect(() => {void load();}, [load]);
  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    if (!from) return setError("Pick the first day on the calendar.");
    const starts = from, ends = to || from;
    if (daysBetween(starts, ends) > 60) return setError("Time off can be up to 60 days at a time.");
    if (clash.length) return;
    setBusy(true); setError("");
    const {data: saved, error} = await supabase!.from("time_off_requests").insert({restaurant_id: restaurantId, starts_on: starts, ends_on: ends, note: String(data.get("note") ?? "").trim()}).select("id").single();
    setBusy(false);
    if (error) {
      // Blocked a moment ago, after this screen loaded: the database refuses it (091).
      if (error.message.includes("row-level security")) { await blocks.reload(); return setError("Some of these days are blocked. Pick other days or talk to your manager."); }
      return setError(error.message.includes("check constraint") ? "Time off can be up to 60 days at a time." : error.message);
    }
    notify("time_off_requested", saved.id as string);
    setMessage(manager ? "Request sent. Another manager or the owner will approve it here." : "Request sent. Your manager will approve it here.");
    form.reset(); setFrom(""); setTo(""); await load();
  }
  async function withdraw(id: string) {
    const {error} = await supabase!.from("time_off_requests").delete().eq("id", id);
    if (error) setError(error.message); else await load();
  }
  const formBody = <>
    <DayRangeCalendar from={from} to={to} blocked={blocks.list} onChange={(f, t) => { setFrom(f); setTo(t); setError(""); }} />
    {clash.map(b => <p key={b.id} role="alert" className="notice bad">{`Blocked days: ${b.name}. Pick other days or talk to your manager.`}</p>)}
    <Field label="Reason (optional)"><input id="off-note" name="note" maxLength={300} placeholder="e.g. Family wedding" /></Field>
    <Notice text={error} error />
    <button className="btn sched-wide" disabled={busy || !from || clash.length > 0}>{busy ? "Sending…" : "Send request"}</button>
  </>;
  const list = requests && requests.length > 0 && <>
    <span className="section-chip">{manager ? "Your requests" : "My requests"}</span>
    <ul className="sched-change-list">{requests.map(r => <li key={r.id} className="panel sched-change-card">
      <DateTile iso={`${r.starts_on}T12:00:00`} month />
      <span className="sched-change-body">
        <b className="sched-change-title">{r.starts_on === r.ends_on ? dateLabel(r.starts_on) : `${dateLabel(r.starts_on)} – ${dateLabel(r.ends_on)}`}</b>
        <span className="sched-change-when">{daysBetween(r.starts_on, r.ends_on) === 1 ? "1 day" : `${daysBetween(r.starts_on, r.ends_on)} days`}</span>
        {r.note && <span className="sched-change-note">{`“${r.note}”`}</span>}
        <span className="sched-change-tags"><span className={`sched-status ${r.status === "approved" ? "ok" : r.status === "denied" ? "no" : "wait"}`}>{r.status === "approved" ? <Check size={12} aria-hidden="true" /> : r.status === "denied" ? <X size={12} aria-hidden="true" /> : null}{STATUS_TEXT[r.status]}</span></span>
        {r.status === "approved" && <ApprovedBy r={r} names={names} />}
        {r.status === "pending" && <span className="sched-change-acts"><button type="button" className="btn secondary" onClick={() => void withdraw(r.id)}>Withdraw</button></span>}
      </span>
    </li>)}</ul>
  </>;
  return <div className="max-w-2xl sched-reqs">
    <form className="panel sched-offform" onSubmit={ask}>
      <SectionInfo heading="Ask for time off">{manager ? "Another manager or the owner approves it, and the schedule shows it while the week is built." : "Your manager approves it, and the schedule shows it while they build the week."}</SectionInfo>
      {formBody}
    </form>
    {list}
  </div>;
}

// Days the team can't ask off (091). Empty, quietly, until the database has the table.
function useTimeOffBlocks(restaurantId: string) {
  const [list, setList] = useState<DayBlock[]>([]);
  const [ready, setReady] = useState(false);
  const today = dayKey(new Date());
  const reload = useCallback(async () => {
    const {data, error} = await supabase!.from("time_off_blocks").select("id,name,starts_on,ends_on").eq("restaurant_id", restaurantId).gte("ends_on", today).order("starts_on");
    setList(error ? [] : data as DayBlock[]); setReady(!error);
  }, [restaurantId, today]);
  useEffect(() => {void reload();}, [reload]);
  return {list, ready, reload};
}

// The manager's blocked days: a list with Remove, and a sheet to block a range with a name.
function TimeOffBlocks({restaurantId, setMessage, blocks}: {restaurantId: string; setMessage: (text: string) => void; blocks: ReturnType<typeof useTimeOffBlocks>}) {
  const [adding, setAdding] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { setAdding(false); setFrom(""); setTo(""); setName(""); setError(""); };
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!from) return setError("Pick the first day on the calendar.");
    if (!name.trim()) return setError("Give it a name, like Christmas.");
    const ends = to || from;
    if (daysBetween(from, ends) > 91) return setError("You can block up to 91 days at a time.");
    setBusy(true); setError("");
    const {error} = await supabase!.from("time_off_blocks").insert({restaurant_id: restaurantId, name: name.trim(), starts_on: from, ends_on: ends});
    setBusy(false);
    if (error) return setError(error.message);
    setMessage("Days blocked. The team can't ask for them off.");
    close(); await blocks.reload();
  }
  async function remove(id: string) {
    setError("");
    const {error} = await supabase!.from("time_off_blocks").delete().eq("id", id);
    if (error) return setError(error.message);
    setMessage("Unblocked. The team can ask for these days again.");
    await blocks.reload();
  }
  if (!blocks.ready) return null;
  const days = (b: DayBlock) => daysBetween(b.starts_on, b.ends_on) === 1 ? "1 day" : `${daysBetween(b.starts_on, b.ends_on)} days`;
  return <>
    <div className="sched-reqhead">
      <span className="section-chip">{blocks.list.length ? `Blocked days · ${blocks.list.length}` : "Blocked days"}</span>
      <button type="button" className="btn secondary" onClick={() => setAdding(true)}><Plus size={14} aria-hidden="true" />Block days</button>
    </div>
    {!adding && <Notice text={error} error />}
    {blocks.list.length ? <ul className="sched-change-list">{blocks.list.map(b => <li key={b.id} className="panel sched-change-card">
      <DateTile iso={`${b.starts_on}T12:00:00`} month />
      <span className="sched-change-body">
        <b className="sched-change-title" data-no-translate>{b.name}</b>
        <span className="sched-change-when">{`${b.starts_on === b.ends_on ? dateLabel(b.starts_on) : `${dateLabel(b.starts_on)} – ${dateLabel(b.ends_on)}`} · ${days(b)}`}</span>
        <span className="sched-change-acts"><button type="button" className="btn secondary" onClick={() => void remove(b.id)}>Remove</button></span>
      </span>
    </li>)}</ul> : <p className="panel sched-empty muted">No blocked days. Block the days the team can't ask off, like holidays.</p>}
    {adding && <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="block-title">
      <form className="panel sched-form sched-offform" onSubmit={add}>
        <div className="flex items-center">
          <h2 id="block-title" className="text-lg font-semibold">Block days</h2>
          <button type="button" className="ml-auto muted" aria-label="Close" onClick={close}><X size={18} /></button>
        </div>
        <p className="muted text-sm">The team won't be able to ask for these days off.</p>
        <DayRangeCalendar from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); setError(""); }} />
        <Field label="Name"><input id="block-name" value={name} maxLength={60} placeholder="e.g. Christmas" onChange={e => setName(e.target.value)} /></Field>
        <Notice text={error} error />
        <button className="btn sched-wide" disabled={busy || !from || !name.trim()}>{busy ? "Blocking…" : "Block"}</button>
      </form>
    </div>}
  </>;
}

function TimeOffDecisions({restaurantId, userId, setMessage, access, settings, onAsk}: {restaurantId: string; userId: string; setMessage: (text: string) => void; access: ScheduleAccess; settings: ScheduleSettings; onAsk: () => void}) {
  const [requests, setRequests] = useState<TimeOff[] | null>(null);
  const [stale, setStale] = useState<TimeOff[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [roles, setRoles] = useState<Map<string, string>>(new Map());
  // Shifts from today on, so a request can say "works that day" and approving can take those shifts off.
  const [ahead, setAhead] = useState<Shift[]>([]);
  const [error, setError] = useState("");
  const blocks = useTimeOffBlocks(restaurantId);
  const today = dayKey(new Date());
  const load = useCallback(async () => {
    const [list, past, team, shiftsAhead] = await Promise.all([
      supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).gte("ends_on", today).neq("status", "denied").order("starts_on"),
      // Asked for, never answered, and the days are gone: shown apart so they can be cleared.
      supabase!.from("time_off_requests").select("*").eq("restaurant_id", restaurantId).eq("status", "pending").lt("ends_on", today).order("starts_on", {ascending: false}).limit(50),
      supabase!.rpc("schedule_team", {rid: restaurantId}),
      supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).gte("starts_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()).order("starts_at").limit(2000),
    ]);
    if (list.error) return setError(list.error.message);
    setAhead((shiftsAhead.data ?? []) as Shift[]);
    setRequests(list.data as TimeOff[]);
    setStale((past.data ?? []) as TimeOff[]);
    setNames(new Map(((team.data ?? []) as Person[]).map(p => [p.user_id, p.name])));
    setRoles(new Map(((team.data ?? []) as Person[]).map(p => [p.user_id, p.role])));
  }, [restaurantId, today]);
  useEffect(() => {void load();}, [load]);
  // A past request is cleared quietly: the day is gone, so the person gets no "answered" notification.
  // The shifts someone already has on the days they asked off.
  const onDays = (r: TimeOff) => ahead.filter(s => s.user_id === r.user_id && dayKey(new Date(s.starts_at)) >= r.starts_on && dayKey(new Date(s.starts_at)) <= r.ends_on);
  async function decide(id: string, approve: boolean, quietly = false) {
    setError("");
    const request = requests?.find(r => r.id === id);
    const {error} = await supabase!.rpc("decide_time_off", {request_id: id, approve});
    if (error) return setError(error.message);
    if (!quietly) notify("time_off_decided", id);
    // Approving clears those days (Gaby, Dec 26): their shifts come off the schedule.
    // A shift this manager may not delete stays, and the message says so.
    let left = 0;
    const clash = approve && !quietly && request ? onDays(request) : [];
    if (clash.length) {
      const gone = await supabase!.from("schedule_shifts").delete().in("id", clash.map(s => s.id)).select("id");
      left = clash.length - (gone.data?.length ?? 0);
    }
    const removed = clash.length - left;
    setMessage(quietly ? (approve ? "Marked as taken." : "Dismissed.")
      : !approve ? "Time off not approved."
      : `Time off approved.${removed ? ` ${removed === 1 ? "1 shift was" : `${removed} shifts were`} taken off the schedule.` : ""}${left ? ` ${left === 1 ? "1 shift" : `${left} shifts`} couldn't be removed. Remove ${left === 1 ? "it" : "them"} on Week.` : ""}`);
    await load();
  }
  if (!requests) return <p className="muted" role="status">Loading…</p>;
  // Your own request is under "Your requests" above, not here: you do not approve yourself.
  // The same rule as the notice on Home and the number on the tab (lib/time-off-waiting.ts).
  const who = {userId, access, settings, roles};
  const mine = decidable(requests, who);
  const waiting = splitPending(mine, today).waiting, approved = mine.filter(r => r.status === "approved");
  const unanswered = decidable(stale, who);
  const days = (r: TimeOff) => daysBetween(r.starts_on, r.ends_on) === 1 ? "1 day" : `${daysBetween(r.starts_on, r.ends_on)} days`;
  const row = (r: TimeOff, actions: "decide" | "past" | null) => <li key={r.id} className={`panel sched-change-card${actions === "past" ? " sched-past" : ""}`}>
    <DateTile iso={`${r.starts_on}T12:00:00`} month />
    <span className="sched-change-body">
      <b className="sched-change-title">{names.get(r.user_id) ?? "Team member"}</b>
      <span className="sched-change-when">{`${r.starts_on === r.ends_on ? dateLabel(r.starts_on) : `${dateLabel(r.starts_on)} – ${dateLabel(r.ends_on)}`} · ${days(r)}`}</span>
      {r.note && <span className="sched-change-note">{`“${r.note}”`}</span>}
      {actions === "decide" && blocksIn(blocks.list, r.starts_on, r.ends_on).map(b => <span key={b.id} className="sched-blockwarn">{`Falls on blocked days: ${b.name}`}</span>)}
      {actions === "decide" && (() => { const on = onDays(r); const who = names.get(r.user_id) ?? "They"; return on.length > 0 && <span className="sched-blockwarn">{on.length === 1
        ? `${who} works that day (${shiftLabel(on[0])}). Approving takes that shift off the schedule.`
        : `${who} has ${on.length} shifts on these days. Approving takes them off the schedule.`}</span>; })()}
      {!actions && <span className="sched-change-tags"><span className="sched-status ok"><Check size={12} aria-hidden="true" />Approved</span></span>}
      {!actions && <ApprovedBy r={r} names={names} />}
      {actions === "decide" && <span className="sched-change-acts">
        <button type="button" className="btn" onClick={() => void decide(r.id, true)}>Approve</button>
        <button type="button" className="btn secondary" onClick={() => void decide(r.id, false)}>Deny</button>
      </span>}
      {actions === "past" && <span className="sched-change-acts">
        <button type="button" className="btn secondary" onClick={() => void decide(r.id, true, true)}>Mark as taken</button>
        <button type="button" className="btn secondary" onClick={() => void decide(r.id, false, true)}>Dismiss</button>
      </span>}
    </span>
  </li>;
  return <>
    <Notice text={error} error />
    <div className="sched-reqhead">
      <span className="section-chip">{waiting.length ? `Time off · ${waiting.length}` : "Time off"}</span>
      <button type="button" className="btn secondary" onClick={onAsk}><Plus size={14} aria-hidden="true" />Ask for days</button>
    </div>
    {waiting.length ? <ul className="sched-change-list">{waiting.map(r => row(r, "decide"))}</ul> : <p className="panel sched-empty muted">No time off requests waiting.</p>}
    <TimeOffBlocks restaurantId={restaurantId} setMessage={setMessage} blocks={blocks} />
    <span className="section-chip">Approved time off</span>
    {approved.length ? <ul className="sched-change-list">{approved.map(r => row(r, null))}</ul> : <p className="panel sched-empty muted">No approved time off coming up.</p>}
    {unanswered.length > 0 && <>
      <span className="section-chip">Past, never answered</span>
      <p className="muted text-sm sched-flat">These days have already gone. Mark each one as taken or dismiss it. The person isn't notified.</p>
      <ul className="sched-change-list">{unanswered.map(r => row(r, "past"))}</ul>
    </>}
  </>;
}

// ── On Home ──────────────────────────────────────────────────────────────────────────────────────
// The manager's "who works today": today's shifts by position, in the restaurant's colours, with
// drafts and shifts that are changing hands marked.
export function WhoWorksToday({restaurantId, onOpen}: {restaurantId: string; onOpen: () => void}) {
  const {settings} = useScheduleSettings(restaurantId);
  const {changes} = useShiftChanges(restaurantId);
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    let live = true;
    const from = new Date(); from.setHours(0, 0, 0, 0);
    void Promise.all([
      supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).gte("starts_at", from.toISOString()).lt("starts_at", addDays(from, 1).toISOString()).order("starts_at"),
      supabase!.rpc("schedule_team", {rid: restaurantId}),
    ]).then(([today, team]) => {
      if (!live) return;
      setShifts(today.error ? [] : (today.data ?? []) as Shift[]);
      setNames(new Map(((team.data ?? []) as Person[]).map(p => [p.user_id, p.name || "Team member"])));
    });
    return () => {live = false;};
  }, [restaurantId]);
  if (!shifts || !settings) return null;
  const groups = [...new Map(shifts.map(s => [s.position.trim().toLowerCase(), s.position.trim()])).values()].sort((a, b) => a.localeCompare(b));
  const people = new Set(shifts.map(s => s.user_id)).size;
  const hours = shifts.reduce((sum, s) => sum + countedHours(s), 0);
  const changing = (shift: Shift) => changes.some(c => isLive(c) && (c.shift_id === shift.id || c.swap_shift_id === shift.id));
  return <section className="panel today-floor mb-4" aria-label="Working today">
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="eyebrow muted">Working today</p>
        <p className="mt-1 font-semibold">{shifts.length ? `${people} ${people === 1 ? "person" : "people"} · ${formatHours(hours)}` : "Nobody is scheduled today."}</p>
      </div>
      <button type="button" className="btn secondary shrink-0" onClick={onOpen}>{shifts.length ? "Schedule" : "Build the week"}<ArrowRight size={15} aria-hidden="true" /></button>
    </div>
    {groups.length > 0 && <div className="today-groups">{groups.map(group => <div key={group}>
      <p className={`today-position ${paint(group, settings)}`}><i aria-hidden="true" />{group}</p>
      <ul>{shifts.filter(s => s.position.trim().toLowerCase() === group.toLowerCase()).map(s => <li key={s.id} className={s.published ? "" : "draft"}>
        <span className="min-w-0 flex-1 truncate">{names.get(s.user_id) ?? "Team member"}</span>
        <span className="today-time">{shiftLabel(s)}</span>
        {!s.published && <small className="muted">Draft</small>}
        {changing(s) && <ArrowLeftRight size={13} aria-label="Change asked" />}
      </li>)}</ul>
    </div>)}</div>}
  </section>;
}

// The manager's Today roster: one folded line, "Who is working today · 3". Open it and it is the
// day's roster, one short line per person in the order they start, with the full schedule one tap
// away at the end. Built for a night with thirty people on it: nothing here needs the schedule page.
export function TodayRoster({restaurantId}: {restaurantId: string; onOpen?: () => void}) {
  const {settings} = useScheduleSettings(restaurantId);
  const {changes} = useShiftChanges(restaurantId);
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    const from = new Date(); from.setHours(0, 0, 0, 0);
    void Promise.all([
      supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).gte("starts_at", from.toISOString()).lt("starts_at", addDays(from, 1).toISOString()).order("starts_at"),
      supabase!.rpc("schedule_team", {rid: restaurantId}),
    ]).then(([today, team]) => {
      if (!live) return;
      setShifts(today.error ? [] : (today.data ?? []) as Shift[]);
      setNames(new Map(((team.data ?? []) as Person[]).map(p => [p.user_id, p.name || "Team member"])));
    });
    return () => {live = false;};
  }, [restaurantId]);
  if (!shifts || !settings) return null;
  const people = new Set(shifts.map(s => s.user_id)).size;
  const hours = shifts.reduce((sum, s) => sum + countedHours(s), 0);
  const changing = (shift: Shift) => changes.some(c => isLive(c) && (c.shift_id === shift.id || c.swap_shift_id === shift.id));
  const ordered = [...shifts].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || (names.get(a.user_id) ?? "").localeCompare(names.get(b.user_id) ?? ""));
  return <section className="today-roster" aria-label="Working today">
    <button type="button" className="btn secondary today-roster-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      <span>{`Who is working today · ${people}`}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    {open && <div className="panel today-roster-body">
      {ordered.length ? <ul>{ordered.map(s => <li key={s.id} className={s.published ? "" : "draft"}>
        <span className={`today-dot ${paint(s.position, settings)}`} aria-hidden="true" />
        <span className="today-name"><b>{names.get(s.user_id) ?? "Team member"}</b><small>{s.position}</small></span>
        {!s.published && <small className="muted">Draft</small>}
        {changing(s) && <ArrowLeftRight size={13} aria-label="Change asked" />}
        <span className="today-time">{shiftLabel(s)}</span>
      </li>)}</ul> : <p className="muted">Nobody is scheduled today.</p>}
      {ordered.length > 0 && <div className="today-roster-foot">
        <span className="muted">{`${people} ${people === 1 ? "person" : "people"} · ${formatHours(hours)}`}</span>
      </div>}
    </div>}
  </section>;
}

// An employee's "waiting for you": shifts a coworker asked them to cover or swap, shifts up for grabs
// in their position, and what happened to their own requests lately. Nothing to show, nothing shown.
export function ShiftChangesWaiting({restaurantId, userId, onOpen, setMessage}: {restaurantId: string; userId: string; onOpen: () => void; setMessage: (text: string) => void}) {
  const {changes, reload} = useShiftChanges(restaurantId);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function act(id: string, call: PromiseLike<{error: {message: string} | null}>, done: string, event: PushEvent) {
    setBusy(id); setError("");
    const {error} = await call;
    setBusy("");
    if (error) return setError(changeError(error.message));
    notify(event, id);
    setMessage(done);
    await reload();
  }
  const forMe = changes.filter(c => c.status === "asked" && c.taker_id === userId);
  const upForGrabs = changes.filter(c => c.status === "open" && c.requested_by !== userId);
  const recent = Date.now() - 2 * 86_400_000;
  const answered = changes.filter(c => c.requested_by === userId && (c.status === "approved" || c.status === "denied" || c.status === "declined")
    && Date.parse(c.decided_at ?? c.created_at) > recent);
  if (!forMe.length && !upForGrabs.length && !answered.length) return null;
  return <section className="panel dash-panel waiting-card mb-4" aria-label="Shifts waiting for you">
    <div className="mb-2 flex items-center gap-3">
      <p className="eyebrow muted min-w-0 flex-1">Shifts waiting for you</p>
      <button type="button" className="text-sm underline" onClick={onOpen}>My shifts</button>
    </div>
    {error && <p role="alert" className="verdict-bad mb-2 text-sm">{error}</p>}
    <ul className="space-y-2">
      {forMe.map(c => <ChangeCard key={c.id} change={c}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("answer_shift_change", {change: c.id, accept: true}), "Done. Your manager approves it next.", "shift_change_pending")}>{c.kind === "swap" ? "Swap" : "I'll cover it"}</button>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("answer_shift_change", {change: c.id, accept: false}), "You said no.", "shift_change_declined")}>No</button>
      </ChangeCard>)}
      {upForGrabs.map(c => <ChangeCard key={c.id} change={c}>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void act(c.id, supabase!.rpc("take_released_shift", {change: c.id}), "It's yours once your manager approves.", "shift_change_pending")}>Take it</button>
      </ChangeCard>)}
      {answered.map(c => <ChangeCard key={c.id} change={c} />)}
    </ul>
  </section>;
}
