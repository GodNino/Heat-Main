// The two side work notifications that go out on their own (Dec 2026), and when:
//   * doors: when a service opens, everyone with a During service reminder hears what theirs is.
//   * approve: two hours before the doors, if nobody approved the side work yet, the managers hear about it.
// Pure rules, so they can be tested; app/api/sidework-alerts sends them.
import { servicesOn, worksService, type ServiceName, type ServiceSettings } from "./services.ts";

/** A notification that couldn't go out on time is still sent this many minutes later, and not after that. */
export const DOORS_WINDOW = 20;
export const APPROVE_BEFORE = 120;
/** Closer to the doors than this it's too late to be useful. */
const APPROVE_UNTIL = 30;

/** A moment as the restaurant's own clock shows it, whatever clock the server runs on. */
export function wallClock(zone: string, at: Date): Date {
  const part = (timeZone: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric"}).formatToParts(at).map(x => [x.type, Number(x.value)]));
    return new Date(p.year, p.month - 1, p.day, p.hour, p.minute);
  };
  try { return part(zone); } catch { return part("America/New_York"); }
}
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type SideworkAlert = {kind: "doors" | "approve"; day: string; service: ServiceName};
/** What's due right now at one restaurant. Without saved opening times (Services, 078) nothing is. */
export function alertsDue(settings: ServiceSettings, zone: string, at: Date): SideworkAlert[] {
  const now = wallClock(zone, at), minutes = now.getHours() * 60 + now.getMinutes(), day = dayOf(now);
  return servicesOn(now, settings).flatMap(({name, opens}): SideworkAlert[] => {
    if (opens === null) return [];
    if (minutes >= opens && minutes < opens + DOORS_WINDOW) return [{kind: "doors", day, service: name}];
    if (minutes >= opens - APPROVE_BEFORE && minutes < opens - APPROVE_UNTIL) return [{kind: "approve", day, service: name}];
    return [];
  });
}
/** Whether a published shift works that service, on the restaurant's clock. */
export const shiftWorks = (startsAt: string, zone: string, alert: SideworkAlert, settings: ServiceSettings) => {
  const start = wallClock(zone, new Date(startsAt));
  return dayOf(start) === alert.day && worksService(start.toISOString(), alert.service, settings);
};
