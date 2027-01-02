// Where the guided tour puts its highlight and its card (drawn by app/tour.tsx). Only sums, so
// tests/tour-place.test.ts can try every screen size.
//
// The highlight covers everything the step explains, as far as it is on the screen. The card never covers it:
// it goes beside something tall, under or over something short, and beside an entry of the side menu. When there
// is no room around it, the card sits at the bottom and the highlight ends where the card starts; something
// low on a page that can't scroll further gets it at the top, where it hides nothing.
export type Box = {top: number; left: number; width: number; height: number};
type Size = {width: number; height: number};
export type Place = {side: "right" | "left" | "below" | "above" | "dock" | "middle"; card: {top: number; left: number; width: number}; spot: Box | null};

const EDGE = 16, GAP = 12, PAD = 6, RIM = 4;
const between = (low: number, value: number, high: number) => Math.max(low, Math.min(value, Math.max(low, high)));

/** The card grows and shrinks with the screen. Docked it is wider, so it takes less height from what it explains;
 *  on a phone held sideways it takes the whole width. */
export function cardWidths({width, height}: Size) {
  const most = width - EDGE * 2;
  return {beside: Math.min(most, between(300, width * .25, 520)), dock: height < 480 ? most : Math.min(most, between(440, width * .55, 960)), middle: Math.min(most, between(320, width * .3, 560))};
}

export function placeTour({screen, header, target, beside, dock, menu = false}: {
  screen: Size;
  /** Bottom edge of the top bar: what is behind it can't be seen. 0 once it has scrolled away. */
  header: number;
  target: Box;
  /** The card's size at each width. */
  beside: Size; dock: Size;
  /** The target is in the side menu. */
  menu?: boolean;
}): Place {
  const {width: W, height: H} = screen;
  const top = Math.max(RIM, target.top - PAD, header > 0 ? header + RIM : 0), left = Math.max(RIM, target.left - PAD);
  const right = Math.min(W - RIM, target.left + target.width + PAD), bottom = Math.min(H - RIM, target.top + target.height + PAD);
  const spot: Box = {top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top)};
  // Something wider than the card gets it in the middle; something small, lined up with its left side.
  const across = (width: number) => between(EDGE, spot.width > width ? left + (spot.width - width) / 2 : left, W - EDGE - width);
  const level = between(EDGE, top, H - EDGE - beside.height);
  const at = (side: Place["side"], y: number, x: number): Place => ({side, card: {top: y, left: x, width: beside.width}, spot});
  const room = {
    right: right + GAP + beside.width <= W - EDGE && beside.height <= H - EDGE * 2,
    left: left - GAP - beside.width >= EDGE && beside.height <= H - EDGE * 2,
    below: bottom + GAP + beside.height <= H - EDGE,
    above: top - GAP - beside.height >= EDGE,
  };
  const order = menu || spot.height > H * .45 ? ["right", "left", "below", "above"] as const : ["below", "above", "right", "left"] as const;
  const side = order.find(s => room[s]);
  if (side === "right") return at(side, level, right + GAP);
  if (side === "left") return at(side, level, left - GAP - beside.width);
  if (side === "below") return at(side, bottom + GAP, across(beside.width));
  if (side === "above") return at(side, top - GAP - beside.height, across(beside.width));
  const low = H - EDGE - dock.height, high = EDGE + dock.height;
  const over = Math.min(bottom, low - GAP) - top, under = bottom - Math.max(top, high + GAP);
  const all = bottom - top;
  return over >= all || (under < all && (over >= under || over > H * .25))
    ? {side: "dock", card: {top: low, left: across(dock.width), width: dock.width}, spot: {...spot, height: Math.max(0, over)}}
    : {side: "dock", card: {top: EDGE, left: across(dock.width), width: dock.width}, spot: {...spot, top: bottom - Math.max(0, under), height: Math.max(0, under)}};
}
