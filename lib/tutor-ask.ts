// What someone is typing in the Tutor's ask box (Gaby, Dec 28; mockup tutor-b and tutor-question): only a
// dish name, or a question, maybe about a dish. Pure, so the screen (app/tutor.tsx) and the tests share it.
// It only finds dishes to offer; whatever is typed can always be sent to the coach as it is.
import { allergensNamedIn } from "./allergies.ts";

export type AskDish = {id: string; name: string; ingredients?: string[]};
export type AskMatch<T extends AskDish> = {
  // "name": what is typed is (the start of) dish names. "question": anything else worth sending.
  kind: "empty" | "name" | "question";
  dishes: T[];
  // Dishes whose ingredients have what is typed ("salmon"), and the words that found them.
  within: T[];
  withinWords: string;
  // The question is about an allergy or an allergen, so each dish shows what its card says.
  allergy: boolean;
  // The words typed that are in a dish's name, to mark them in the list.
  words: string[];
};

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const wordsOf = (text: string) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// Words that are in questions, or in so many names that they don't say which dish: they never find a dish
// inside a question on their own. English and Spanish.
const COMMON = new Set(("a an and are as at be best bottle bottles by can card cocktail cocktails cold com describe did dish dishes do does drink drinks first food for free from "
  + "glass go goes good guest guests have has hot house how i if in ingredient ingredients is it its like make made me menu my of on open or our plate pour recommend roll rolls safe sake sauce "
  + "say sell serve served should story tell than that the their them then there they this to us use want was we what whats when where which who why wine wines with without you your "
  + "al algo bebida botella carta casa como con copa cual cuales cuando de del describo donde el ella en es esa ese esta este hago hay la las le lleva los mas me mesa mi no nos o para pero plato platos por puedo "
  + "que quien recomiendo salsa se sin sirve sirvo son su sus tiene tienen trae un una vendo vino vinos y ya").split(" "));
const single = (word: string) => word.length > 3 && word.endsWith("s") ? word.slice(0, -1) : word;
const sameWord = (a: string, b: string) => a === b || single(a) === single(b);

// "Which dishes have salmon?": a question that asks what has something in it.
const HAS_IN = /\b(has|have|having|with|without|contains?|uses?|tienen?|llevan?|con|sin|traen?)\b/;
const byName = (a: AskDish, b: AskDish) => a.name.localeCompare(b.name);
function withIngredient<T extends AskDish>(words: readonly string[], items: readonly T[]) {
  const asked = words.filter(word => word.length > 2 && !COMMON.has(word));
  if (!asked.length) return [];
  return items.filter(item => {
    const parts = (item.ingredients ?? []).flatMap(wordsOf);
    return asked.every(word => parts.some(part => sameWord(part, word) || (word.length > 3 && part.startsWith(word))));
  }).sort(byName);
}

const ALLERGY = /\b(allerg\w*|alerg\w*|intoleran\w*|celiac\w*|coeliac\w*|cross[ -]?conta\w*|contaminacion|nuts?|nue(?:z|ces)|mani|cacahuates?|almendras?|lacteos?|lactose|lactosa|leche|queso|mariscos?|camaron(?:es)?|pescado|huevos?|trigo|soja|soya|ajonjoli|sesamo|ajo|cebollas?|hongos?|trufas?)\b/;
/** Is this about an allergy? The dish's own name doesn't count ("the shrimp roll" isn't a shrimp question). */
export function asksAllergy(text: string, nameWords: readonly string[] = []) {
  const rest = wordsOf(text).filter(word => !nameWords.includes(word)).join(" ");
  return ALLERGY.test(rest) || allergensNamedIn(rest).some(name => name !== "Spice");
}

export function matchAsk<T extends AskDish>(text: string, items: readonly T[]): AskMatch<T> {
  const typed = wordsOf(text);
  if (typed.join("").length < 2) return {kind: "empty", dishes: [], within: [], withinWords: "", allergy: false, words: []};
  const cards = items.map(item => ({item, name: wordsOf(item.name)}));

  // Only a dish name so far: every word typed starts a word of the name.
  if (!text.includes("?")) {
    const named = cards.filter(({name}) => typed.every(word => name.some(part => part.startsWith(word) || sameWord(part, word))));
    if (named.length) {
      const first = ({name}: {name: string[]}) => name[0].startsWith(typed[0]) ? 0 : 1;
      named.sort((a, b) => first(a) - first(b) || a.item.name.localeCompare(b.item.name));
      const dishes = named.map(card => card.item);
      const within = withIngredient(typed, items).filter(item => !dishes.includes(item));
      return {kind: "name", dishes, within, withinWords: text.trim(), allergy: false, words: typed};
    }
    const within = withIngredient(typed, items);
    if (within.length && typed.every(word => !COMMON.has(word))) return {kind: "name", dishes: [], within, withinWords: text.trim(), allergy: false, words: typed};
  }

  // A question: the dishes with the most of their name in it.
  const useful = typed.filter(word => word.length > 2 && !COMMON.has(word));
  const scored = cards.map(({item, name}) => {
    const own = name.filter(part => part.length > 2 && !COMMON.has(part));
    const hit = own.filter(part => useful.some(word => sameWord(part, word)));
    return {item, hit, whole: own.length > 0 && hit.length === own.length};
  }).filter(card => card.hit.length);
  const most = Math.max(0, ...scored.map(card => card.hit.length));
  let found = scored.filter(card => card.hit.length === most);
  if (found.some(card => card.whole) && most > 1) found = found.filter(card => card.whole);
  // A word in this many names doesn't say which dish.
  if (found.length > 6) found = [];
  const words = [...new Set(found.flatMap(card => card.hit))];
  const spoken = typed.filter(word => words.some(part => sameWord(part, word)));
  const dishes = found.map(card => card.item);
  // No dish named: the dishes that have what is asked about. Never for an allergy question: the ingredients
  // alone don't answer it (the Allergy check reads the allergens too).
  const asked = !dishes.length && HAS_IN.test(typed.join(" ")) && !ALLERGY.test(typed.join(" ")) ? useful.filter(word => withIngredient([word], items).length) : [];
  return {kind: "question", dishes, within: asked.length ? withIngredient(asked, items) : [], withinWords: asked.join(" "), allergy: asksAllergy(text, spoken), words: spoken};
}

/** Is this word of a dish's name one of the words typed? */
export const isTyped = (word: string, typed: readonly string[], whole: boolean) =>
  wordsOf(word).some(part => typed.some(t => sameWord(part, t) || (!whole && part.startsWith(t))));
