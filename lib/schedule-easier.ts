// The easier schedule (Gaby, Dec 2026, database update 100): how many people work each service and where it's
// short, the one-tap shifts, saved weeks, who is free, and what Publish is about to send. No React here, so the
// screen and the tests share one copy.
import {
  approvedOffOn, atTime, clock, countsHours, dayBlocks, dayKey, kindOf, shiftTimes, shiftWarnings, weekDays,
  type ScheduleSettings, type Shift, type ShiftKind, type StaffNeeds, type TimeOff, type Unavailability,
} from "./schedule.ts";
import { isDaytime, serviceForStart, servicesOn } from "./services.ts";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** 0 is the daytime service (Lunch or Brunch), 1 is Dinner. */
export type Half = 0 | 1;
export const halfOf = (shift: Pick<Shift, "starts_at">, settings: ScheduleSettings): Half => isDaytime(serviceForStart(shift.starts_at, settings)) ? 0 : 1;
/** Someone on a double (they start in the daytime and are still there two hours into dinner) counts in both. */
export function halvesOf(shift: Pick<Shift, "starts_at" | "ends_at">, settings: ScheduleSettings): Half[] {
  if (halfOf(shift, settings) === 1) return [1];
  const start = new Date(shift.starts_at);
  const dinner = servicesOn(start, settings).find(s => s.name === "Dinner");
  if (!dinner) return [0];
  const opens = dinner.opens ?? (settings.dinner_starts ?? 16) * 60 + 60;
  const reaches = atTime(start, "00:00").getTime() + (opens + 120) * 60_000;
  return Date.parse(shift.ends_at) >= reaches ? [0, 1] : [0];
}
/** What a day calls its daytime service. */
export const daytimeName = (day: Date, settings: ScheduleSettings) => servicesOn(day, settings).find(s => isDaytime(s.name))?.name ?? "Lunch";

export type Short = {half: Half; position: string; have: number; need: number};
export type Coverage = {people: [number, number]; short: Short[]};
/** How many people work each half of a day, and the positions with fewer than they need. Someone scheduled on
 *  their approved day off doesn't count: that shift still has to be fixed. */
export function coverageOf(day: Date, shifts: Shift[], settings: ScheduleSettings, timeOff: TimeOff[], inSide: (position: string) => boolean = () => true): Coverage {
  const key = dayKey(day);
  const on = shifts.filter(s => dayKey(new Date(s.starts_at)) === key && countsHours(s) && !approvedOffOn(s.user_id, key, timeOff));
  const working = (half: Half, position?: string) => new Set(on.filter(s => halvesOf(s, settings).includes(half) && (!position || same(s.position, position))).map(s => s.user_id)).size;
  const needs = settings.staff_needs?.[String(day.getDay())] ?? {};
  const served = servicesOn(day, settings);
  const short: Short[] = [];
  for (const half of [0, 1] as Half[]) {
    if (!served.some(s => isDaytime(s.name) === (half === 0))) continue;
    for (const [position, pair] of Object.entries(needs)) {
      if (!pair[half] || !inSide(position)) continue;
      const have = working(half, position);
      if (have < pair[half]) short.push({half, position, have, need: pair[half]});
    }
  }
  return {people: [working(0), working(1)], short};
}

// How many you need, set for three kinds of day and stored by weekday.
export const NEED_GROUPS = [{key: "week", label: "Mon – Thu", days: [1, 2, 3, 4]}, {key: "peak", label: "Fri and Sat", days: [5, 6]}, {key: "sunday", label: "Sunday", days: [0]}] as const;
export const needOf = (needs: StaffNeeds | null, day: number, position: string): [number, number] => {
  const row = needs?.[String(day)] ?? {};
  const key = Object.keys(row).find(k => same(k, position));
  return key ? row[key] : [0, 0];
};
export function withNeed(needs: StaffNeeds | null, days: readonly number[], position: string, half: Half, count: number): StaffNeeds {
  const next: StaffNeeds = {...(needs ?? {})};
  for (const day of days) {
    const pair = [...needOf(needs, day, position)] as [number, number];
    pair[half] = Math.max(0, Math.min(99, count));
    const row = Object.fromEntries(Object.entries(next[String(day)] ?? {}).filter(([k]) => !same(k, position)));
    if (pair[0] || pair[1]) row[position] = pair;
    if (Object.keys(row).length) next[String(day)] = row; else delete next[String(day)];
  }
  return next;
}

/** The shifts offered with one tap: the restaurant's quick shifts, or Lunch, Dinner and Double. */
export type Choice = {name: string; start: string; end: string};
export function quickChoices(settings: Pick<ScheduleSettings, "shift_presets">): Choice[] {
  if (settings.shift_presets.length) return settings.shift_presets.slice(0, 6);
  return [{name: "Lunch", start: "11:00", end: "17:00"}, {name: "Dinner", start: "17:00", end: "23:00"}, {name: "Double", start: "11:00", end: "23:00"}];
}
/** The quick shift that fits a half of the day; the first one when none does. */
export function choiceFor(half: Half, day: Date, settings: ScheduleSettings): Choice {
  const all = quickChoices(settings);
  return all.find(c => halfOf({starts_at: atTime(day, c.start).toISOString()}, settings) === half) ?? all[0];
}

