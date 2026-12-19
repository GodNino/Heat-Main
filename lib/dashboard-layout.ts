// The manager's own Today tab (Gaby, Dec 19; mockups/dashboard-edit.html, migration 097): the cards that can
// move, in their usual order, and how a saved layout is applied. Important notices and Needs you (urgent
// reports) are not here: they always stay at the top.

export type TodayCardKey = "messages" | "before" | "week" | "figures" | "event" | "more";

export const TODAY_CARDS: {key: TodayCardKey; name: string; what: string}[] = [
  {key: "messages", name: "New messages", what: "Unread direct messages, when there are any"},
  {key: "before", name: "Before the shift", what: "What's missing for the next service"},
  {key: "week", name: "Your next shift", what: "Your shifts this week"},
  {key: "figures", name: "Today in numbers", what: "Working, hours, covers and sales"},
  {key: "event", name: "Today's event", what: "When there's an event today"},
  {key: "more", name: "More about today", what: "Timeline, team, last night"},
];

const KEYS = TODAY_CARDS.map(card => card.key);
const isKey = (key: string): key is TodayCardKey => (KEYS as string[]).includes(key);

export type TodayLayout = {order: TodayCardKey[]; hidden: TodayCardKey[]};
export const DEFAULT_LAYOUT: TodayLayout = {order: KEYS, hidden: []};

// A saved row from the database, cleaned: unknown keys dropped, repeats dropped, and any card the saved order
// doesn't know about (added to the app later) put back at its usual place.
export function layoutFrom(saved: {card_order?: string[] | null; hidden?: string[] | null} | null | undefined): TodayLayout {
  const known = [...new Set((saved?.card_order ?? []).filter(isKey))];
  const order = [...known];
  KEYS.forEach((key, usual) => {
    if (order.includes(key)) return;
    const before = KEYS.slice(0, usual).reverse().find(k => order.includes(k));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, key);
  });
  const hidden = [...new Set((saved?.hidden ?? []).filter(isKey))];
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
