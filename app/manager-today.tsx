"use client";
// The manager's Today, tonight first (Gaby, Dec 28; mockup mockups/dashboard-tonight.html). At the top, the date
// and the day in one line; then "Needs you" (everything waiting in one list, most urgent first, changing with the
// time of day), "Tonight" (who's in, events, what's out) and "Last night" when a report came in.
// One load feeds them all (TodayData). Everything is read with the manager's own access; anything that fails to
// load simply doesn't show.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { timeOffWaiting } from "@/lib/time-off-waiting";
import type { GuestAllergy } from "@/lib/event-allergies";
import { ISSUE_KINDS, MOODS, money, serviceDay, type ShiftReport } from "@/lib/shift-report";
import { addDays, dayKey, readSettings, shiftHours, shortTime, weekStart } from "@/lib/schedule";
import { buildDay, flagPeople, momentTime, type DayInput, type DayJob, type DayShift, type Flag, type Moment } from "@/lib/today-day";
import { needsFrom, type Facts, type NeedTarget, type TimeOffAsk } from "@/lib/today-needs";
import { clockOf, type CardShift } from "@/lib/services";
import { roleOf } from "@/lib/sidework-plan";
import { allergyChips, cardService, crewWords, dayLine, missedNights, type CardService } from "@/lib/tonight-card";
export type { NeedTarget };

const localDay = (d = new Date()) => dayKey(d);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const clock = (iso: string) => { const d = new Date(iso); return clockOf(d.getHours() * 60 + d.getMinutes()); };

type Board = {restaurant_id: string; note: string; created_at?: string; updated_at: string; entries: {menu_item_id: string; status: string}[]; focus_item_ids?: string[] | null; focus_item_id?: string | null};
type EventToday = {id: string; name: string; starts_at: string; guests: number; room: string; allergies: GuestAllergy[]; staff: string[]; version: number};
type NightReport = Pick<ShiftReport, "service_date" | "submitted_at" | "label" | "urgent" | "low_stock" | "covers" | "sales" | "mood" | "issues" | "next_shift">;
type Today = {
  facts: Facts; working: number; service: CardService | null; crew: string[];
  /** The posted pre-shift; null when it isn't out. boardRead is false when it couldn't be read. */
  board: {at: string; out: string[]; push: string[]} | null; boardRead: boolean;
  side: {jobs: number; given: number; done: number} | null; sectionsSent: boolean;
  events: EventToday[]; night: NightReport[];
};
const TodayContext = createContext<Today | null>(null);

