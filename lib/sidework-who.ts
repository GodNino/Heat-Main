// Who a side work job can be for (Setup > For, and New job on Side work): front of house only, any position (Gaby,
// Dec 29). The keys are the ones saved on the job (sidework-plan.ts, positionKey).
import { FOH_POSITIONS, eventRole, isKitchen } from "./schedule.ts";
import { isHelper, isServer, positionKey, roleOf, type SideRoles } from "./sidework-plan.ts";

export type WhoOption = {key: string; label: string};
type Settings = SideRoles & {kitchen_positions?: string[] | null};
const NAMED: Record<string, string> = {server: "Servers", sa: "S.A.s", runner: "Runners", host: "Hosts"};

/** Front of house: everybody whose position isn't a kitchen one here ("Sushi 1", "Grill" and the like count as kitchen).
 *  A position the restaurant counts as a server or an S.A. is front of house whatever its name ("Sushi bar server"). */
export const isFOH = (position: string, settings: Settings = {}) => {
  const kitchen = {kitchen_positions: settings.kitchen_positions ?? null};
  return roleOf(position, settings) ? !isKitchen(position, kitchen) : eventRole(position, kitchen) !== "Kitchen";
};

/** "Bartender" → "Bartenders", "Captain" → "Captains"; a name that already ends in s stays. */
const plural = (name: string) => /s$/i.test(name) ? name : /(ch|sh|x)$/i.test(name) ? `${name}es` : `${name}s`;
/** What a key is called on screen. names: the positions in use here, for how the restaurant writes its own. */
export function whoLabel(key: string, names: string[] = []) {
  const written = [...FOH_POSITIONS, ...names].find(n => positionKey(n) === key);
  return NAMED[key] ?? plural(written?.trim() ?? key.charAt(0).toUpperCase() + key.slice(1));
}

/** Every choice, in order: servers, S.A.s, runners, hosts, then the rest. Managers give the jobs, so they aren't here. */
export function whoOptions(settings: Settings = {}, names: string[] = []): WhoOption[] {
  const keys = ["server", "sa", "runner", "host"];
  for (const name of [...FOH_POSITIONS, ...names]) {
    const key = positionKey(name);
    if (!key || keys.includes(key) || /manager|\bgm\b|owner/i.test(name) || !isFOH(name, settings)) continue;
    // A position this restaurant counts as a server or an S.A. is already in those (a busser can also be picked alone).
    if (isServer(name) || roleOf(name, settings) === "server" || ((isHelper(name) || roleOf(name, settings) === "sa") && !/busser/i.test(name))) continue;
    keys.push(key);
  }
  return keys.map(key => ({key, label: whoLabel(key, names)}));
}

/** "Servers", "Servers and S.A.s", "Servers, S.A.s, Runners". */
export const whoWords = (keys: string[], names: string[] = []) => keys.length === 2 ? keys.map(k => whoLabel(k, names)).join(" and ") : keys.map(k => whoLabel(k, names)).join(", ");
