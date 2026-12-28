// The manager's own Today tab (Gaby, Dec 19; mockups/dashboard-edit.html, migration 097): the cards that can
// move, in their usual order, and how a saved layout is applied. Important notices and Needs you (urgent
// reports) are not here: they always stay at the top.

export type TodayCardKey = "messages" | "tonight" | "night" | "week" | "more";

export const TODAY_CARDS: {key: TodayCardKey; name: string; what: string}[] = [
  {key: "messages", name: "New messages", what: "Unread direct messages, when there are any"},
  {key: "tonight", name: "Tonight", what: "Who's working, events, 86 and side work"},
  {key: "night", name: "Last night", what: "When there's a shift report"},
  {key: "week", name: "Your next shift", what: "Your shifts this week"},
  {key: "more", name: "More about today", what: "Timeline and team"},
];

const KEYS = TODAY_CARDS.map(card => card.key);
const isKey = (key: string): key is TodayCardKey => (KEYS as string[]).includes(key);

// Layouts saved before Dec 28 name the older cards: "Before the shift" and "Today's event" became Tonight, and
// "Today in numbers" became Last night. Tonight is only hidden for someone who had hidden both of its cards.
const OLD: Record<string, TodayCardKey> = {before: "tonight", event: "tonight", figures: "night"};
const now = (key: string) => OLD[key] ?? key;

export type TodayLayout = {order: TodayCardKey[]; hidden: TodayCardKey[]};
export const DEFAULT_LAYOUT: TodayLayout = {order: KEYS, hidden: []};

// A saved row from the database, cleaned: unknown keys dropped, repeats dropped, and any card the saved order
// doesn't know about (added to the app later) put back at its usual place.
export function layoutFrom(saved: {card_order?: string[] | null; hidden?: string[] | null} | null | undefined): TodayLayout {
  const known = [...new Set((saved?.card_order ?? []).map(now).filter(isKey))];
  const order = [...known];
  KEYS.forEach((key, usual) => {
    if (order.includes(key)) return;
    const before = KEYS.slice(0, usual).reverse().find(k => order.includes(k));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, key);
  });
  const off = saved?.hidden ?? [];
  const hidden = [...new Set(off.filter(key => OLD[key] !== "tonight" || (off.includes("before") && off.includes("event"))).map(now).filter(isKey))];
  return {order, hidden};
}

// The cards to show, top to bottom.
export const shownCards = (layout: TodayLayout) => layout.order.filter(key => !layout.hidden.includes(key));

export function moveCard(order: TodayCardKey[], from: number, to: number): TodayCardKey[] {
  if (from === to || from < 0 || from >= order.length) return order;
  const next = [...order];
  const [card] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, card);
  return next;
}

export const isDefault = (layout: TodayLayout) => !layout.hidden.length && layout.order.every((key, i) => key === KEYS[i]);
