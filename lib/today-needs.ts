// "Needs you" on the manager's Today (app/manager-today.tsx): everything that is waiting in one list, most
// urgent first, and how that changes with the time of day. Pure, so the order can be tested without a database.
import { shortTime } from "./schedule.ts";
import { clockOf, type ServiceName } from "./services.ts";

export type NeedTarget = "urgent" | "order" | "preshift" | "sidework" | "released" | "events" | "write_report"
  | "shift_changes" | "time_off" | "positions" | "retakes" | "schedule" | "missed_report" | "missed_reports" | "assign_study";
/** who: a person's name written before the title, kept apart because names are never translated. */
export type Need = {key: NeedTarget; who?: string; title: string; sub: string; action: string};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
// Morning until noon; "close" from an hour before the last shift ends (or 10 PM without a schedule).
export function partOfDay(now: Date, lastEnd: number | null): "morning" | "afternoon" | "close" {
  if (now.getHours() < 12) return "morning";
  if (lastEnd ? now.getTime() >= lastEnd - 3_600_000 : now.getHours() >= 22) return "close";
  return "afternoon";
}

/** One time off request waiting for an answer: the days ("YYYY-MM-DD") and the shift they already have then. */
export type TimeOffAsk = {name: string; from: string; to: string; shift?: {starts_at: string; ends_at: string} | null};
export type Facts = {
  /** Today's published shifts. */
  shifts: {user_id: string; starts_at: string; ends_at: string}[];
  /** The service the day is on or heading to. null: none today, or it's over. Parts that couldn't be read are null. */
  service: {name: ServiceName; opens: number | null; firstIn: number | null; people: number; servers: number; sas: number;
    sections: boolean | null; side: "sent" | "started" | "none" | null} | null;
  /** The restaurant saved which services it has (078), so an empty service is news by itself. */
  servicesSaved: boolean;
  /** This person makes the schedule. */
  canSchedule: boolean;
  posted: boolean | null;
  pending: number; released: number; timeOff: TimeOffAsk[]; positions: number; retakes: number; urgent: number;
  order: string; reportToday: boolean;
  events: {id: string; name: string; starts_at: string; unread: number}[];
  /** The same weekday last week: without saved services, an empty day only matters if that one wasn't. */
  lastWeek?: number | null;
  /** Past nights with no shift report, oldest first ("YYYY-MM-DD"). */
  missed?: string[];
  /** The staff's study in the last 7 days (079: staff only), and how much of the menu they've covered. */
  study?: {active: number; staff: number; covered: number | null} | null;
};
const dateOf = (day: string) => new Date(`${day}T12:00:00`);
const weekday = (day: string) => dateOf(day).toLocaleDateString("en-US", {weekday: "long"});
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysFrom = (now: Date, day: string) => Math.round((dateOf(day).getTime() - dateOf(keyOf(now)).getTime()) / 86_400_000);
const shortDate = (day: string) => dateOf(day).toLocaleDateString("en-US", {month: "short", day: "numeric"});

/** "Thursday to Sunday" when the nights are in a row, "Thursday, Saturday" when they aren't. */
export function nightWords(days: string[]) {
  const row = days.every((d, i) => !i || Math.round((dateOf(d).getTime() - dateOf(days[i - 1]).getTime()) / 86_400_000) === 1);
  return row && days.length > 2 ? `${weekday(days[0])} to ${weekday(days[days.length - 1])}` : days.map(weekday).join(", ");
}
/** "asked for Sunday off", "asked for Jan 17 off", "asked for Jan 3 – Jan 6 off". */
export function askWords(ask: Pick<TimeOffAsk, "from" | "to">, now: Date) {
  if (ask.from !== ask.to) return `asked for ${shortDate(ask.from)} – ${shortDate(ask.to)} off`;
  const away = daysFrom(now, ask.from);
  return `asked for ${away === 0 ? "today" : away > 0 && away < 7 ? weekday(ask.from) : shortDate(ask.from)} off`;
}

