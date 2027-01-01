// The screen someone was on, so a reload brings them back to it instead of Home (Gaby, Dec 28).
// Kept in this browser tab only (sessionStorage): closing HEAT and opening it again still starts on Home.
// One dish, one person or a half-written form is not remembered; the reload lands on the screen they belong to.
export type LastScreen = {user: string; restaurant: string; view: string; type: string; side: string};

const KEY = "heat-last-screen";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const store = (): Store | null => {
  try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; }
};

/** Only the same person's screen counts: someone else signing in on this tab starts on Home. */
export function readLastScreen(user: string, from: Store | null = store()): LastScreen | null {
  try {
    const saved = JSON.parse(from?.getItem(KEY) ?? "null") as Partial<LastScreen> | null;
    if (!saved || saved.user !== user) return null;
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    if (!text(saved.restaurant) || !text(saved.view)) return null;
    return {user, restaurant: text(saved.restaurant), view: text(saved.view), type: text(saved.type), side: text(saved.side)};
  } catch { return null; }
}

export function saveLastScreen(screen: LastScreen, to: Store | null = store()) {
  try { to?.setItem(KEY, JSON.stringify(screen)); } catch { /* private mode: a reload goes Home, as before */ }
}

export function clearLastScreen(from: Store | null = store()) {
  try { from?.removeItem(KEY); } catch { /* nothing was kept */ }
}

/** Which screens need which access. Anything not listed is open to everyone on the team. */
const NEEDS: Record<string, string[]> = {
  preshift: ["preshift"], reports: ["preshift", "team"], team: ["team"],
  "library-settings": ["library"], locations: ["library"], "dashboard-edit": ["library"], dashboard: ["library", "team"],
};

export function mayOpen(view: string, isOwner: boolean, access: readonly string[]): boolean {
  if (isOwner) return true;
  if (view === "assistant") return access.length > 0;
  const needs = NEEDS[view];
  return !needs || needs.some(area => access.includes(area));
}

/** The restaurant someone used last, kept on this device: opening HEAT again goes back to it, not to their oldest one. */
export function readLastRestaurant(user: string): string {
  try { return localStorage.getItem(`heat-last-restaurant:${user}`) ?? ""; } catch { return ""; }
}
export function saveLastRestaurant(user: string, restaurant: string) {
  try { localStorage.setItem(`heat-last-restaurant:${user}`, restaurant); } catch { /* private mode: the first one opens, as before */ }
}
