// Services: which meals a restaurant serves, on which days, and when each opens (Schedule > Settings >
// Services, database update 078). Everything that has to know "is this shift lunch or dinner?" or "which
// service is next?" asks here: the dashboard's Before the shift card, Tonight, Side work and Sections.
//
// A restaurant that hasn't saved its services keeps the old rule: the daytime service is Brunch on Saturday
// and Sunday and Lunch on other days, and a shift starting at or after "Dinner starts at" (063, 4pm unless
// set) is Dinner.

export type ServiceName = "Lunch" | "Brunch" | "Dinner";
export const SERVICE_NAMES: ServiceName[] = ["Lunch", "Brunch", "Dinner"];
/** One service: on or off, the weekdays it runs (0 = Sunday … 6 = Saturday) and when it opens ("HH:MM"). */
export type ServiceRule = {on: boolean; days: number[]; opens: string};
export type Services = Record<ServiceName, ServiceRule>;
/** What the rules need from the schedule settings. */
export type ServiceSettings = {services?: Services | null; dinner_starts?: number | null};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DINNER_STARTS = 16;

/** What a manager starts from when they first open Services: the usual week, before they change it. */
export const STARTING_SERVICES: Services = {
  Lunch: {on: true, days: [1, 2, 3, 4, 5], opens: "11:30"},
  Brunch: {on: true, days: [0, 6], opens: "10:30"},
  Dinner: {on: true, days: [0, 1, 2, 3, 4, 5, 6], opens: "17:00"},
};

