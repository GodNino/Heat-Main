// Time off that waits for this manager: one rule for the Home notice, the dashboard, the Time off tab's
// number and the list itself, so a notice never leads to an empty list.
// Waiting = still pending, not your own, for someone on a side you schedule, and not over yet.
// Pending requests whose days have passed are "past, never answered": listed apart, never counted.
import type { SupabaseClient } from "@supabase/supabase-js";
import { canSchedule, dayKey, type ScheduleAccess, type ScheduleSettings, type TimeOff } from "./schedule.ts";

type Who = {userId: string; access: ScheduleAccess; settings: Pick<ScheduleSettings, "kitchen_positions">; roles: Map<string, string>};

// Requests this person decides: not their own, and on their side (the list's rule; an unknown role counts as front of house).
export function decidable<T extends Pick<TimeOff, "user_id">>(requests: T[], who: Who) {
  return requests.filter(r => r.user_id !== who.userId && canSchedule(who.roles.get(r.user_id) ?? "Server", who.access, who.settings));
}

// Pending and still to come (or today) vs. pending with every day already gone.
export function splitPending<T extends Pick<TimeOff, "status" | "ends_on">>(requests: T[], today: string) {
  const pending = requests.filter(r => r.status === "pending");
  return {waiting: pending.filter(r => r.ends_on >= today), past: pending.filter(r => r.ends_on < today)};
}

// The requests waiting for this person. Asks for more (access, sides, roles) only when it has to.
export type WaitingRequest = Pick<TimeOff, "user_id" | "starts_on" | "ends_on">;
export async function timeOffWaiting(db: SupabaseClient, restaurantId: string): Promise<WaitingRequest[]> {
  const {data: session} = await db.auth.getSession();
  const userId = session.session?.user.id ?? "";
  const today = dayKey(new Date());
  const {data, error} = await db.from("time_off_requests").select("user_id, status, starts_on, ends_on")
    .eq("restaurant_id", restaurantId).eq("status", "pending").gte("ends_on", today).neq("user_id", userId);
  if (error || !data?.length) return [];
  const mine = await db.rpc("my_access", {rid: restaurantId});
  const list = (mine.data ?? []) as string[];
  const access: ScheduleAccess = {all: list.includes("team"), foh: list.includes("schedule_foh"), kitchen: list.includes("schedule_boh")};
  if (access.all) return data as WaitingRequest[];
  const [settings, team] = await Promise.all([
    db.from("schedule_settings").select("kitchen_positions").eq("restaurant_id", restaurantId).maybeSingle(),
    db.rpc("schedule_team", {rid: restaurantId}),
  ]);
  const roles = new Map(((team.data ?? []) as {user_id: string; role: string}[]).map(p => [p.user_id, p.role]));
  return decidable(data as WaitingRequest[], {userId, access, settings: {kitchen_positions: (settings.data?.kitchen_positions as string[] | null) ?? null}, roles});
}
export const countTimeOffWaiting = async (db: SupabaseClient, restaurantId: string) => (await timeOffWaiting(db, restaurantId)).length;
