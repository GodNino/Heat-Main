// Guest allergies on a BEO against the dishes on its menu (Gaby, Dec 27; mockup event-allergy-flag.html).
// A guest note like "Shellfish" becomes the same code the dishes carry (SHL), so a dish with that code
// is flagged. Diets with no code ("vegetarian", "no pork" when not coded) are notes only: nothing to match.
import { allergenCode, allergenCodes } from "./allergies.ts";

export type GuestAllergy = {who: string; what: string; plan: string};

// The code of one guest note, or "" when it has none.
export function guestCode(a: GuestAllergy): string {
  const code = allergenCode(a.what);
  return code === "NOTE" || code === "NONE" ? "" : code;
}

// The guest notes a dish with these codes clashes with, with the index of each note.
export function clashesFor(dishCodes: string[], allergies: GuestAllergy[]): {index: number; code: string; allergy: GuestAllergy}[] {
  const out: {index: number; code: string; allergy: GuestAllergy}[] = [];
  allergies.forEach((allergy, index) => {
    // A note can name more than one ("Shellfish and nuts"): any of them on the dish flags it.
    const code = allergenCodes(allergy.what).find(c => dishCodes.includes(c));
    if (code) out.push({index, code, allergy});
  });
  return out;
}

// The short words on a flag: "Shellfish", or "Table 4 · shellfish" when there is room for who.
export function flagWords(clashes: {allergy: GuestAllergy}[], withWho: boolean): string {
  if (!clashes.length) return "";
  const first = clashes[0].allergy, what = first.what.trim() || "Allergy";
  const one = withWho && first.who.trim() ? `${first.who.trim()} · ${what.toLowerCase()}` : what.charAt(0).toUpperCase() + what.slice(1);
  return clashes.length > 1 ? `${one} +${clashes.length - 1}` : one;
}
