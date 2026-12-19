import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, isDefault, layoutFrom, moveCard, shownCards } from "../lib/dashboard-layout.ts";

test("no saved layout is the usual order", () => {
  assert.deepEqual(layoutFrom(null), DEFAULT_LAYOUT);
  assert.ok(isDefault(layoutFrom(undefined)));
});

test("a saved order is kept; unknown and repeated keys are dropped", () => {
  const layout = layoutFrom({card_order: ["figures", "nope", "before", "figures", "messages", "week", "event", "more"], hidden: ["week", "nope"]});
  assert.deepEqual(layout.order, ["figures", "before", "messages", "week", "event", "more"]);
  assert.deepEqual(layout.hidden, ["week"]);
  assert.deepEqual(shownCards(layout), ["figures", "before", "messages", "event", "more"]);
});

test("a card missing from an older saved order goes back after its usual neighbour", () => {
  const layout = layoutFrom({card_order: ["more", "figures", "before", "week", "messages"], hidden: []});
  assert.deepEqual(layout.order, ["more", "figures", "event", "before", "week", "messages"]);
});

test("moving a card", () => {
  const order = DEFAULT_LAYOUT.order;
  assert.deepEqual(moveCard(order, 3, 0).slice(0, 2), ["figures", "messages"]);
  assert.deepEqual(moveCard(order, 0, 5).at(-1), "messages");
  assert.equal(moveCard(order, 2, 2), order);
  assert.equal(moveCard(order, 9, 0), order);
});
