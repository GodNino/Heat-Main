// Both sides of the house on one schedule (migration 077, mockup schedule-sides.html): front of house and
// the kitchen change each other's shifts, but each side publishes only its own. A change from the other
// side stays a draft marked "Changed by <name>" until that side publishes it.
import { canSchedule, isKitchen, type ScheduleAccess, type ScheduleSettings, type Shift } from "./schedule.ts";

type Settings = Pick<ScheduleSettings, "kitchen_positions">;
export type HouseSide = "all" | "foh" | "boh";

/** Whoever builds both sides (Team access, or both chips) publishes the side on screen; anyone else, theirs. */
export function publishSide(access: ScheduleAccess, onScreen: HouseSide): HouseSide {
  return access.all || (access.foh && access.kitchen) ? onScreen : "all";
}

/** The side the Publish button names: the one it will publish ("all" when it's both). */
export function publishLabelSide(access: ScheduleAccess, onScreen: HouseSide): HouseSide {
  if (access.all || (access.foh && access.kitchen)) return onScreen;
  return access.kitchen ? "boh" : "foh";
}

export function onSide(position: string, side: HouseSide, settings: Settings) {
  return side === "all" || isKitchen(position, settings) === (side === "boh");
}

/** The drafts Publish would publish: this person's own side, within the side on screen. */
export function publishable<T extends Pick<Shift, "position" | "published">>(shifts: T[], access: ScheduleAccess, onScreen: HouseSide, settings: Settings) {
  const side = publishSide(access, onScreen);
  return shifts.filter(s => !s.published && canSchedule(s.position, access, settings) && onSide(s.position, side, settings));
}

/** "Publish 3 FOH changes", "Publish 1 BOH change", "Publish 5 changes". */
export function publishLabel(count: number, side: HouseSide) {
  return `Publish ${count} ${side === "foh" ? "FOH " : side === "boh" ? "BOH " : ""}${count === 1 ? "change" : "changes"}`;
}

type Person = {user_id: string; name: string; role: string};
type Changed = Pick<Shift, "position" | "published"> & {changed_by?: string | null};

/** Who on the other side changed this draft, or null: someone else, whose own position is on the other side. */
export function changedFromOtherSide(shift: Changed, people: Person[], me: string, settings: Settings): Person | null {
  if (shift.published || !shift.changed_by || shift.changed_by === me) return null;
  const who = people.find(p => p.user_id === shift.changed_by);
  if (!who || isKitchen(who.role, settings) === isKitchen(shift.position, settings)) return null;
  return who;
}

/** My drafts on a side I don't publish: what "Tell the kitchen" / "Tell the floor" is about. */
export function myChangesForOtherSide<T extends Changed>(shifts: T[], me: string, access: ScheduleAccess, settings: Settings) {
  return shifts.filter(s => !s.published && s.changed_by === me && !canSchedule(s.position, access, settings));
}

/** A shift of the other side the team has seen can be changed, not deleted; a new draft can be deleted. */
export function mayDelete(shift: Pick<Shift, "position" | "published" | "was">, access: ScheduleAccess, settings: Settings) {
  return (!shift.published && !shift.was) || canSchedule(shift.position, access, settings);
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
