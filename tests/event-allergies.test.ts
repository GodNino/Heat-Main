import { test } from "node:test";
import assert from "node:assert/strict";
import { allergenCodes } from "../lib/allergies.ts";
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

test("a note that names two allergens counts for both, on the dish and for the guest", () => {
  const peppers = [{who: "", what: "Capsaicin / peppers", plan: ""}], both = [{who: "", what: "Shellfish and nuts", plan: ""}];
  assert.equal(clashesFor(allergenCodes("Togarashi"), peppers).length, 1, "togarashi is chile as well as sesame");
  assert.equal(clashesFor(allergenCodes("Tree nuts"), both).length, 1);
  assert.equal(clashesFor(allergenCodes("Shellfish"), both).length, 1);
  assert.equal(clashesFor(allergenCodes("Dairy"), both).length, 0);
  assert.deepEqual(allergenCodes("None"), []);
});
