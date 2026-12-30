// The saved side work jobs, read and saved the same way by Setup and Side work. Until database update 106 is run the
// jobs have no list of positions: they are for servers or S.A.s, and the During reminders are still in the running list.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Phase, Role, RuledJob } from "./sidework-plan";

const COLUMNS = "id, name, group_name, steps, sort_order, phase, role, who, days, due_by";
/** ready: 106 is in, so the running list isn't used any more. */
export async function readJobs(db: SupabaseClient, restaurantId: string) {
  const read = (columns: string) => db.from("checklist_jobs").select(columns).eq("restaurant_id", restaurantId).eq("archived", false);
  const now = await read(`${COLUMNS}, positions`);
  const ready = !now.error, result = ready || !/positions/.test(now.error.message) ? now : await read(COLUMNS);
  return {jobs: (result.data ?? []) as unknown as RuledJob[], error: result.error, ready};
}

export const NEEDS_106 = "Picking other positions needs database update 106.";
/** What to save for who a job is for. Null when the database can't keep it yet (before 106). */
export function whoValues(phase: Phase, list: string[], ready: boolean): {role: Role; positions?: string[]} | null {
  const role: Role = list.includes("sa") && !list.includes("server") ? "sa" : "server";
  if (ready) return {role, positions: list};
  const plain = phase === "during" ? list.length === 2 && list.includes("server") && list.includes("sa") : list.length === 1 && list[0] === role;
  return plain ? {role} : null;
}
