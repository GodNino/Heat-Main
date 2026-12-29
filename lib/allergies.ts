import type { MenuItem } from './menu.ts';

// Conservative text matching, not a certification of ingredients or preparation.
// This is the ONE allergen list in HEAT: the Allergy check and the badges on the
// menu cards both read it, so a card and the Allergy check can't disagree.
// Each pattern carries English AND Spanish words: notes are written in whichever
// language the restaurant uses, and the text is accent-stripped (normalize) before
// it is matched, so Spanish terms are spelled here without accents (atun, jamon…).
// Sauces and blends count for what they are usually made with: ponzu has soy sauce, togarashi has sesame seeds.
// Not allergens: "leche de tigre" is ceviche marinade, "nuez moscada" is nutmeg, and "dorada" inside a
// sentence means golden, so it only counts as the fish when it is the whole note or ingredient.
const definitions: [string, RegExp][] = [
  ['Tree nuts', /\b(tree[ -]?nuts?|almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|brazil nuts?|pine nuts?|nuez(?! moscada)|nueces|almendras?|anacardos?|maranon|maranones|castanas?|pecanas?|pistachos?|avellanas?|pinon|pinones)\b/i],
  ['Peanuts', /\b(peanuts?|groundnuts?|mani|manies|manis|cacahuates?|cacahuetes?)\b/i],
  ['Fish', /\b(fin ?fish|fish|whitefish|salmon|tuna|hamachi|(?:hon ?)?dashi|katsuobushi|bonito|anchov\w*|sea bass|black cod|pescados?|salmones|atun|atunes|anchoas?|anchovetas?|boqueron|boquerones|sardinas?|lubinas?|corvinas?|lenguados?|bacalao|merluzas?|truchas?)\b|^\s*doradas?\s*$/im],
  ['Shellfish', /\b(shellfish|shrimp|prawns?|lobster|crab|scallops?|clams?|mussels?|oysters?|squid|octopus|mariscos?|frutos? del? mar|crustaceos?|moluscos?|camaron|camarones|gambas?|langostas?|langostinos?|cangrejos?|centollas?|jaibas?|conchas?|vieiras?|almejas?|mejillon|mejillones|choros?|ostras?|ostion|ostiones|calamar|calamares|pulpos?)\b/i],
  ['Dairy', /\b(dairy|milk|butter|cream|cheese|yogurt|lacteos?|leche(?! de tigre)|mantequilla|cremas?|nata|quesos?|yogur|yogures)\b/i],
  ['Egg', /\b(eggs?|mayonnaise|mayo|kewpie|huevo|huevos|mayonesa)\b/i],
  ['Gluten', /\b(gluten|wheat|barley|rye|flour|panko|trigo|cebada|centeno|harinas?|pan rallado)\b/i],
  ['Soy', /\b(soy|soya|soja|soybeans?|tofu|edamame|miso|tamari|ponzu)\b/i],
  ['Sesame', /\b(sesame|tahini|sesamo|ajonjoli|togarashi)\b/i],
  ['Allium', /\b(allium|garlic|onions?|scallions?|chives?|shallots?|leeks?|negi|aliaceas?|ajos?|cebollas?|cebollin|cebollines|cebolletas?|cebollinos?|chalotas?|puerros?)\b/i],
  // Garlic and Onion stay specific. A note that only says "allium" is handled by
  // genericAllium below, the same way "nuts" is handled for tree nuts vs peanuts.
  ['Garlic', /\b(garlic|ajos?)\b/i],
  ['Onion', /\b(onions?|scallions?|shallots?|leeks?|negi|cebollas?|cebollin|cebollines|cebolletas?|cebollinos?|chalotas?|puerros?)\b/i],
  ['Mushroom / truffle', /\b(mushrooms?|truffles?|shiitake|shitake|hongo|hongos|setas?|champinon|champinones|trufa|trufas)\b/i],
  ['Sunflower', /\b(sunflower|girasol)\b/i],
  ['Coconut', /\b(coconut|coco)\b/i],
  ['Mustard', /\b(mustard|mostaza)\b/i],
  ['Avocado', /\b(avocado|aguacates?|paltas?)\b/i],
  ['Cilantro', /\b(cilantro|culantro)\b/i],
  ['Ginger', /\b(ginger|jengibre)\b/i],
  ['Nightshade', /\b(nightshades?|solanaceas?)\b/i],
  // "pepper" on its own is ambiguous: black, white, pink and Sichuan peppercorns
  // carry no capsaicin, and they appear in most of the base sauces. Match the
  // chilli sources this menu actually uses instead.
  ['Capsaicin / peppers', /\b(capsaicin|chill?ies|chill?i|chiles?|rocoto|aji|ajies|fresno|shishito|togarashi|jalape\w*|habanero|serrano|cayenne|ancho|piquillo|padr[oó]n|peruvian yellow pepper|yellow peruvian pepper|hot peppers?|bell peppers?|pimientos?|guindillas?)\b/i],
  ['Spice', /\b(spic(?:e|es|y)|picante|especias?)\b/i],
  ['Pork', /\b(pork|bacon|pancetta|cerdo|puerco|tocino|tocineta|panceta|jamon|chorizo)\b/i],
  ['Pineapple', /\b(pineapples?|pinas?|anana)\b/i],
  ['Cucumber', /\b(cucumbers?|pepinos?)\b/i],
  ['Honey', /\b(honey|miel)\b/i],
  ['Cinnamon', /\b(cinnamon|canela)\b/i],
  // Wine and sake: almost all of it contains sulfites, so it gets its own tag.
  ['Sulfites', /\b(sulfites?|sulphites?|sulfur dioxide|so2|sulfitos?|dioxido de azufre)\b/i],
];
// Three-letter codes for the card badges. When a note names several allergens, the
// first in this order wins (the card shows the full note on tap).
const CODES: [string, string][] = [
  ['Shellfish', 'SHL'], ['Fish', 'FSH'], ['Gluten', 'GLU'], ['Allium', 'ALL'], ['Garlic', 'ALL'], ['Onion', 'ALL'],
  ['Sesame', 'SES'], ['Peanuts', 'PNT'], ['Tree nuts', 'NUT'], ['Egg', 'EGG'], ['Dairy', 'DAI'], ['Soy', 'SOY'],
  ['Pork', 'PRK'], ['Mushroom / truffle', 'MSH'], ['Sunflower', 'SUN'], ['Cilantro', 'CIL'], ['Mustard', 'MUS'],
  ['Avocado', 'AVO'], ['Spice', 'SPI'], ['Coconut', 'COC'], ['Ginger', 'GNG'], ['Capsaicin / peppers', 'CAP'],
  ['Nightshade', 'NSH'], ['Pineapple', 'PIN'], ['Cucumber', 'CUC'], ['Honey', 'HON'], ['Cinnamon', 'CIN'], ['Sulfites', 'SUL'],
];
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// A manager who ticks "no allergens" writes it in English or Spanish; a checked record, not a blank one.
const isNone = (s: string) => /^\s*(none|no allergens?|ninguno|ningun alergeno|sin alergenos?)\s*$/.test(normalize(s));
// Words that mean "we don't know yet", either language — an incomplete record, never a cleared one.
const saysUnknown = (s: string) => /not provided|unknown|not available|missing|no provisto|desconocido|no disponible|sin informacion/.test(normalize(s));
// A note marked (CC) means shared equipment, not a recorded ingredient.
export const isCC = (s: string) => /\bCC\b|cross[ -](?:contamination|contact)/i.test(s);
// "modifiable" arrived with the imported menu notes and means nothing on the floor. Strip the word, keep the rest of the note.
const tidy = (s: string) => s.replace(/\s*[,;]?\s*\bmodifiable\b\s*[,;]?\s*/gi, ' ').replace(/\(\s*\)/g, '').replace(/\s+([),.])/g, '$1').replace(/\s{2,}/g, ' ').trim();
// "Nuts" or "frutos secos" without saying which: block both tree nuts and peanuts, unspecified.
const genericNuts = (s: string) => /\b(nuts?|frutos secos)\b/i.test(s) && !/\btree[ -]?nuts?\b/i.test(s);
// "Allium" without saying which one: treat like "nuts" — block, but say it is unspecified.
const genericAllium = (s: string) => /\b(allium|ali[aá]ceas?)\b/i.test(s) && !/\b(garlic|onions?|scallions?|chives?|shallots?|leeks?|negi|ajos?|cebollas?|cebollin|cebollines|cebolletas?|cebollinos?|chalotas?|puerros?)\b/i.test(s);
// Bar descriptions (cocktails, wine tasting notes) talk about flavour — "honey", "butter" — not ingredients.
const recipeText = (item: MenuItem) => [...item.ingredients, ...(item.content_type === 'cocktails' || item.content_type === 'wine' ? [] : [item.description])].join('\n');
function matches(text: string, allergy: string) {
  const pattern = definitions.find(([name]) => name === allergy)?.[1];
  return pattern ? pattern.test(normalize(text)) : normalize(text).includes(normalize(allergy));
}
// The badge code for one allergen note, from the same list the Allergy check uses.
export function allergenCode(note: string): string {
  if (isNone(note)) return 'NONE';
  const text = normalize(note);
  for (const [name, code] of CODES) if (definitions.find(([label]) => label === name)![1].test(text)) return code;
  return genericNuts(note) ? 'NUT' : 'NOTE';
}
// Every code a note names, for the event guests' check: "Togarashi" is sesame AND chile, "nuts" could be either kind.
export function allergenCodes(note: string): string[] {
  if (isNone(note)) return [];
  const text = normalize(note);
  const codes = CODES.filter(([name]) => definitions.find(([label]) => label === name)![1].test(text)).map(([, code]) => code);
  return [...new Set(genericNuts(note) ? [...codes, 'NUT', 'PNT'] : codes)];
}
export function menuAllergies(items: MenuItem[]): string[] {
  const labels = new Set<string>();
  for (const item of items) {
    for (const note of item.allergens) {
      const found = definitions.filter(([,pattern]) => pattern.test(normalize(note)));
      found.forEach(([name]) => labels.add(name));
      if (genericNuts(note)) { labels.add('Tree nuts'); labels.add('Peanuts'); }
      if (!found.length && !genericNuts(note)) {
        const custom = note.replace(/\([^)]*\)/g, '').replace(/\bCC\b/gi, '').trim();
        if (custom && !isNone(custom) && !saysUnknown(custom) && !/^(n\/a|-)$/i.test(custom.trim())) labels.add(custom.charAt(0).toUpperCase() + custom.slice(1));
      }
    }
    // Explicit recipe mentions also appear as filter choices, even if notes omit them.
    for (const [name, pattern] of definitions) if (pattern.test(normalize(recipeText(item)))) labels.add(name);
  }
  return [...labels].sort((a,b) => a.localeCompare(b));
}
export type AllergyResult = { status: 'avoid' | 'cross-contact' | 'unknown' | 'no-match'; reasons: string[] };
export function assessAllergy(item: MenuItem, allergy: string): AllergyResult {
  if (item.content_type === 'wine' && !item.allergens.length) return {status: 'unknown', reasons: ['Allergens for this wine or sake have not been entered. Wines usually contain sulfites and some are fined with egg or fish — ask the bar team before offering.']};
  if (item.content_type === 'cocktails' && !item.allergens.length) return {status: 'unknown', reasons: ['Cocktail allergens have not been entered by the manager. Ask the bar team to verify ingredients and preparation for every selected allergy.']};
  // ingredient: the allergen is actually in the dish. cross-contact: shared equipment only.
  let ingredient = false;
  const reasons: string[] = [];
  for (const note of item.allergens) if (matches(note, allergy)) { reasons.push(tidy(note)); if (!isCC(note)) ingredient = true; }
  if (allergy === 'Tree nuts' || allergy === 'Peanuts') {
    const ambiguous = item.allergens.filter(genericNuts);
    for (const note of ambiguous) if (!reasons.includes(tidy(note))) { reasons.push(`${tidy(note)} — nut type unspecified`); if (!isCC(note)) ingredient = true; }
  }
  if (allergy === 'Garlic' || allergy === 'Onion') {
    const ambiguous = item.allergens.filter(genericAllium);
    for (const note of ambiguous) if (!reasons.includes(tidy(note))) { reasons.push(`${tidy(note)} — allium recorded without saying which one; confirm with the kitchen`); if (!isCC(note)) ingredient = true; }
  }
  if (matches(recipeText(item), allergy)) { reasons.push(`Possible ${allergy.toLowerCase()} source in the recorded ingredients or recipe; confirm the exact component with the kitchen.`); ingredient = true; }
  if ((allergy === 'Tree nuts' || allergy === 'Peanuts') && genericNuts(recipeText(item))) { reasons.push('Recipe mentions nuts; nut type needs confirmation.'); ingredient = true; }
  if (reasons.length && ingredient) return { status: 'avoid', reasons };
  // A manager ticking "No allergens" writes an explicit note. That is a checked record, not a blank one.
  const cleared = item.allergens.some(isNone);
  const incomplete = !cleared && (!item.allergens.length || !item.ingredients.length || saysUnknown(item.ingredients.join(' ')) || item.allergens.some(saysUnknown));
  // An incomplete record outranks a known cross-contact note: we cannot see what else is in the dish.
  if (incomplete) {
    return { status: 'unknown', reasons: ['Allergen or ingredient information is incomplete. Ask the kitchen before offering this dish.'] };
  }
  if (reasons.length) return { status: 'cross-contact', reasons };
  if (cleared) return { status: 'no-match', reasons: [`Recorded as having no allergens. Confirm preparation with the ${item.content_type === 'cocktails' || item.content_type === 'wine' ? 'bar' : 'kitchen'} before offering.`] };
  return { status: 'no-match', reasons: [`No ${allergy.toLowerCase()} match in the recorded notes or checked recipe terms. This does not establish that the dish is safe.`] };
}

