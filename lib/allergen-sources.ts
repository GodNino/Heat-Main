// Where an allergen comes from on a dish, and whether it can be left out (Gaby's idea, Dec 2026).
//
// A manager confirms, for each allergen note on the dish, what it comes from ("Snow crab") and whether a guest
// can have the dish without it (yes / no / ask the kitchen). HEAT only SUGGESTS sources, by reading the
// ingredients and sauce recipes with the same allergen list the Allergy check uses; nothing reaches the team
// until a manager saves it. Stored on the dish as details.allergen_sources (a JSON string), so no database
// change is needed. A source is tied to the note's text: if the note is rewritten, its old source is dropped.

import { allergensNamedIn, assessAllergies, isCC } from './allergies.ts';
import { composeDishDescription, dishDescription } from './menu-summary.ts';
import type { MenuItem } from './menu.ts';

/** Can a guest have the dish without it? */
export type LeaveOut = 'yes' | 'no' | 'ask';
export type AllergenSource = {
  /** The allergen note exactly as it is on the dish ("Shellfish", "Shellfish (CC)"). */
  note: string;
  /** What it comes from: ingredients, sauces, or anything a manager typed. */
  from: string[];
  /** Empty when the manager didn't say. */
  out: LeaveOut | '';
  /** A line of its own, mostly for cross-contact: "Fried in the same oil as the shrimp tempura". */
  why: string;
};
export type AllergenSources = { list: AllergenSource[]; by: string; on: string };

export const SOURCES_KEY = 'allergen_sources';
const EMPTY: AllergenSources = { list: [], by: '', on: '' };
/** A name as shown: trimmed, without the full stop that ends an ingredients sentence ("furikake."). */
export const cleanName = (name: string) => name.trim().replace(/[.,;:]+$/, '').trim();
/** Two names are the same thing when they differ only in capitals or a trailing full stop. */
export const same = (a: string, b: string) => cleanName(a).toLowerCase() === cleanName(b).toLowerCase();
/** Keeps the first spelling of each name ("wasabi leche de tigre" and "Wasabi leche de tigre" are one). */
export function uniqueNames(names: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of names.map(cleanName)) if (name && !out.some(kept => same(kept, name))) out.push(name);
  return out;
}

/** What's saved on the dish, read safely: anything broken or unknown reads as nothing. */
export function readSources(details: Record<string, string> | null | undefined, notes?: readonly string[]): AllergenSources {
  const raw = details?.[SOURCES_KEY];
  if (!raw) return EMPTY;
  try {
    const value = JSON.parse(raw) as Partial<AllergenSources>;
    const list = (Array.isArray(value.list) ? value.list : [])
      .filter((s): s is AllergenSource => !!s && typeof s.note === 'string')
      .map(s => ({
        note: s.note,
        from: Array.isArray(s.from) ? s.from.filter(f => typeof f === 'string' && f.trim()).map(f => f.trim()) : [],
        out: s.out === 'yes' || s.out === 'no' || s.out === 'ask' ? s.out : '' as const,
        why: typeof s.why === 'string' ? s.why.trim() : '',
      }))
      .filter(s => s.from.length || s.out || s.why)
      // Only notes still on the dish: a rewritten note loses its old source rather than showing a wrong one.
      .filter(s => !notes || notes.some(n => same(n, s.note)));
    return { list, by: typeof value.by === 'string' ? value.by : '', on: typeof value.on === 'string' ? value.on : '' };
  } catch {
    return EMPTY;
  }
}

/** The source saved for one allergen note, or null. */
export function sourceOf(sources: AllergenSources, note: string): AllergenSource | null {
  return sources.list.find(s => same(s.note, note)) ?? null;
}

/** What goes in details.allergen_sources, or '' when there's nothing to keep. */
export function writeSources(list: AllergenSource[], by: string, on: string): string {
  const kept = list
    .map(s => ({ note: s.note.trim(), from: [...new Set(s.from.map(f => f.trim()).filter(Boolean))].slice(0, 12), out: s.out, why: s.why.trim().slice(0, 200) }))
    .filter(s => s.note && (s.from.length || s.out || s.why));
  return kept.length ? JSON.stringify({ list: kept, by, on }) : '';
}

