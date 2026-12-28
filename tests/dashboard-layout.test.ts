import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LAYOUT, isDefault, layoutFrom, moveCard, shownCards } from "../lib/dashboard-layout.ts";

test("no saved layout is the usual order", () => {
  assert.deepEqual(layoutFrom(null), DEFAULT_LAYOUT);
  assert.ok(isDefault(layoutFrom(undefined)));
});

test("a saved order is kept; unknown and repeated keys are dropped", () => {
  const layout = layoutFrom({card_order: ["night", "nope", "tonight", "night", "messages", "week", "more"], hidden: ["week", "nope"]});
  assert.deepEqual(layout.order, ["night", "tonight", "messages", "week", "more"]);
  assert.deepEqual(layout.hidden, ["week"]);
  assert.deepEqual(shownCards(layout), ["night", "tonight", "messages", "more"]);
});

test("a layout saved with the older cards keeps its order", () => {
  const layout = layoutFrom({card_order: ["figures", "before", "messages", "week", "event", "more"], hidden: ["figures", "event"]});
  assert.deepEqual(layout.order, ["night", "tonight", "messages", "week", "more"]);
  assert.deepEqual(layout.hidden, ["night"], "Tonight stays while one of its two older cards was on");
  assert.deepEqual(layoutFrom({card_order: [], hidden: ["before", "event"]}).hidden, ["tonight"]);
});

test("a card missing from an older saved order goes back after its usual neighbour", () => {
  assert.deepEqual(layoutFrom({card_order: ["more", "tonight", "week", "messages"], hidden: []}).order, ["more", "tonight", "night", "week", "messages"]);
});

test("moving a card", () => {
  const order = DEFAULT_LAYOUT.order;
  assert.deepEqual(moveCard(order, 2, 0).slice(0, 2), ["night", "messages"]);
  assert.deepEqual(moveCard(order, 0, 4).at(-1), "messages");
  assert.equal(moveCard(order, 2, 2), order);
  assert.equal(moveCard(order, 9, 0), order);
});
