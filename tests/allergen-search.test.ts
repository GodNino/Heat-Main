import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLERGENS, allergenNote, hasAllergen, searchAllergens } from "../lib/allergen-search.ts";
import { allergenCode, allergensNamedIn } from "../lib/allergies.ts";

const first = (typed: string) => searchAllergens(typed)[0]?.name;

test("every name and word in the search means the same allergen in the Allergy check", () => {
  for (const [name, words] of ALLERGENS) {
    assert.notEqual(allergenCode(name), "NOTE", `${name} has a code`);
    for (const word of [name, ...words]) assert.ok(allergensNamedIn(word).includes(name), `${word} is ${name}`);
  }
});
test("capitals, Spanish, ingredients and typos all find the same allergen", () => {
  for (const typed of ["shellfish", "SHELLFISH", " Shellfish ", "shell", "mariscos", "camaron", "Camarón", "shelfish", "shrmip"]) assert.equal(first(typed), "Shellfish", typed);
  assert.equal(first("ajo"), "Garlic", "the word itself comes before ajonjolí");
  assert.deepEqual(searchAllergens("nuts").map(m => m.name), ["Tree nuts", "Peanuts"], "nuts alone could be either");
  assert.equal(searchAllergens("shelfish")[0].guess, true, "a typo is only a guess");
});
test("what isn't on the list finds nothing, so it can be added as written", () => {
  assert.deepEqual(searchAllergens("MSG"), []);
  assert.equal(searchAllergens("").length, ALLERGENS.length, "empty: the whole list");
});
test("an allergen already on the dish is not offered twice, but cross-contamination is its own note", () => {
  assert.ok(hasAllergen(["shellfish"], "Shellfish", false));
  assert.ok(!hasAllergen(["shellfish"], "Shellfish", true));
  assert.ok(hasAllergen(["Sesame (CC)"], "Sesame", true));
  assert.equal(allergenNote("Egg", true), "Egg (cross-contamination)");
});
