import { test } from "node:test";
import assert from "node:assert/strict";
import { cardWidths, placeTour, type Box } from "../lib/tour-place.ts";

const SCREENS = [[320, 568], [375, 667], [390, 844], [768, 1024], [844, 390], [1024, 768], [1280, 720], [1442, 811], [1920, 1080], [2560, 1440]];
// About as tall as the longest step: its words wrap more in a narrower card.
const card = (width: number) => ({width, height: Math.round(110 + 46000 / width)});
const place = (W: number, H: number, target: Box, menu = false, header = 69) => {
  const widths = cardWidths({width: W, height: H});
  return placeTour({screen: {width: W, height: H}, header, target, menu, beside: card(widths.beside), dock: card(widths.dock)});
};

test("on every screen the card stays inside it and never covers what it explains", () => {
  for (const [W, H] of SCREENS) for (const w of [60, 300, W * .6, W - 32]) for (const h of [30, 150, H * .5, H * .9, H * 3])
    for (const x of [16, W - 16 - w]) for (const y of [80, H / 2 - h / 2, H - 20 - h]) {
      const {card: c, spot, side} = place(W, H, {top: y, left: x, width: w, height: h});
      const high = side === "dock" ? card(cardWidths({width: W, height: H}).dock).height : card(cardWidths({width: W, height: H}).beside).height;
      const where = `${W}x${H} target ${[x, y, w, h].map(Math.round)} ${side}`;
      assert.ok(c.left >= 15 && c.left + c.width <= W - 15, `sideways: ${where}`);
      if (high <= H - 32) assert.ok(c.top >= 15 && c.top + high <= H - 15, `up or down: ${where}`);
      // Nothing of it in sight: app/tour.tsx scrolls it up and asks again.
      if (!spot!.height) {assert.equal(side, "dock", where); continue;}
      assert.ok(spot && !(c.left < spot.left + spot.width && c.left + c.width > spot.left && c.top < spot.top + spot.height && c.top + high > spot.top), `covers it: ${where}`);
    }
});

test("the side menu is highlighted from top to bottom, with the card beside it", () => {
  const {spot, side, card: c} = place(1442, 811, {top: 0, left: 0, width: 225, height: 811}, true, 0);
  assert.deepEqual(spot, {top: 4, left: 4, width: 227, height: 803});
  assert.equal(side, "right");
  assert.ok(c.left > 231);
});

test("something short gets the card under it, or over it at the bottom of the screen", () => {
  assert.equal(place(1442, 811, {top: 100, left: 300, width: 200, height: 30}).side, "below");
  assert.equal(place(1442, 811, {top: 760, left: 300, width: 200, height: 30}).side, "above");
});

test("the card grows with the screen", () => {
  const widths = SCREENS.map(([W, H]) => cardWidths({width: W, height: H}).beside);
  assert.ok(widths[8] > widths[6] && widths[9] > widths[8]);
  for (const [i, [W]] of SCREENS.entries()) assert.ok(widths[i] <= W - 32);
});
