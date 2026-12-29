import { test } from "node:test";
import assert from "node:assert/strict";
import { clashesFor, flagWords, guestCode } from "../lib/event-allergies.ts";

const guests = [{who: "Table 4", what: "Shellfish", plan: ""}, {who: "Seat 12", what: "Gluten-free", plan: ""}, {who: "Seat 3", what: "Vegetarian", plan: ""}];

test("a guest note becomes the code the dishes carry", () => {
  assert.equal(guestCode(guests[0]), "SHL");
  assert.equal(guestCode(guests[2]), "");
});
test("a dish with shellfish is flagged for the shellfish guest only", () => {
  const hits = clashesFor(["SHL", "ALL", "DAI"], guests);
  assert.deepEqual(hits.map(h => h.index), [0]);
  assert.equal(flagWords(hits, false), "Shellfish");
  assert.equal(flagWords(hits, true), "Table 4 · shellfish");
});
test("no clash, no flag; two clashes say +1", () => {
  assert.equal(clashesFor(["SES"], guests).length, 0);
  assert.equal(flagWords(clashesFor(["SHL", "GLU"], guests), false), "Shellfish +1");
});
test("a guest allergy written in Spanish flags the dish too", () => {
  assert.equal(guestCode({who: "Carla", what: "Mariscos", plan: ""}), "SHL");
  assert.deepEqual(clashesFor(["NUT"], [{who: "Carla", what: "Nueces", plan: ""}]).map(h => h.code), ["NUT"]);
});
