"use client";
// Today, at the top of an employee's Home: their shift and, one row each, what they need before service --
// the pre-shift board, their section, their side work, an event to confirm and what is 86'd. Each row opens
// its screen. When a piece isn't out yet it says so ("Not posted yet") instead of showing nothing.
// On a day with no shift and nothing posted it becomes "Next shift"; with no schedule at all it shows nothing.
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { dayKey, shiftLabel, type Shift } from "@/lib/schedule";
import { changingShifts, nextShift } from "@/lib/schedule-changing";
import type { MenuItem } from "@/lib/menu";
import { ChangingNote } from "./changing-note";
import { useMyShift } from "./my-shift-card";
import type { ShiftBoardResponse } from "./employee-home";

type NextEvent = {id: string; name: string; starts_at: string; version: number};
type Tone = "ok" | "go" | "no" | "wait";

// Kitchen positions get no section or side work from the floor, so "Not sent yet" would be wrong for them.
const KITCHEN = /cook|chef|kitchen|line|prep|dish|sushi|pastry|bakery|steward/i;

function startsIn(starts: string) {
  const minutes = Math.round((Date.parse(starts) - Date.now()) / 60000);
  if (minutes <= 0 || minutes > 12 * 60) return "";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `Starts in ${h ? `${h} h ` : ""}${m} min`;
}

function Row({tone, label, value, pill, onOpen}: {tone: Tone; label: string; value?: string; pill?: {tone: Tone; text: string}; onOpen?: () => void}) {
  const inner = <>
    <span className={`today-dot ${tone}`} aria-hidden="true" />
    <span className="today-label">{label}</span>
    {value && <span className="today-value muted">{value}</span>}
    {pill && <span className={`today-pill ${pill.tone}`}>{pill.text}</span>}
    {onOpen && <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />}
  </>;
  return onOpen ? <button type="button" className="today-row" onClick={onOpen}>{inner}</button> : <div className="today-row">{inner}</div>;
}

export function TodayCard({restaurantId, userId, items, onBoard, onSideWork, onEvents, onSchedule, onBoardPosted}: {
  restaurantId: string; userId: string; items: MenuItem[];
  onBoard: () => void; onSideWork: () => void; onEvents: () => void; onSchedule: () => void;
  onBoardPosted?: (posted: boolean) => void;
}) {
  const floor = useMyShift(restaurantId, userId);
  const [next, setNext] = useState<Shift | null | undefined>(undefined);
  const [board, setBoard] = useState<ShiftBoardResponse | null | undefined>(undefined);
  const [event, setEvent] = useState<{event: NextEvent; confirmed: boolean} | null | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    let live = true;
    const load = async () => {
      const soon = new Date(Date.now() + 14 * 86_400_000).toISOString();
      const [shift, preshift, events, changing] = await Promise.all([
        supabase!.from("schedule_shifts").select("*").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("published", true)
          .gt("ends_at", new Date().toISOString()).order("starts_at").limit(1),
        supabase!.rpc("get_preshift_board", {rid: restaurantId}),
        supabase!.from("events").select("id, name, starts_at, version").eq("restaurant_id", restaurantId).contains("staff", [userId]).eq("status", "confirmed")
          .gte("ends_at", new Date().toISOString()).lte("starts_at", soon).order("starts_at").limit(1),
        changingShifts(supabase!, restaurantId, new Date(Date.now() - 86_400_000), new Date(soon), userId),
      ]);
      const first = ((events.data ?? [])[0] as NextEvent | undefined) ?? null;
      const mine = first ? await supabase!.from("event_confirmations").select("version").eq("event_id", first.id).eq("user_id", userId) : {data: []};
      if (!live) return;
      setNext(shift.error ? null : nextShift((shift.data ?? []) as Shift[], changing));
      setBoard(preshift.error ? null : (preshift.data as ShiftBoardResponse));
      setEvent(first ? {event: first, confirmed: ((mine.data ?? []) as {version: number}[]).some(c => c.version >= first.version)} : null);
    };
    void load();
    const refresh = () => {if (document.visibilityState === "visible") void load();};
    const timer = setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => {live = false; clearInterval(timer); document.removeEventListener("visibilitychange", refresh);};
  }, [restaurantId, userId]);

  const b = board?.board;
  const posted = !!b && b.restaurant_id === restaurantId && b.service_date === board?.service_date
    && (!!b.note.trim() || !!b.entries.length || !!(b.focus_item_ids?.length || b.focus_item_id));
  useEffect(() => { onBoardPosted?.(posted); }, [posted, onBoardPosted]);

  if (next === undefined || board === undefined || event === undefined || !floor.ready) return null;
  const out = posted ? b!.entries.filter(e => e.status === "86" || e.status === "low") : [];
  const outNames = out.map(e => items.find(i => i.id === e.menu_item_id)?.name).filter((n): n is string => !!n);
  return <TodayView next={next} posted={posted} event={event} outNames={outNames}
    floor={{service: floor.service, section: floor.row ? floor.section : "", jobs: floor.jobs.filter(j => j.phase !== "during").length, done: floor.jobs.filter(j => j.done_at && j.phase !== "during").length, reminders: floor.jobs.filter(j => j.phase === "during").length}}
    onBoard={onBoard} onSideWork={onSideWork} onEvents={onEvents} onSchedule={onSchedule} />;
}