/**
 * Where HEAT thinks a note's allergen comes from: the ingredients and sauce recipes that name it.
 * Cross-contact notes get no suggestion (shared equipment isn't in the recipe).
 */
export function suggestSources(note: string, ingredients: readonly string[], description: string): string[] {
  if (isCC(note)) return [];
  const wanted = allergensNamedIn(note);
  if (!wanted.length) return [];
  const has = (text: string) => allergensNamedIn(text).some(name => wanted.includes(name));
  const fromIngredients = ingredients.filter(has);
  // A sauce that is also listed as an ingredient keeps the ingredient's spelling, so it shows once.
  const sauces = dishDescription(description || '').recipes.filter(r => has(`${r.name} ${r.details}`)).map(r => ingredients.find(i => same(i, r.name)) ?? r.name);
  return uniqueNames([...fromIngredients, ...sauces]);
}

/** Everything a manager can pick from for a dish: its ingredients and sauce names. */
export function sourceChoices(ingredients: readonly string[], description: string): string[] {
  const sauces = dishDescription(description || '').recipes.map(r => r.name).filter(Boolean);
  return uniqueNames([...ingredients, ...sauces]);
}

/** The short grey line on the card: "from Snow crab", "from Eel, Eel sauce". */
export function fromLine(source: AllergenSource | null): string {
  if (!source) return '';
  if (source.from.length) return `from ${source.from.join(', ')}`;
  return source.why;
}

/** What the leave-out answer says on the card. */
export function leaveOutLine(source: AllergenSource): string {
  const what = source.from.length ? source.from.join(' and ').toLowerCase() : 'it';
  if (source.out === 'yes') return `Can be left out. Ask for it without ${what}.`;
  if (source.out === 'no') return "Can't be left out.";
  if (source.out === 'ask') return 'Ask the kitchen whether it can be left out.';
  return '';
}

/**
 * For the Allergy check: can this dish be made without the guest's allergies? HEAT takes out everything the
 * kitchen confirmed can be left out (the allergen notes marked "yes" and what they come from: ingredients and
 * sauce recipes), then runs the normal Allergy check again on what's left. Only when that comes back with no
 * match does it say "Can be made without", and it names what to leave off. Anything else (a "no", an
 * "ask the kitchen", cross-contact, an allergen still in the description) stays as it was. Returns what to
 * leave off, or null.
 */
export function madeWithout(item: MenuItem, allergies: string[]): string[] | null {
  if (!allergies.length) return null;
  const sources = readSources(item.details, item.allergens);
  const removable = sources.list.filter(s => s.out === 'yes' && s.from.length && !isCC(s.note));
  if (!removable.length) return null;
  const leave = [...new Set(removable.flatMap(s => s.from))];
  const gone = (name: string) => leave.some(l => same(l, name));
  const parts = dishDescription(item.description || '');
  const without: MenuItem = {
    ...item,
    // When every note comes out, what's left was still checked by the kitchen: "None", not "never entered".
    allergens: (() => { const left = item.allergens.filter(note => !removable.some(s => same(s.note, note))); return left.length ? left : ['None']; })(),
    ingredients: item.ingredients.filter(name => !gone(name)),
    description: composeDishDescription(parts.intro, parts.recipes.filter(r => !gone(r.name)).map(r => `${r.name}: ${r.details}`).join('\n'), ''),
  };
  // The dish must have needed it: an item that was fine already is not "made without" anything.
  if (assessAllergies(item, allergies).status === 'no-match') return null;
  if (assessAllergies(without, allergies).status !== 'no-match') return null;
  // Name only what the guest's allergies actually touch.
  const touched = removable.filter(s => allergensNamedIn(s.note).some(name => allergies.includes(name)) || s.from.some(f => allergensNamedIn(f).some(name => allergies.includes(name))));
  const named = [...new Set(touched.flatMap(s => s.from))];
  return named.length ? named : null;
}
