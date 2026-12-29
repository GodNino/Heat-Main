// Finds an allergen in HEAT's one list (lib/allergies.ts) while a manager types, so every dish uses the same names:
// "SHELLFISH", "mariscos", "shrimp" and "shelfish" all find Shellfish.
import { allergensNamedIn, isCC } from "./allergies.ts";

// The names as they are saved, the most common on a menu first, and words people type for each in English and
// Spanish. tests/allergen-search.test.ts checks that each word means the same allergen in the Allergy check.
export const ALLERGENS: [string, string[]][] = [
  ["Shellfish", ["mariscos", "shrimp", "camarón", "lobster", "langosta", "crab", "cangrejo", "scallop", "clams", "almejas", "mussels", "oyster", "squid", "calamar", "octopus", "pulpo"]],
  ["Fish", ["pescado", "salmon", "tuna", "atún", "anchovy", "anchoas", "bonito", "sea bass"]],
  ["Gluten", ["wheat", "trigo", "flour", "harina", "barley", "cebada", "rye", "panko"]],
  ["Dairy", ["lácteos", "milk", "leche", "butter", "mantequilla", "cheese", "queso", "cream", "crema", "yogurt"]],
  ["Egg", ["huevo", "mayonnaise", "mayonesa"]],
  ["Soy", ["soya", "soja", "tofu", "edamame", "miso", "tamari", "ponzu"]],
  ["Sesame", ["ajonjolí", "sésamo", "tahini", "togarashi"]],
  ["Peanuts", ["maní", "cacahuate", "groundnuts"]],
  ["Tree nuts", ["nueces", "almonds", "almendras", "cashew", "walnuts", "pecans", "pistachio", "pistacho", "hazelnut", "avellanas", "macadamia"]],
  ["Allium", ["aliáceas"]],
  ["Garlic", ["ajo"]],
  ["Onion", ["cebolla", "scallion", "shallot", "leek", "puerro"]],
  ["Mushroom / truffle", ["hongos", "champiñones", "trufa", "truffle", "shiitake"]],
  ["Capsaicin / peppers", ["chile", "chili", "ají", "jalapeño", "bell pepper", "hot pepper"]],
  ["Spice", ["picante", "spicy", "especias"]],
  ["Nightshade", ["solanáceas"]],
  ["Sulfites", ["sulfitos"]],
  ["Pork", ["cerdo", "puerco", "bacon", "tocino", "jamón"]],
  ["Sunflower", ["girasol"]],
  ["Coconut", ["coco"]],
  ["Mustard", ["mostaza"]],
  ["Avocado", ["aguacate", "palta"]],
  ["Cilantro", ["culantro"]],
  ["Ginger", ["jengibre"]],
  ["Pineapple", ["piña"]],
  ["Cucumber", ["pepino"]],
  ["Honey", ["miel"]],
  ["Cinnamon", ["canela"]],
];

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// How many letters are wrong, missing, extra or swapped between two words.
function typos(a: string, b: string) {
  const d = Array.from({length: a.length + 1}, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}

/** word: what matched when it isn't the name itself ("camarón"). guess: only close, for a misspelled word. */
export type AllergenMatch = {name: string; word: string; guess: boolean};

export function searchAllergens(typed: string): AllergenMatch[] {
  const q = plain(typed.replace(/\(.*$/, ""));
  if (!q) return ALLERGENS.map(([name]) => ({name, word: "", guess: false}));
  const starts = (text: string) => plain(text).startsWith(q) || plain(text).split(/[ /]+/).some(w => w.startsWith(q));
  const byName = ALLERGENS.filter(([name]) => starts(name)).map(([name]) => ({name, word: "", guess: false}));
  const byWord = ALLERGENS.filter(([name]) => !byName.some(m => m.name === name))
    .map(([name, words]) => ({name, word: words.find(starts) ?? "", guess: false})).filter(m => m.word);
  // The word itself before longer ones that start the same: "ajo" is Garlic first, then ajonjolí (Sesame).
  const exact = (m: AllergenMatch) => plain(m.word || m.name) === q ? 0 : 1;
  const found = [...byName, ...byWord].sort((a, b) => exact(a) - exact(b));
  // Any other word the Allergy check knows ("prawns", "kewpie").
  // "nuts" alone could be either kind, as in the Allergy check.
  const named = /^(nuts?|frutos secos)$/.test(q) ? ["Tree nuts", "Peanuts"] : allergensNamedIn(q);
  for (const [name] of ALLERGENS) if (named.includes(name) && !found.some(m => m.name === name)) found.push({name, word: "", guess: false});
  if (found.length || q.length < 3) return found;
  const near = q.length < 7 ? 1 : 2;
  return ALLERGENS.map(([name, words]) => {
    const best = [name, ...words].map(w => ({w, d: Math.min(typos(q, plain(w)), typos(q, plain(w).slice(0, q.length)))})).sort((a, b) => a.d - b.d)[0];
    return {name, word: best.w === name ? "" : best.w, guess: true, d: best.d};
  }).filter(m => m.d <= near).sort((a, b) => a.d - b.d).map(({name, word, guess}) => ({name, word, guess}));
}

/** How an allergen is saved: its name in the list, marked when it's only shared equipment. */
export const allergenNote = (name: string, cross: boolean) => cross ? `${name} (cross-contamination)` : name;
/** Is it already on the dish, with the same mark? "shellfish" counts as Shellfish. */
export const hasAllergen = (notes: string[], name: string, cross: boolean) =>
  notes.some(n => isCC(n) === cross && plain(n.replace(/\([^)]*\)?/g, "")) === plain(name));