/** Whether this shift would be fine for this person: nothing overlaps and they're not off. */
export const fits = (shift: Shift, userId: string, shifts: Shift[], unavailable: Unavailability[], timeOff: TimeOff[]) =>
  !shiftWarnings({...shift, user_id: userId}, shifts, unavailable, timeOff).length;
/** Nobody's shift, and no time off (asked or approved) or all-day "can't work" on that day. */
export function freeThatDay<P extends {user_id: string}>(people: P[], day: Date, shifts: Shift[], unavailable: Unavailability[], timeOff: TimeOff[]) {
  const key = dayKey(day), busy = new Set(shifts.filter(s => dayKey(new Date(s.starts_at)) === key).map(s => s.user_id));
  return people.filter(p => !busy.has(p.user_id) && !dayBlocks(p.user_id, day, unavailable, timeOff).some(b => b.label === "All day"));
}

// Saved weeks: by weekday and local time, so they fit any week, whatever day it starts on.
export type SavedShift = {user_id: string; position: string; weekday: number; start: string; minutes: number; shift_kind?: ShiftKind | null; on_call?: boolean};
export type SavedWeek = {id: string; name: string; shifts: SavedShift[]};
export const toSaved = (shifts: Shift[]): SavedShift[] => shifts.map(s => {
  const from = new Date(s.starts_at);
  return {user_id: s.user_id, position: s.position, weekday: from.getDay(), start: clock(from), minutes: Math.round((Date.parse(s.ends_at) - from.getTime()) / 60_000),
    ...(kindOf(s.shift_kind) ? {shift_kind: kindOf(s.shift_kind)} : {}), ...(s.on_call ? {on_call: true} : {})};
});
export function fromSaved(saved: SavedShift[], start: Date, restaurantId: string) {
  const days = weekDays(start);
  return saved.flatMap(s => {
    const day = days.find(d => d.getDay() === s.weekday);
    if (!day || !/^\d\d:\d\d$/.test(s.start) || !(s.minutes > 0 && s.minutes <= 960)) return [];
    const from = atTime(day, s.start);
    // By the clock, so a week with a time change keeps its closing times.
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate(), from.getHours(), from.getMinutes() + s.minutes);
    return [{restaurant_id: restaurantId, user_id: s.user_id, position: s.position, note: "", ...(kindOf(s.shift_kind) ? {shift_kind: kindOf(s.shift_kind)!} : {}), ...(s.on_call ? {on_call: true} : {}),
      starts_at: from.toISOString(), ends_at: to.toISOString()}];
  });
}
/** Any week's shifts, moved onto the week that starts on `start`. */
export const ontoWeek = (shifts: Shift[], start: Date, restaurantId: string) => fromSaved(toSaved(shifts), start, restaurantId);

/** The rows for one quick shift on several days. */
export function shiftsOn(days: Date[], choice: Pick<Choice, "start" | "end">, who: {restaurant_id: string; user_id: string; position: string}) {
  return days.map(day => { const {from, to} = shiftTimes(day, choice.start, choice.end); return {...who, starts_at: from.toISOString(), ends_at: to.toISOString()}; });
}

/** What Publish is about to tell people: each draft, whether it's new, changed or handed over. */
export type ReviewLine = {shift: Shift; kind: "new" | "changed" | "moved"};
export function reviewOf(drafts: Shift[]): {lines: ReviewLine[]; people: string[]} {
  const lines = [...drafts].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map(shift => ({shift, kind: !shift.was ? "new" as const : shift.was.user_id !== shift.user_id ? "moved" as const : "changed" as const}));
  return {lines, people: [...new Set(lines.flatMap(l => l.shift.was ? [l.shift.user_id, l.shift.was.user_id] : [l.shift.user_id]))]};
}

/** "Server" → "Servers", for headings and "2 of 4 servers". Names that don't take an s ("Sushi 1", "Kitchen") stay as written. */
export const manyOf = (position: string) => /(er|or|ist|ant|ost|ier|back|chef|cook|captain)$/i.test(position.trim()) ? `${position.trim()}s` : position.trim();
/** "2 of 4 servers", the biggest gap first; "+1" when more positions are short. */
export function shortWords(short: Short[], all = false) {
  const sorted = [...short].sort((a, b) => (b.need - b.have) - (a.need - a.have));
  const words = (s: Short) => `${s.have} of ${s.need} ${(s.need === 1 ? s.position.trim() : manyOf(s.position)).toLowerCase()}`;
  return all ? sorted.map(words) : sorted.length ? [`${words(sorted[0])}${sorted.length > 1 ? ` +${sorted.length - 1}` : ""}`] : [];
}