export function TodayData({restaurantId, items, canPreshift, canSchedule, canTeam, canReports, children}: {
  restaurantId: string; items: {id: string; name: string}[]; canPreshift: boolean; canSchedule: boolean; canTeam: boolean; canReports: boolean; children: ReactNode;
}) {
  const [loaded, setLoaded] = useState<{rid: string; today: Today} | null>(null);
  const [tick, setTick] = useState(0);
  // A dashboard left open moves on with the day: read again every five minutes.
  useEffect(() => { const t = window.setInterval(() => setTick(n => n + 1), 5 * 60_000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let live = true;
    // Anything that fails (an update not run yet, no access) counts as nothing rather than breaking the dashboard.
    const quiet = async <T,>(work: () => PromiseLike<T>, fallback: T): Promise<T> => { try { return await work(); } catch { return fallback; } };
    void (async () => {
      const now = new Date();
      const from = new Date(now.getFullYear(), now.getMonth(), now.getDate()), to = addDays(from, 1);
      const today = localDay(now), yesterday = localDay(addDays(from, -1));
      const [saved, published, board, floors, sides, changes, asks, positions, retakes, reports, events, study] = await Promise.all([
        quiet(async () => (await db.from("schedule_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle()).data, null),
        // The last week and today, published.
        quiet(async () => { const {data, error} = await db.from("schedule_shifts").select("user_id,starts_at,ends_at,position").eq("restaurant_id", restaurantId).eq("published", true).gte("starts_at", addDays(from, -7).toISOString()).lt("starts_at", to.toISOString()).range(0, 4999); return error ? [] : (data ?? []) as CardShift[]; }, [] as CardShift[]),
        quiet(async () => { const {data, error} = await db.rpc("get_preshift_board", {rid: restaurantId}); if (error) return undefined; const b = (data as {board?: Board | null} | null)?.board;
          return b && b.restaurant_id === restaurantId && (!!b.note?.trim() || !!b.entries?.length || !!b.focus_item_ids?.length || !!b.focus_item_id) ? b : null; }, undefined as Board | null | undefined),
        canPreshift ? quiet(async () => { const {data, error} = await db.from("floor_plans").select("service,posted_at").eq("restaurant_id", restaurantId).eq("service_date", today); return error ? null : (data ?? []) as {service: string; posted_at: string | null}[]; }, null) : Promise.resolve(null),
        canPreshift ? quiet(async () => {
          const s = await db.from("checklist_shifts").select("id,label,posted_at").eq("restaurant_id", restaurantId).eq("shift_date", today);
          if (s.error) return null;
          const rows = (s.data ?? []) as {id: string; label: string; posted_at: string | null}[];
          if (!rows.length) return [];
          const a = await db.from("checklist_assignments").select("shift_id,user_id,done_at").in("shift_id", rows.map(r => r.id)).not("phase", "is", null).is("removed_at", null);
          if (a.error) return null;
          const jobs = (a.data ?? []) as {shift_id: string; user_id: string | null; done_at: string | null}[];
          return rows.map(r => { const mine = jobs.filter(j => j.shift_id === r.id); return {label: r.label, posted: !!r.posted_at, jobs: mine.length, given: mine.filter(j => j.user_id).length, done: mine.filter(j => j.done_at).length}; });
        }, null) : Promise.resolve(null),
        canSchedule ? quiet(async () => { const {data, error} = await db.rpc("shift_change_list", {rid: restaurantId}); return error ? [] : (data ?? []) as {status: string}[]; }, [] as {status: string}[]) : Promise.resolve([] as {status: string}[]),
        // The same rule as the Time off list: upcoming, not yours, on your side (lib/time-off-waiting.ts). A single
        // request says who asks for which day, and whether they're already on the schedule then.
        canSchedule ? quiet(async () => {
          const list = await timeOffWaiting(db, restaurantId);
          if (list.length !== 1) return list.map(r => ({name: "", from: r.starts_on, to: r.ends_on}));
          const [ask] = list, first = new Date(`${ask.starts_on}T00:00:00`), end = addDays(new Date(`${ask.ends_on}T00:00:00`), 1);
          const [team, theirs] = await Promise.all([
            quiet(async () => ((await db.rpc("schedule_team", {rid: restaurantId})).data ?? []) as {user_id: string; name: string}[], []),
            ask.starts_on === ask.ends_on ? quiet(async () => ((await db.from("schedule_shifts").select("starts_at,ends_at").eq("restaurant_id", restaurantId).eq("published", true).eq("user_id", ask.user_id).gte("starts_at", first.toISOString()).lt("starts_at", end.toISOString()).order("starts_at").limit(1)).data ?? []) as {starts_at: string; ends_at: string}[], []) : Promise.resolve([]),
          ]);
          return [{name: team.find(p => p.user_id === ask.user_id)?.name || "Team member", from: ask.starts_on, to: ask.ends_on, shift: theirs[0] ?? null}];
        }, [] as TimeOffAsk[]) : Promise.resolve([] as TimeOffAsk[]),
        canTeam ? quiet(async () => { const {data, error} = await db.rpc("team_without_position", {rid: restaurantId}); return error ? 0 : (data ?? []).length; }, 0) : Promise.resolve(0),
        quiet(async () => { const {data, error} = await db.rpc("quiz_retake_requests", {rid: restaurantId}); return error ? 0 : (data ?? []).length; }, 0),
        canReports ? quiet(async () => { const {data, error} = await db.from("shift_reports").select("service_date,submitted_at,label,urgent,low_stock,covers,sales,mood,issues,next_shift").eq("restaurant_id", restaurantId).gte("service_date", localDay(addDays(from, -7))).order("submitted_at", {ascending: false}); return error ? null : (data ?? []) as NightReport[]; }, null) : Promise.resolve(null),
        quiet(async () => {
          const {data, error} = await db.from("events").select("id,name,starts_at,guests,room,allergies,staff,version").eq("restaurant_id", restaurantId).neq("status", "cancelled").gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()).order("starts_at");
          if (error || !data?.length) return [];
          const rows = data as EventToday[];
          const read = await db.from("event_confirmations").select("event_id,user_id,version").in("event_id", rows.map(r => r.id));
          const done = (read.data ?? []) as {event_id: string; user_id: string; version: number}[];
          return rows.map(r => ({...r, unread: r.staff.filter(id => !done.some(c => c.event_id === r.id && c.user_id === id && c.version === r.version)).length}));
        }, [] as (EventToday & {unread: number})[]),
        // The staff's study this week (079, staff only), or the whole team before that update.
        canTeam ? quiet(async () => {
          let r = await db.rpc("training_by_library", {rid: restaurantId});
          if (r.error) r = await db.rpc("location_summary", {rid: restaurantId});
          const libs = (r.error ? [] : r.data ?? []) as {items: number; learners: number; taken: number; active_7d: number}[];
          if (!libs.length) return null;
          const staff = libs[0].learners, dishes = libs.reduce((n, l) => n + l.items, 0), taken = libs.reduce((n, l) => n + l.taken, 0);
          return {active: libs[0].active_7d, staff, covered: dishes && staff ? Math.round(taken / (dishes * staff) * 100) : null};
        }, null) : Promise.resolve(null),
      ]);
      if (!live) return;
      const settings = readSettings(saved);
      const on = (s: CardShift, day: string) => localDay(new Date(s.starts_at)) === day;
      const shifts = published.filter(s => on(s, today));
      const service = cardService(now, settings, shifts);
      const people = service ? [...new Map(service.shifts.map(s => [s.user_id, s.position])).values()] : [];
      const side = service ? sides?.find(s => s.label === service.name) ?? null : null;
      const sectionsSent = !!service && !!floors?.some(f => f.service === service.name && f.posted_at);
      const twoDays = localDay(addDays(from, -2));
      const recent = (reports ?? []).filter(r => r.service_date >= twoDays);
      // The latest night with a report, not older than two days; lunch and dinner count together.
      const lastDate = recent.filter(r => r.service_date < today).map(r => r.service_date).sort().pop();
      setLoaded({rid: restaurantId, today: {
        working: new Set(shifts.map(s => s.user_id)).size, service, crew: service ? crewWords(service.shifts, settings) : [],
        board: board ? {at: board.updated_at, out: board.entries.filter(e => e.status === "86").map(e => e.menu_item_id),
          push: board.focus_item_ids?.length ? board.focus_item_ids : board.focus_item_id ? [board.focus_item_id] : []} : null,
        boardRead: board !== undefined, side, sectionsSent, events, night: recent.filter(r => r.service_date === lastDate),
        facts: {
          shifts, canSchedule, servicesSaved: !!settings.services,
          service: service && !service.over ? {name: service.name, opens: service.opens, firstIn: service.firstIn, people: people.length,
            servers: people.filter(p => roleOf(p, settings) === "server").length, sas: people.filter(p => roleOf(p, settings) === "sa").length,
            sections: floors ? sectionsSent : null, side: !sides ? null : side?.posted && side.jobs ? "sent" : side ? "started" : "none"} : null,
          posted: canPreshift && board !== undefined ? !!board : null,
          pending: changes.filter(c => c.status === "pending").length, released: changes.filter(c => c.status === "open").length,
          timeOff: asks, positions, retakes, urgent: recent.filter(r => r.urgent).length,
          order: recent.filter(r => r.service_date === yesterday && r.low_stock.trim()).map(r => r.low_stock.trim()).join(" · "),
          reportToday: !canReports || !reports || reports.some(r => r.service_date === today), events,
          lastWeek: new Set(published.filter(s => on(s, localDay(addDays(from, -7)))).map(s => s.user_id)).size,
          missed: reports ? missedNights(now, weekStart(now, settings.week_start), settings, new Set(reports.map(r => r.service_date)), new Set(published.map(s => localDay(new Date(s.starts_at))))) : [],
          study,
        },
      }});
    })();
    return () => { live = false; };
  }, [restaurantId, canPreshift, canSchedule, canTeam, canReports, tick]);
  // The names of dishes come from the menu, which can load after the rest.
  const today = loaded?.rid === restaurantId ? loaded.today : null;
  const named = (ids: string[]) => ids.map(id => items.find(i => i.id === id)?.name).filter((n): n is string => !!n);
  return <TodayContext.Provider value={today && {...today, board: today.board && {...today.board, out: named(today.board.out), push: named(today.board.push)}}}>{children}</TodayContext.Provider>;
}

// The top of the dashboard: the date, the restaurant and the day in one line. The Notice button sits beside it.
export function TodayTop({name, action}: {name: string; action?: ReactNode}) {
  const today = useContext(TodayContext);
  const line = today && dayLine({working: today.working, events: today.events.length, out: today.board?.out.length ?? 0, posted: today.boardRead ? !!today.board : null});
  return <header className="dt-top">
    <div>
      <p className="dt-date">{new Date().toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"})}</p>
      <h1 data-no-translate>{name}</h1>
    </div>
    {action}
    <p className="dt-line">{line ? line.map((part, i) => i ? <span key={part}>{" · "}<span>{part}</span></span> : <b key={part}>{part}</b>) : "\u00a0"}</p>
  </header>;
}

export function NeedsYou({onOpen}: {onOpen: (target: NeedTarget) => void}) {
  const today = useContext(TodayContext);
  if (!today) return null;
  const needs = needsFrom(today.facts, new Date());
  return <section className="panel dt-card dt-needs" aria-label="Needs you">
    <div className="dt-head"><h2 className="dash-title">Needs you</h2>{needs.length > 0 && <small>{plural(needs.length, "thing", "things")}</small>}</div>
    {needs.length ? <ol>{needs.map((n, i) => <li key={`${n.key}-${i}`} className="dt-need">
      <span className="dt-text"><b>{n.who && <><span data-no-translate>{n.who}</span>{" "}</>}<span>{n.title}</span></b><small>{n.sub}</small></span>
      <button type="button" className={i ? "btn secondary" : "btn"} onClick={() => onOpen(n.key)}>{n.action}</button>
    </li>)}</ol> : <p className="muted text-sm">Nothing is waiting. You're all set for now.</p>}
  </section>;
}

function Row({label, children}: {label: string; children: ReactNode}) {
  return <div className="dt-row"><dt>{label}</dt><dd>{children}</dd></div>;
}

// The service that's on or next, in a few rows. A quiet day keeps it short.
export function TonightCard() {
  const today = useContext(TodayContext);
  if (!today) return null;
  const {service, board, side, events} = today;
  const dinner = !service || service.name === "Dinner";
  const time = service ? service.opens ?? service.firstIn : null;
  const people = service ? new Set(service.shifts.map(s => s.user_id)).size : 0;
  const sideNotes = [side?.done ? `${side.done} done` : "", today.sectionsSent ? "Sections sent" : ""].filter(Boolean);
  return <section className="panel dt-card" aria-label={dinner ? "Tonight" : service.name}>
    <div className="dt-head"><h2 className="dash-title">{dinner ? "Tonight" : service.name}</h2>
      <small>{!service ? "Closed today" : dinner ? <><span>Dinner</span>{time !== null && ` · ${clockOf(time)}`}</> : time !== null ? clockOf(time) : ""}</small></div>
    <dl>
      <Row label="Working">{people ? <><b>{plural(people, "person", "people")}</b><small>{today.crew.map((part, i) => <span key={part}>{i > 0 && <i aria-hidden="true">{" · "}</i>}<span>{part}</span></span>)}</small></> : <span className="muted">Nobody yet</span>}</Row>
      <Row label={events.length === 1 ? "Event" : "Events"}>{events.length ? events.map(e => { const chips = allergyChips(e.allergies ?? []); return <div key={e.id} className="dt-event">
        <b><span data-no-translate>{e.name}</span>{" · "}<span>{plural(e.guests, "guest", "guests")}</span></b>
        <small>{clock(e.starts_at)}{e.room && <span data-no-translate>{` · ${e.room}`}</span>}</small>
        {chips.length > 0 && <span className="dt-chips">{chips.map(c => <span key={c} className="dt-chip allergy">{c}</span>)}</span>}
      </div>; }) : <span className="muted">{dinner ? "None tonight" : "None today"}</span>}</Row>
      {!!board?.push.length && <Row label="Push"><span className="dt-chips" data-no-translate>{board.push.map(n => <span key={n} className="dt-chip">{n}</span>)}</span></Row>}
      {!!board?.out.length && <Row label="86"><span className="dt-chips" data-no-translate>{board.out.map(n => <span key={n} className="dt-chip out">{n}</span>)}</span></Row>}
      {!!side?.jobs && <Row label="Side work"><b>{`${side.given} of ${side.jobs} jobs given out`}</b>{sideNotes.length > 0 && <small>{sideNotes.map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</small>}</Row>}
      {today.boardRead && <Row label="Pre-shift">{board ? <b>{`Posted ${clock(board.at)}`}</b> : <span className="muted">Not posted yet</span>}</Row>}
    </dl>
  </section>;
}

// Last night's report, the part that matters the morning after: how it went, covers and sales, then the issues,
// what to order and what was left for today. Nothing shows when no report came in during the last two days.
export function LastNightCard({onOpen}: {onOpen: () => void}) {
  const night = useContext(TodayContext)?.night ?? [];
  if (!night.length) return null;
  const [latest] = night;
  const sum = (pick: (r: NightReport) => number | string | null) => { const all = night.map(pick).filter(v => v !== null && v !== ""); return all.length ? all.reduce<number>((n, v) => n + Number(v), 0) : null; };
  const covers = sum(r => r.covers), sales = sum(r => r.sales);
  const notes = night.flatMap(report => [
    ...report.issues.slice(0, 2).map(i => ["Issue", `${ISSUE_KINDS[i.kind] ?? i.kind}${i.note ? `: ${i.note}` : ""}`, true] as const),
    ["To order", report.low_stock, false] as const, ["For today", report.next_shift, false] as const,
  ]).filter(([, text]) => text.trim());
  const yesterday = localDay(addDays(new Date(), -1));
  return <section className="panel dt-card" aria-label="Last night">
    <div className="dt-head"><h2 className="dash-title">{latest.service_date === yesterday ? "Last night" : serviceDay(latest.service_date)}</h2><button type="button" className="btn secondary" onClick={onOpen}>Open report</button></div>
    <ul className="dt-figs">
      <li><b>{MOODS[latest.mood] ?? "—"}</b><small>How it went</small></li>
      <li><b>{covers === null ? "—" : covers.toLocaleString("en-US")}</b><small>Covers</small></li>
      <li><b>{money(sales) ?? "—"}</b><small>Sales</small></li>
    </ul>
    {notes.map(([label, text, bad], i) => <p key={i} className={`last-night-note${bad ? " bad" : ""}`}><b>{label}:</b> {text}</p>)}
  </section>;
}

// ── Part 2: the day's timeline, and who on the team needs something ──
// One load feeds both cards. Every part that fails to load is simply left out.
export function TodayPlan({restaurantId, items, onOpenSchedule}: {restaurantId: string; items: {id: string; name: string}[]; onOpenSchedule: () => void}) {
  const [data, setData] = useState<{moments: Moment[]; flags: Flag[]; all: Flag[]; names: Map<string, string>} | null>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let live = true;
    const quiet = async <T,>(work: () => PromiseLike<T>, fallback: T): Promise<T> => { try { return await work(); } catch { return fallback; } };
    void (async () => {
      const saved = await quiet(async () => (await db.from("schedule_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle()).data, null);
      const settings = readSettings(saved);
      const from = new Date(); from.setHours(0, 0, 0, 0);
      const to = new Date(from); to.setDate(to.getDate() + 1);
      const week = weekStart(new Date(), settings.week_start), weekEnd = addDays(week, 7);
      const today = localDay();
      const shiftsIn = (a: Date, b: Date) => quiet(async () => { const {data, error} = await db.from("schedule_shifts").select("user_id,starts_at,ends_at,position").eq("restaurant_id", restaurantId).eq("published", true).gte("starts_at", a.toISOString()).lt("starts_at", b.toISOString()); return error ? [] : (data ?? []) as DayShift[]; }, [] as DayShift[]);
      const [shifts, weekShifts, team, board, jobs, floor, events, filed] = await Promise.all([
        shiftsIn(from, to), shiftsIn(week, weekEnd),
        quiet(async () => ((await db.rpc("schedule_team", {rid: restaurantId})).data ?? []) as {user_id: string; name: string}[], []),
        quiet(async () => { const {data, error} = await db.rpc("get_preshift_board", {rid: restaurantId}); if (error) return null; const b = (data as {board?: {restaurant_id: string; note: string; entries: {menu_item_id: string; status: string}[]; focus_item_ids?: string[] | null; focus_item_id?: string | null} | null} | null)?.board ?? null;
          const posted = !!b && b.restaurant_id === restaurantId && (!!b.note?.trim() || !!b.entries?.length || !!b.focus_item_ids?.length || !!b.focus_item_id);
          const name = (id: string) => items.find(i => i.id === id)?.name;
          const pick = (status: string) => posted ? b!.entries.filter(e => e.status === status).map(e => name(e.menu_item_id)).filter((n): n is string => !!n) : [];
          return {posted, out: pick("86"), low: pick("low")}; }, null),
        quiet(async () => {
          const s = await db.from("checklist_shifts").select("id").eq("restaurant_id", restaurantId).eq("shift_date", today);
          if (s.error) return null;
          if (!s.data?.length) return [] as DayJob[];
          const a = await db.from("checklist_assignments").select("job_id,user_id,done_at").in("shift_id", s.data.map(r => r.id as string)).or("phase.is.null,phase.neq.during").is("removed_at", null);
          if (a.error) return null;
          const rows = (a.data ?? []) as {job_id: string | null; user_id: string | null; done_at: string | null}[];
          const ids = [...new Set(rows.map(r => r.job_id).filter((x): x is string => !!x))];
          const j = ids.length ? await db.from("checklist_jobs").select("id,phase").in("id", ids) : {data: [], error: null};
          const phase = new Map(((j.data ?? []) as {id: string; phase: DayJob["phase"]}[]).map(r => [r.id, r.phase]));
          return rows.map(r => ({user_id: r.user_id, phase: (r.job_id && phase.get(r.job_id)) || null, done: !!r.done_at}));
        }, null as DayJob[] | null),
        quiet(async () => { const {data, error} = await db.from("floor_plans").select("rows,posted_at").eq("restaurant_id", restaurantId).eq("service_date", today).eq("service", "Dinner").maybeSingle(); return error ? null : data as {rows: {server_id: string | null; sa: {id?: string}[]}[]; posted_at: string | null} | null; }, null),
        quiet(async () => { const {data, error} = await db.from("events").select("name,starts_at,guests").eq("restaurant_id", restaurantId).neq("status", "cancelled").gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString()); return error ? [] : (data ?? []) as DayInput["events"]; }, [] as DayInput["events"]),
        quiet(async () => { const {count, error} = await db.from("shift_reports").select("id", {count: "exact", head: true}).eq("restaurant_id", restaurantId).eq("service_date", today); return !error && (count ?? 0) > 0; }, false),
      ]);
      if (!live) return;
      const sectionsSent = !!floor?.posted_at;
      const moments = buildDay({settings, shifts, board, jobs, sectionsSent, events, reportFiled: filed}, new Date());
      const weekHours = new Map<string, number>();
      for (const s of weekShifts) weekHours.set(s.user_id, (weekHours.get(s.user_id) ?? 0) + shiftHours(s));
      const inSections = sectionsSent ? new Set((floor?.rows ?? []).flatMap(r => [r.server_id, ...(r.sa ?? []).map(h => h.id)]).filter((x): x is string => !!x)) : null;
      const listed = [...(settings.server_positions ?? []), ...(settings.sa_positions ?? [])];
      const sectionPositions = (p: string) => listed.length ? listed.some(x => x.trim().toLowerCase() === p.trim().toLowerCase()) : /server|assistant|s\.?a\.?$/i.test(p);
      const withJobs = jobs ? new Set(jobs.map(j => j.user_id).filter((x): x is string => !!x)) : null;
      const {flags, all} = flagPeople({settings, today: shifts, weekHours, withJobs, inSections, sectionPositions});
      setData({moments, flags, all, names: new Map(team.map(p => [p.user_id, p.name || "Team member"]))});
    })();
    return () => { live = false; };
  }, [restaurantId, items]);
  if (!data || (!data.moments.length && !data.all.length)) return null;
  const name = (id: string) => data.names.get(id) ?? "Team member";
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
  const people = showAll ? data.all : data.flags;
  const set = data.all.length - data.flags.length;
  return <>
    {data.moments.length > 0 && <section className="panel day-card" aria-label="The day">
      <div className="card-row"><b className="text-sm">The day</b><small className="muted">Schedule, board and events</small></div>
      <ol className="day-line">{data.moments.map((m, i) => <li key={i} className={`day-moment ${m.state}`}>
        <span className="day-time">{momentTime(m)}</span><span className="day-rail" aria-hidden="true"><i /></span>
        <span className="day-text"><b>{m.title}</b>{m.detail && <span>{" · "}{m.detail}</span>}
          {m.tag && <span className={`day-tag ${m.tag.tone}`}>{m.tag.text}</span>}
          {(m.out?.length || m.low?.length) ? <span className="day-chips">{m.out?.map(n => <span key={`o-${n}`} className="out" title="86'd">{n}</span>)}{m.low?.map(n => <span key={`l-${n}`}>{n}{" · "}{"Low count"}</span>)}</span> : null}
        </span>
      </li>)}</ol>
    </section>}
    {data.all.length > 0 && <section className="panel working-card" aria-label="Working today">
      <div className="card-row"><b className="text-sm">{`Working today · ${data.all.length}`}</b>
        {data.all.length > data.flags.length && <button type="button" className="btn secondary" onClick={() => setShowAll(v => !v)}>{showAll ? "Only who needs something" : `See all ${data.all.length}`}</button>}</div>
      {people.length > 0 && <ul className="working-list">{people.map(p => <li key={p.user_id}>
        <span className="working-av" aria-hidden="true">{initials(name(p.user_id))}</span>
        <span className="working-text"><b>{name(p.user_id)}</b><small>{p.position}{p.notes.map(n => <span key={n} className="working-flag">{" · "}{n}</span>)}</small></span>
        <span className="working-time">{p.time}</span>
      </li>)}</ul>}
      {!showAll && <p className="muted text-sm working-foot">{data.flags.length ? `The other ${set} ${set === 1 ? "is" : "are"} set: shift, side work and section.` : "Everyone is set: shift, side work and section."}</p>}
      <button type="button" className="btn secondary working-schedule" onClick={onOpenSchedule}>Open the schedule</button>
    </section>}
  </>;
}
