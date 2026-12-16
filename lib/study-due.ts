// Helpers for the day-before reminder of assigned study (app/api/study-reminders).
export type Assignment = {id: string; restaurant_id: string; user_id: string; menu_item_id: string; due_on: string; created_at: string};
export type Attempt = {user_id: string; menu_item_id: string; correct: number; total: number; menu_updated_at: string; created_at: string};

// The calendar day in a time zone, as YYYY-MM-DD, a number of days from now.
export function dayIn(timeZone: string, plusDays: number, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone, year: "numeric", month: "2-digit", day: "2-digit"}).format(now);
  const d = new Date(`${parts}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + plusDays);
  return d.toISOString().slice(0, 10);
}

// Passed after it was assigned, on the dish's current quiz: the newest such attempt is 80% or better.
export function isDone(a: Assignment, attempts: Attempt[], itemUpdatedAt: string | undefined) {
  const after = attempts.filter(t => t.user_id === a.user_id && t.menu_item_id === a.menu_item_id && t.created_at > a.created_at
    && itemUpdatedAt !== undefined && new Date(t.menu_updated_at).getTime() === new Date(itemUpdatedAt).getTime())
    .sort((x, y) => y.created_at.localeCompare(x.created_at));
  return !!after[0] && after[0].total > 0 && after[0].correct / after[0].total >= 0.8;
}

