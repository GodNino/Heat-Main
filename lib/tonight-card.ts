// The Tonight card and the line about the day at the top of the manager's Dashboard (app/manager-today.tsx;
// mockup mockups/dashboard-tonight.html). Pure, so the words can be tested without a database.
import { guestCode, type GuestAllergy } from "./event-allergies.ts";
import { addDays, dayKey, eventRole, type ScheduleSettings } from "./schedule.ts";
import { nextUp, serviceAt, servicesOn, worksService, type CardShift, type ServiceName, type ServiceSettings } from "./services.ts";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The service the card shows: the one that's on or next, or the day's last one once everyone has gone home.
 *  null when the restaurant is closed that day. */
export type CardService = {name: ServiceName; opens: number | null; firstIn: number | null; shifts: CardShift[]; over: boolean};
export function cardService(now: Date, settings: ServiceSettings, today: CardShift[]): CardService | null {
  const up = nextUp(now, settings, today);
  if (up) return {name: up.name, opens: up.opens, firstIn: up.firstIn, shifts: up.shifts, over: false};
  const list = servicesOn(now, settings), last = list[list.length - 1];
  if (!last) return null;
  const name = settings.services ? last.name : today.length ? "Dinner" : serviceAt(now, settings);
  const shifts = today.filter(s => worksService(s.starts_at, name, settings));
  return {name, opens: list.find(s => s.name === name)?.opens ?? null, firstIn: null, shifts: shifts.length ? shifts : today, over: today.length > 0};
}

/** "6 servers · 4 S.A.s · 2 bar · 5 in the kitchen": floor positions by size, the kitchen (every station) as one. */
export function crewWords(shifts: CardShift[], settings: Pick<ScheduleSettings, "kitchen_positions">): string[] {
  const people = [...new Map(shifts.map(s => [s.user_id, s.position.trim()])).values()];
  const floor = new Map<string, number>();
  let kitchen = 0;
  for (const p of people) { if (eventRole(p, settings) === "Kitchen") kitchen++; else floor.set(p || "Other", (floor.get(p || "Other") ?? 0) + 1); }
  const word = (p: string, n: number) => {
    const name = /^[A-Z][a-z]/.test(p) ? p.toLowerCase() : p;
    return n > 1 && /(er|or|host|hostess|assistant|captain|s\.a\.|sa|busboy)$/i.test(name) ? `${name}${/ss$/i.test(name) ? "es" : "s"}` : name;
  };
  return [...[...floor].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([p, n]) => `${n} ${word(p, n)}`), ...(kitchen ? [`${kitchen} in the kitchen`] : [])];
}

/** The guests' allergies as chips: "2 shellfish allergies", "1 vegetarian". "2 people" in the note counts two. */
export function allergyChips(allergies: GuestAllergy[]): string[] {
  const by = new Map<string, {n: number; coded: boolean}>();
  for (const a of allergies) {
    const what = a.what.trim().replace(/\s*\b(allergy|allergies|allergic)\b\s*/gi, " ").trim().toLowerCase();
    if (!what) continue;
    const n = Number(a.who.match(/^\s*(\d+)\s*(?:$|people|persons?|guests?|pax|personas?|invitados?)/i)?.[1] ?? 1) || 1;
    const had = by.get(what);
    by.set(what, {n: (had?.n ?? 0) + n, coded: !!guestCode(a)});
  }
  return [...by].map(([what, {n, coded}]) => coded ? plural(n, `${what} allergy`, `${what} allergies`) : `${n} ${what}`);
}

/** The line under the restaurant's name: the first part stands out. */
export function dayLine(d: {working: number; events: number; out: number; posted: boolean | null}): string[] {
  return [d.working ? `${d.working} working` : "Nobody scheduled", d.events ? plural(d.events, "event", "events") : "No events",
    ...(d.out ? [plural(d.out, "dish out", "dishes out")] : d.posted === null ? [] : [d.posted ? "Pre-shift posted" : "Pre-shift not posted"])];
}

/** Whether a night should have a shift report: with saved services, any day the restaurant opens. */
export const opensOn = (day: string, settings: ServiceSettings) => servicesOn(new Date(`${day}T12:00:00`), settings).length > 0;

/** Past nights with no report, oldest first: this week's, and last night's even when the week starts today.
 *  Without saved services only nights someone worked count. */
export function missedNights(now: Date, weekStarts: Date, settings: ServiceSettings, reported: Set<string>, worked: Set<string>): string[] {
  const yesterday = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), -1);
  const out: string[] = [];
  for (let d = weekStarts < yesterday ? weekStarts : yesterday; d <= yesterday; d = addDays(d, 1)) {
    const key = dayKey(d);
    if (!reported.has(key) && (settings.services ? opensOn(key, settings) : worked.has(key))) out.push(key);
  }
  return out;
}
