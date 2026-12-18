// A training for the whole team (or a group) on the schedule (migration 090). Kept free of React and
// Supabase so the screen and the tests share one copy.
// The hours are paid (Diego, Dec 2026): they count toward each person's week, and time already inside
// one of their own shifts counts once.

import { countsHours, isKitchen, type ScheduleSettings, type Shift } from "./schedule.ts";

export type Audience = "everyone" | "foh" | "boh" | "positions" | "people";
export type TeamTraining = {
  id: string;
  restaurant_id: string;
  title: string;
  place: string;
  note: string;
  audience: Audience;
  positions: string[];
  starts_at: string;
  ends_at: string;
  published: boolean;
  /** Who goes (schedule_training_people), filled in by the screen. */
  people: string[];
};
export type Member = {user_id: string; role: string};

export const AUDIENCES: [Audience, string][] = [["everyone", "Everyone"], ["foh", "Front of house"], ["boh", "Kitchen"], ["positions", "Pick positions"], ["people", "Pick people"]];

// Who a training is for, from the chips on the sheet.
export function invitedPeople(audience: Audience, team: Member[], settings: ScheduleSettings, positions: string[], picked: string[]) {
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  switch (audience) {
    case "everyone": return team.map(p => p.user_id);
    case "foh": return team.filter(p => !isKitchen(p.role, settings)).map(p => p.user_id);
    case "boh": return team.filter(p => isKitchen(p.role, settings)).map(p => p.user_id);
    case "positions": return team.filter(p => positions.some(job => same(job, p.role))).map(p => p.user_id);
    case "people": return team.filter(p => picked.includes(p.user_id)).map(p => p.user_id);
  }
}

const span = (a: {starts_at: string; ends_at: string}) => [Date.parse(a.starts_at), Date.parse(a.ends_at)] as const;

// The paid hours a training adds for one person: its length, less the part inside their own shifts.
export function trainingExtraHours(training: Pick<TeamTraining, "starts_at" | "ends_at">, theirShifts: Shift[]) {
  const [from, to] = span(training);
  let inside = 0;
  for (const shift of theirShifts) {
    if (!countsHours(shift)) continue;
    const [a, b] = span(shift);
    inside += Math.max(0, Math.min(to, b) - Math.max(from, a));
  }
  return Math.max(0, to - from - inside) / 3_600_000;
}

// Training hours per person for the week, to add to their shift hours.
export function trainingHoursByPerson(trainings: TeamTraining[], shifts: Shift[]) {
  const hours = new Map<string, number>();
  for (const training of trainings) for (const uid of training.people) {
    const extra = trainingExtraHours(training, shifts.filter(s => s.user_id === uid));
    if (extra > 0) hours.set(uid, (hours.get(uid) ?? 0) + extra);
  }
  return hours;
}

// "Everyone", "Kitchen", "Server, Bartender" or "4 people": the band's second line.
export function audienceText(training: Pick<TeamTraining, "audience" | "positions" | "people">) {
  if (training.audience === "positions" && training.positions.length) return training.positions.join(", ");
  if (training.audience === "people") return training.people.length === 1 ? "1 person" : `${training.people.length} people`;
  return AUDIENCES.find(([key]) => key === training.audience)?.[1] ?? "Everyone";
}
