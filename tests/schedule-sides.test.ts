import { test } from "node:test";
import assert from "node:assert/strict";
import { changedFromOtherSide, mayDelete, myChangesForOtherSide, publishable, publishLabel, publishLabelSide, publishSide } from "../lib/schedule-sides.ts";

// Both sides change each other's shifts; each side publishes only its own (077, Dec 2026).
const settings = {kitchen_positions: null};
const gm = {all: true, foh: true, kitchen: true};
const floor = {all: false, foh: true, kitchen: false};
const chef = {all: false, foh: false, kitchen: true};
const shift = (id: string, position: string, published = false, changed_by: string | null = null) => ({id, position, published, changed_by});
const week = [shift("s1", "Server"), shift("s2", "Bartender"), shift("s3", "Line Cook"), shift("s4", "Server", true), shift("s5", "Sushi Chef", true)];

test("Publish covers your own side, and for Team access the side on screen", () => {
  assert.deepEqual(publishable(week, floor, "boh", settings).map(s => s.id), ["s1", "s2"]);
  assert.deepEqual(publishable(week, chef, "all", settings).map(s => s.id), ["s3"]);
  assert.deepEqual(publishable(week, gm, "foh", settings).map(s => s.id), ["s1", "s2"]);
  assert.deepEqual(publishable(week, gm, "all", settings).map(s => s.id), ["s1", "s2", "s3"]);
  assert.equal(publishSide(floor, "boh"), "all");
  assert.equal(publishSide(gm, "boh"), "boh");
  assert.equal(publishLabelSide(chef, "foh"), "boh");
  assert.equal(publishLabel(3, "foh"), "Publish 3 FOH changes");
  assert.equal(publishLabel(1, "boh"), "Publish 1 BOH change");
  assert.equal(publishLabel(5, "all"), "Publish 5 changes");
});

test("'Changed by' marks a draft changed by someone from the other side", () => {
  const people = [{user_id: "ana", name: "Ana Ruiz", role: "Floor Manager"}, {user_id: "kenji", name: "Kenji Sato", role: "Sushi Chef"}, {user_id: "maria", name: "Maria Gil", role: "Sous Chef"}];
  assert.equal(changedFromOtherSide(shift("a", "Line Cook", false, "ana"), people, "kenji", settings)?.name, "Ana Ruiz");
  assert.equal(changedFromOtherSide(shift("b", "Line Cook", false, "maria"), people, "kenji", settings), null, "same side");
  assert.equal(changedFromOtherSide(shift("c", "Line Cook", true, "ana"), people, "kenji", settings), null, "published");
  assert.equal(changedFromOtherSide(shift("d", "Line Cook", false, "kenji"), people, "kenji", settings), null, "mine");
  const mine = [shift("e", "Line Cook", false, "ana"), shift("f", "Server", false, "ana"), shift("g", "Prep Cook", true, "ana")];
  assert.deepEqual(myChangesForOtherSide(mine, "ana", floor, settings).map(s => s.id), ["e"]);
});

test("the other side's published shifts can be changed, not deleted", () => {
  assert.equal(mayDelete(shift("x", "Line Cook", true), floor, settings), false);
  assert.equal(mayDelete(shift("y", "Line Cook", false), floor, settings), true);
  assert.equal(mayDelete(shift("z", "Server", true), floor, settings), true);
  assert.equal(mayDelete(shift("w", "Line Cook", true), gm, settings), true);
});