export function assessAllergies(item: MenuItem, allergies: string[]): AllergyResult {
  if (!allergies.length) return {status: 'unknown', reasons: ['Select at least one allergy to check this dish.']};
  const checks = [...new Set(allergies)].map(allergy => ({allergy, ...assessAllergy(item, allergy)}));
  const blocked = checks.filter(check => check.status === 'avoid');
  // When one allergy blocks outright, still surface the cross-contact ones —
  // the server needs every reason, not just the worst one.
  if (blocked.length) return {status: 'avoid', reasons: [...blocked, ...checks.filter(check => check.status === 'cross-contact')].flatMap(check => check.reasons.map(reason => `${check.allergy}: ${reason}`))};
  if (checks.some(check => check.status === 'unknown')) return {status: 'unknown', reasons: ['Allergen or ingredient information is incomplete. Ask the kitchen to check every selected allergy before offering this dish.']};
  const contact = checks.filter(check => check.status === 'cross-contact');
  if (contact.length) return {status: 'cross-contact', reasons: contact.flatMap(check => check.reasons.map(reason => `${check.allergy}: ${reason}`))};
  return {status: 'no-match', reasons: [`No recorded match for any selected allergy (${allergies.join(', ')}). Confirm all selected allergies and preparation with the kitchen before offering.`]};
}

/**
 * Which allergens in the one list above a note or an ingredient names ("Shellfish (CC)" → ["Shellfish"],
 * "Snow crab" → ["Shellfish"]). Used to suggest where an allergen comes from (lib/allergen-sources.ts).
 */
export function allergensNamedIn(text: string): string[] {
  const value = normalize(text);
  return definitions.filter(([, pattern]) => pattern.test(value)).map(([name]) => name);
}