// Builds the list from what was loaded. Pure, so the order can be tested.
export function needsFrom(f: Facts, now: Date): Need[] {
  const lastEnd = f.shifts.length ? Math.max(...f.shifts.map(s => Date.parse(s.ends_at))) : null;
  const part = partOfDay(now, lastEnd);
  const serviceLeft = lastEnd !== null && lastEnd > now.getTime();
  const s = f.service, meal = s?.name.toLowerCase();
  const first: Need[] = [], later: Need[] = [];
  // Nobody on the day, or on the service that's next. A day you're closed says nothing.
  if (f.canSchedule && (f.servicesSaved ? !!s && !s.people : !f.shifts.length && !!f.lastWeek)) first.push({key: "schedule",
    title: f.shifts.length ? `Nobody is scheduled for ${meal}` : "Nobody is scheduled today", sub: "Pre-shift and side work go to the people working", action: "Open the schedule"});
  if (f.urgent) first.push({key: "urgent", title: plural(f.urgent, "urgent shift report", "urgent shift reports"), sub: "An allergy incident or an injury was reported", action: "Open report"});
  if (part === "morning" && f.order) first.push({key: "order", title: "Order from last night's report", sub: f.order, action: "Open report"});
  if (part !== "close" && serviceLeft && s && s.people) {
    const minute = now.getHours() * 60 + now.getMinutes();
    if (f.posted === false) first.push({key: "preshift", title: "Post the pre-shift", action: "Open",
      sub: s.opens !== null ? `${s.name} ${minute < s.opens ? "starts" : "started"} at ${clockOf(s.opens)}` : s.firstIn !== null && minute < s.firstIn ? `First in at ${clockOf(s.firstIn)}` : "Service is on"});
    const side = s.side === "none" || s.side === "started", sections = s.sections === false;
    if (side || sections) first.push({key: "sidework", action: "Open",
      title: side && sections ? "Side work and sections not sent" : side ? "Side work not sent" : "Sections not sent",
      sub: s.side === "started" ? "Started, not sent yet" : side ? `Ready for you to approve for ${meal}` : `${plural(s.servers, "server", "servers")} and ${plural(s.sas, "S.A.", "S.A.s")} for ${meal}`});
  }
  if (f.released) first.push({key: "released", title: plural(f.released, "shift nobody has taken", "shifts nobody has taken"), sub: "Someone gave it up and it's still open", action: "Find someone"});
  for (const e of f.events) if (e.unread && Date.parse(e.starts_at) > now.getTime()) { const at = new Date(e.starts_at); first.push({key: "events",
    title: `${plural(e.unread, "person hasn't", "people haven't")} confirmed the event`, sub: `${e.name} · ${clockOf(at.getHours() * 60 + at.getMinutes())}`, action: "See who"}); }
  if (part === "close" && f.shifts.length && !f.reportToday) first.push({key: "write_report", title: "Write tonight's report", sub: "Covers, sales, issues and what to order", action: "Write report"});
  const missed = f.missed ?? [];
  if (missed.length === 1) first.push({key: "missed_report", title: daysFrom(now, missed[0]) === -1 ? "No report from last night" : `${weekday(missed[0])} has no report`,
    sub: `${weekday(missed[0])}'s covers, sales and issues are missing.`, action: "Write it"});
  if (missed.length > 1) first.push({key: "missed_reports", title: `${missed.length} nights have no report`, sub: nightWords(missed), action: "Shift reports"});
  if (f.pending) later.push({key: "shift_changes", title: plural(f.pending, "shift change to approve", "shift changes to approve"), sub: "Swaps and covers waiting for you", action: "Review"});
  if (f.timeOff.length === 1) { const ask = f.timeOff[0]; later.push({key: "time_off", who: ask.name, title: askWords(ask, now), action: "Review",
    sub: ask.shift ? `On the schedule ${shortTime(new Date(ask.shift.starts_at))}–${shortTime(new Date(ask.shift.ends_at))} that day` : "Waiting for an answer"}); }
  if (f.timeOff.length > 1) later.push({key: "time_off", title: `${f.timeOff.length} time off requests`, sub: "Waiting for an answer", action: "Review"});
  if (f.positions) later.push({key: "positions", title: plural(f.positions, "new person needs a position", "new people need a position"), sub: "So they show up in the schedule and side work", action: "Assign"});
  if (f.retakes) later.push({key: "retakes", title: plural(f.retakes, "quiz retake to approve", "quiz retakes to approve"), sub: "Someone asked to take a quiz again", action: "Review"});
  // Study slipping: fewer than a quarter of the staff took a quiz in the last 7 days.
  if (f.study && f.study.staff > 0 && f.study.active < f.study.staff / 4) later.push({key: "assign_study",
    title: f.study.active ? "Few people studied this week" : "Nobody studied this week",
    sub: `${f.study.active} of ${f.study.staff}${f.study.covered !== null ? ` · menu covered ${f.study.covered}%` : ""}`, action: "Assign study"});
  return [...first, ...later];
}
