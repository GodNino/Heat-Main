// A published shift a manager is changing (database update 100): until the change is published, the person keeps
// seeing the shift as it was, marked "being changed". Before the update the list is empty and nothing breaks.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Shift } from "./schedule.ts";

export async function changingShifts(client: SupabaseClient, restaurantId: string, from: Date, to: Date, userId?: string): Promise<Shift[]> {
  try {
    const {data, error} = await client.rpc("changing_shifts", {rid: restaurantId, from_ts: from.toISOString(), to_ts: to.toISOString()});
    if (error || !Array.isArray(data)) return [];
    return (data as Omit<Shift, "restaurant_id" | "note" | "published">[]).filter(s => !userId || s.user_id === userId)
      .map(s => ({...s, restaurant_id: restaurantId, note: "", published: true, changing: true}));
  } catch { return []; }
}
export const withChanging = (published: Shift[], changing: Shift[]) =>
  [...published, ...changing.filter(c => !published.some(p => p.id === c.id))].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
/** The next shift that hasn't ended, counting the ones being changed. */
export const nextShift = (published: Shift[], changing: Shift[], now = Date.now()): Shift | null =>
  withChanging(published, changing).find(s => Date.parse(s.ends_at) > now) ?? null;