/** Whatever the database holds, read safely: anything malformed counts as not saved (null). */
export function readServices(raw: unknown): Services | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const out = {} as Services;
  for (const name of SERVICE_NAMES) {
    const r = row[name] as {on?: unknown; days?: unknown; opens?: unknown} | undefined;
    const days = Array.isArray(r?.days) ? [...new Set((r!.days as unknown[]).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : [];
    const opens = typeof r?.opens === "string" && TIME.test(r.opens) ? r.opens : STARTING_SERVICES[name].opens;
    out[name] = {on: r?.on === true && days.length > 0, days, opens};
  }
  return out;
}

/** "17:30" → minutes after midnight. */
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Minutes after midnight of a moment, in local time. */
const minuteOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Lunch and Brunch are the daytime services; a day has at most one of them. */
export const isDaytime = (name: string) => name !== "Dinner";

/** Turning a day on for Lunch takes it off Brunch and the other way round, so a day has one daytime service.
 *  Says which service lost the day, for the note under the days. */
export function toggleDay(services: Services, name: ServiceName, day: number): {services: Services; movedFrom: ServiceName | null} {
  const rule = services[name];
  const on = rule.days.includes(day);
  const next: Services = {...services, [name]: {...rule, days: on ? rule.days.filter(d => d !== day) : [...rule.days, day].sort()}};
  let movedFrom: ServiceName | null = null;
  if (!on && isDaytime(name)) {
    const other: ServiceName = name === "Lunch" ? "Brunch" : "Lunch";
    if (next[other].on && next[other].days.includes(day)) {
      next[other] = {...next[other], days: next[other].days.filter(d => d !== day)};
      movedFrom = other;
    }
  }
  return {services: next, movedFrom};
}

/** One service on one day: its name and when it opens (minutes after midnight), or null when not saved. */
export type DayService = {name: ServiceName; opens: number | null};

/** The services of one day, daytime first. Not saved: the old rule (both halves, no opening times). */
export function servicesOn(day: Date, settings: ServiceSettings): DayService[] {
  const weekday = day.getDay();
  const saved = settings.services;
  if (!saved) return [{name: weekday === 0 || weekday === 6 ? "Brunch" : "Lunch", opens: null}, {name: "Dinner", opens: null}];
  return SERVICE_NAMES.filter(n => saved[n].on && saved[n].days.includes(weekday))
    .map(n => ({name: n, opens: minutesOf(saved[n].opens)}))
    .sort((a, b) => Number(isDaytime(b.name)) - Number(isDaytime(a.name)));
}

/** Where a day splits between its daytime service and Dinner, in minutes after midnight: halfway between the
 *  two openings. A day with only one of them doesn't split. Not saved: "Dinner starts at" (4pm unless set). */
export function splitOf(day: Date, settings: ServiceSettings): number {
  if (!settings.services) return (settings.dinner_starts ?? DINNER_STARTS) * 60;
  const list = servicesOn(day, settings);
  const daytime = list.find(s => isDaytime(s.name)), dinner = list.find(s => s.name === "Dinner");
  if (daytime && dinner) return Math.round((daytime.opens! + dinner.opens!) / 2);
  return dinner ? 0 : 24 * 60;
}

/** The service a shift belongs to, by when it starts. */
export function serviceForStart(startsAt: string | Date, settings: ServiceSettings): ServiceName {
  const start = new Date(startsAt);
  const list = servicesOn(start, settings);
  const daytime = list.find(s => isDaytime(s.name))?.name, dinner = list.find(s => s.name === "Dinner")?.name;
  const day = start.getDay();
  const fallbackDaytime: ServiceName = day === 0 || day === 6 ? "Brunch" : "Lunch";
  if (minuteOfDay(start) >= splitOf(start, settings)) return dinner ?? daytime ?? "Dinner";
  return daytime ?? dinner ?? fallbackDaytime;
}

/** Whether a shift works the given service (any daytime service counts as the day's daytime half). */
export const worksService = (startsAt: string, service: string, settings: ServiceSettings) =>
  isDaytime(serviceForStart(startsAt, settings)) === isDaytime(service);

/** The service a screen starts on at this moment: the day's daytime service until the split, then Dinner. */
export function serviceAt(now: Date, settings: ServiceSettings): ServiceName {
  const list = servicesOn(now, settings);
  if (!list.length) return now.getHours() >= (settings.dinner_starts ?? DINNER_STARTS) ? "Dinner" : now.getDay() === 0 || now.getDay() === 6 ? "Brunch" : "Lunch";
  const later = minuteOfDay(now) >= splitOf(now, settings);
  return (later ? list.find(s => s.name === "Dinner") ?? list[list.length - 1] : list.find(s => isDaytime(s.name)) ?? list[0]).name;
}

/** The service an end-of-shift report is most likely about. A report is written during or after service, so the
 *  daytime one stays picked until Dinner opens (not the halfway split). `day` is the day being reported: past
 *  midnight it's still last night, so its last service. */
export function serviceToReport(day: Date, now: Date, settings: ServiceSettings): string {
  const list = servicesOn(day, settings);
  if (!list.length) return "All day";
  const daytime = list.find(s => isDaytime(s.name)), dinner = list.find(s => s.name === "Dinner");
  if (!daytime || !dinner) return list[0].name;
  if (day.toDateString() !== now.toDateString()) return dinner.name;
  return minuteOfDay(now) < (dinner.opens ?? splitOf(day, settings)) ? daytime.name : dinner.name;
}

/** The service chips a screen offers on a day: that day's services once saved (and whichever is picked),
 *  otherwise all three as before. */
export function chipsFor(day: Date, settings: ServiceSettings, picked?: string): string[] {
  if (!settings.services) return ["Brunch", "Lunch", "Dinner"];
  const list = servicesOn(day, settings).map(s => s.name as string);
  if (!list.length) return ["Brunch", "Lunch", "Dinner"];
  return picked && !list.includes(picked) ? [...list, picked] : list;
}

/** Each weekday's services in one line each, for "Your week" under the setting. Monday first. */
export function weekLines(services: Services): {day: number; items: {name: ServiceName; opens: string}[]}[] {
  return [1, 2, 3, 4, 5, 6, 0].map(day => ({day, items: SERVICE_NAMES.filter(n => services[n].on && services[n].days.includes(day))
    .sort((a, b) => Number(isDaytime(b)) - Number(isDaytime(a))).map(n => ({name: n, opens: services[n].opens}))}));
}

/** The split times worth saying under "Your week": one per distinct pair of openings ("2:15 PM on weekdays"). */
export function splitTimes(services: Services): {minutes: number; days: number[]}[] {
  const byMinute = new Map<number, number[]>();
  for (const {day, items} of weekLines(services)) {
    const daytime = items.find(i => isDaytime(i.name)), dinner = items.find(i => i.name === "Dinner");
    if (!daytime || !dinner) continue;
    const m = Math.round((minutesOf(daytime.opens) + minutesOf(dinner.opens)) / 2);
    byMinute.set(m, [...(byMinute.get(m) ?? []), day]);
  }
  return [...byMinute.entries()].map(([minutes, days]) => ({minutes, days}));
}

/** Short weekday names, Sunday first, as the schedule shows them. */
export const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** "Every day", "Mon – Fri", "Sat – Sun", or "Mon, Wed, Fri": a service's days in a few words, Monday first. */
export function daysWords(days: number[]) {
  const on = WEEK.filter(d => days.includes(d));
  if (on.length === 7) return "Every day";
  if (!on.length) return "No days yet";
  const at = on.map(d => WEEK.indexOf(d));
  const inARow = on.length > 2 && at.every((v, i) => !i || v === at[i - 1] + 1);
  return inARow ? `${SHORT_DAYS[on[0]]} – ${SHORT_DAYS[on[on.length - 1]]}` : on.map(d => SHORT_DAYS[d]).join(", ");
}

// ── The dashboard's "Before the shift" card ─────────────────────────────────────────────────────────

/** A published shift as the card needs it. */
export type CardShift = {user_id: string; starts_at: string; ends_at: string; position: string};
/** The service the card is about right now, or null once the day's last service is over. */
export type NextUp = {
  name: ServiceName;
  /** When it opens (saved services), in minutes after midnight, or null. */
  opens: number | null;
  /** When the first person of that service comes in, as a time, or null when nobody is on. */
  firstIn: number | null;
  /** The people working it. */
  shifts: CardShift[];
  /** The day's other service still to come (Dinner after Brunch), if any. */
  later: DayService | null;
};

export function nextUp(now: Date, settings: ServiceSettings, today: CardShift[]): NextUp | null {
  const list = servicesOn(now, settings);
  // Not saved: only the halves someone actually works today, so a dinner-only day has no lunch.
  const usable = settings.services ? list : list.filter(s => today.some(sh => worksService(sh.starts_at, s.name, settings)));
  if (!usable.length) return null;
  const split = splitOf(now, settings), minute = minuteOfDay(now);
  const lastEnd = today.length ? Math.max(...today.map(s => Date.parse(s.ends_at))) : null;
  // Past the day's last shift: the day is over, the card steps aside (Needs you asks for the report).
  if (lastEnd !== null && now.getTime() >= lastEnd) return null;
  // Saved and nobody on at all: still say what's next, so the card can ask for the schedule.
  const pickIndex = usable.length > 1 && minute >= split ? usable.length - 1 : 0;
  // A daytime service whose people have all gone home hands over to Dinner early.
  let index = pickIndex;
  const current = usable[index];
  const mine = today.filter(s => worksService(s.starts_at, current.name, settings));
  if (index === 0 && usable.length > 1 && mine.length && mine.every(s => Date.parse(s.ends_at) <= now.getTime())) index = 1;
  const pick = usable[index];
  const shifts = today.filter(s => worksService(s.starts_at, pick.name, settings));
  const firstIn = shifts.length ? Math.min(...shifts.map(s => minuteOfDay(new Date(s.starts_at)))) : null;
  return {name: pick.name, opens: pick.opens, firstIn, shifts, later: index < usable.length - 1 ? usable[usable.length - 1] : null};
}

/** "5:00 PM" from minutes after midnight. */
export function clockOf(minutes: number) {
  const d = new Date(2026, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return d.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
}

/** "in 45 min", "in 1 h 15 min", or "" when it's more than three hours off or already past. */
export function inHowLong(now: Date, minutes: number) {
  const left = minutes - minuteOfDay(now);
  if (left <= 0 || left > 180) return "";
  const h = Math.floor(left / 60), m = left % 60;
  return h ? (m ? `in ${h} h ${m} min` : `in ${h} h`) : `in ${m} min`;
}