export type TodayData = {
  next: Shift | null; posted: boolean; event: {event: NextEvent; confirmed: boolean} | null; outNames: string[];
  floor: {service: string | null; section: string; jobs: number; done: number; reminders?: number};
};

/** What the Today card shows, from data already loaded (kept apart so it can be checked with sample data). */
export function TodayView({next, posted, event, outNames, floor, onBoard, onSideWork, onEvents, onSchedule}: TodayData & {
  onBoard: () => void; onSideWork: () => void; onEvents: () => void; onSchedule: () => void;
}) {
  const today = dayKey(new Date());
  const shiftToday = !!next && dayKey(new Date(next.starts_at)) === today;
  const started = !!next && Date.parse(next.starts_at) <= Date.now();
  const kitchen = !!next && KITCHEN.test(next.position);
  const eventToday = !!event && dayKey(new Date(event.event.starts_at)) === today;
  const showEvent = !!event && (!event.confirmed || eventToday);
  const outText = outNames.length > 2 ? `${outNames.slice(0, 2).join(" · ")} +${outNames.length - 2}` : outNames.join(" · ");
  const done = floor.done;

  // Nothing for today: the next shift, if there is one.
  if (!shiftToday && !posted && !floor.service && !showEvent) {
    if (!next) return null;
    const when = new Date(next.starts_at);
    return <section className="panel today-card next mb-4" aria-label="Next shift">
      <p className="eyebrow muted">Next shift</p>
      <div className="today-shift"><b>{when.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"})}</b><span className="today-time">{shiftLabel(next)}</span></div>
      <p className="today-meta muted">{next.position}{next.on_call ? " · On call" : ""}</p>
      {next.changing && <ChangingNote />}
      <button type="button" className="btn secondary mt-3" onClick={onSchedule}>See my schedule</button>
    </section>;
  }

  const waiting = shiftToday && (!posted || (!kitchen && !floor.service));
  const evening = !!next && new Date(next.starts_at).getHours() >= 16;
  return <section className="panel today-card mb-4" aria-label="Today">
    <p className="eyebrow muted today-head"><span>Today</span>{next && shiftToday && <span>{floor.service && <><span>{floor.service}</span>{" · "}</>}<span>{next.position}</span></span>}</p>
    {shiftToday && next && <>
      <div className="today-shift"><b>{started ? "On shift now" : evening ? "Tonight" : new Date(next.starts_at).getHours() < 12 ? "This morning" : "This afternoon"}</b><span className="today-time">{shiftLabel(next)}</span></div>
      {(!started && startsIn(next.starts_at) || next.on_call) && <p className="today-meta muted">{[started ? "" : startsIn(next.starts_at), next.on_call ? "On call" : ""].filter(Boolean).join(" · ")}</p>}
      {next.changing && <ChangingNote />}
    </>}
    <div className="today-rows">
      {posted ? <Row tone="ok" label="Pre-shift board" pill={{tone: "go", text: "Posted"}} onOpen={onBoard} />
        : shiftToday && <Row tone="wait" label="Pre-shift board" pill={{tone: "wait", text: "Not posted yet"}} />}
      {floor.section ? <Row tone="ok" label="My section" value={floor.section} onOpen={onSideWork} />
        : shiftToday && !kitchen && !floor.service && <Row tone="wait" label="My section" pill={{tone: "wait", text: "Not sent yet"}} />}
      {floor.jobs > 0 ? <Row tone={done === floor.jobs ? "ok" : "go"} label="Side work" value={`${done} of ${floor.jobs} done`} onOpen={onSideWork} />
        : floor.reminders ? <Row tone="ok" label="Side work" pill={{tone: "go", text: "Posted"}} onOpen={onSideWork} />
        : shiftToday && !kitchen && !floor.service && <Row tone="wait" label="Side work" pill={{tone: "wait", text: "Not sent yet"}} />}
      {showEvent && event && <Row tone={event.confirmed ? "ok" : "no"} label={`${event.event.name} BEO`} pill={event.confirmed ? {tone: "ok", text: "Confirmed"} : {tone: "no", text: "Confirm"}} onOpen={onEvents} />}
      {outText && <Row tone="no" label="86 board" value={outText} onOpen={onBoard} />}
    </div>
    {waiting && <p className="today-note muted">You’ll get a notification as soon as your manager posts them.</p>}
    {posted && <button type="button" className="btn today-cta" onClick={onBoard}>Read today’s pre-shift</button>}
  </section>;
}
