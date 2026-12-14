// When each part of a shift's side work is due, from the time the service opens (Services, 078).
// Opening jobs are due half an hour before the doors open; during-the-shift jobs run from the opening;
// closing jobs are after close. With no opening time saved, the parts have no times at all.
// Pure functions, shared by the team member's Side work screen and the manager's Tonight board.

import { servicesOn, type ServiceSettings } from "./services.ts";
import type { Phase } from "./sidework-plan.ts";

/** Opening side work is due this many minutes before the doors open. */
export const OPENING_LEAD = 30;

/** The words for each part of the shift, in the order of a shift. */
export const PHASE_TITLES: [Phase, string][] = [["opening", "Before service"], ["during", "During service"], ["closing", "After close"]];

/** Minutes after midnight → "4:30" (12-hour, no am/pm: the restaurant knows which). */
export function clockOf(minutes: number) {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60) % 12 || 12;
  return `${h}:${String(m % 60).padStart(2, "0")}`;
}

/** When the doors open for one service on one day, in minutes after midnight, or null when not saved. */
export function opensAt(day: Date, service: string, settings: ServiceSettings): number | null {
  return servicesOn(day, settings).find(s => s.name === service)?.opens ?? null;
}

/** The short time line beside each part of the shift: "by 4:30", "from 5:00", or "" with no saved time. */
export function phaseTime(phase: Phase, opens: number | null) {
  if (opens === null) return "";
  return phase === "opening" ? `by ${clockOf(opens - OPENING_LEAD)}` : phase === "during" ? `from ${clockOf(opens)}` : "";
}

/** An opening job not done after its time is late (today only, and only with a saved opening time). */
export function isLate(phase: Phase, done: boolean, opens: number | null, now: Date, today: boolean) {
  if (done || !today || opens === null || phase !== "opening") return false;
  return now.getHours() * 60 + now.getMinutes() > opens - OPENING_LEAD;
}

/** The part of the shift happening now: before the opening time it's opening, then during (closing is never "now"
 *  on its own: nobody knows when the last table leaves). Null with no saved time or on another day. */
export function phaseNow(opens: number | null, now: Date, today: boolean): Phase | null {
  if (!today || opens === null) return null;
  return now.getHours() * 60 + now.getMinutes() < opens ? "opening" : "during";
}

/** "Doors open in 25 min" / "in 1 h 5 min", or "" once they're open (or with no saved time). */
export function doorsOpenIn(opens: number | null, now: Date) {
  if (opens === null) return "";
  const left = opens - (now.getHours() * 60 + now.getMinutes());
  if (left <= 0) return "";
  const h = Math.floor(left / 60), m = left % 60;
  return `Doors open in ${h ? `${h} h ` : ""}${h && !m ? "" : `${m} min`}`.trim();
}

/** Steps worth showing: a job made on Tonight has its own name as its one step, which says nothing new. */
export function realSteps(title: string, steps: string[]) {
  return steps.length === 1 && steps[0].trim().toLowerCase() === title.trim().toLowerCase() ? [] : steps;
}

// Side work for someone who usually doesn't get it (Team › Side work, 081). until is the last day ("YYYY-MM-DD")
// or null for always; undefined means it isn't on. On for a day when there's no end or the end hasn't passed.
export function extraOn(until: string | null | undefined, day: string) {
  if (until === undefined) return false;
  return until === null || until >= day;
}
// "until Jan 31" for the line under their name; "" when it's always on.
export function untilText(until: string | null | undefined) {
  if (!until) return "";
  const [y, m, d] = until.split("-").map(Number);
  return `until ${new Date(y, m - 1, d).toLocaleDateString("en-US", {month: "short", day: "numeric"})}`;
}
