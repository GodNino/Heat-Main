// The Training badge on the dashboard counts only what this manager hasn't seen yet. Opening Training
// remembers each person's counts; somebody shows up again when they have more to review than last time.
export type ToReview = {user_id: string; under80: number; changed: number};
export type TrainingSeen = Record<string, {under80: number; changed: number}>;

export const newToReview = (people: readonly ToReview[], seen: TrainingSeen) =>
  people.filter(p => p.under80 > (seen[p.user_id]?.under80 ?? 0) || p.changed > (seen[p.user_id]?.changed ?? 0));

export const seenNow = (people: readonly ToReview[]): TrainingSeen =>
  Object.fromEntries(people.filter(p => p.under80 + p.changed > 0).map(p => [p.user_id, {under80: p.under80, changed: p.changed}]));

// Someone who retook a quiz has less to review: remember the lower number, so a new low score counts as new.
export const settleSeen = (people: readonly ToReview[], seen: TrainingSeen): TrainingSeen =>
  seenNow(people.filter(p => seen[p.user_id]).map(p => ({user_id: p.user_id, under80: Math.min(p.under80, seen[p.user_id].under80), changed: Math.min(p.changed, seen[p.user_id].changed)})));

// Kept on the device, per restaurant and per person: a shared office computer keeps each manager's own.
const seenKey = (restaurantId: string, userId: string) => `heat-seen-training:${restaurantId}:${userId}`;
export function readSeen(restaurantId: string, userId: string): TrainingSeen {
  try {
    const saved = JSON.parse(localStorage.getItem(seenKey(restaurantId, userId)) ?? "{}");
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved as TrainingSeen : {};
  } catch { return {}; }
}
export function writeSeen(restaurantId: string, userId: string, seen: TrainingSeen) {
  try { localStorage.setItem(seenKey(restaurantId, userId), JSON.stringify(seen)); } catch { /* storage is off: the badge clears until the next visit */ }
}
