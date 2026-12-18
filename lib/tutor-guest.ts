// The guest question in a Tutor round (lib/tutor-round.ts): a guest with an allergy asks about a dish
// and the person picks the best of three answers. Built from the card itself, never by the AI: the
// allergen comes from the card, and whether it can be left out from what a manager saved for it
// (lib/allergen-sources.ts), so it matches the allergen screen.
import { isCC } from "./allergies.ts";
import { readSources } from "./allergen-sources.ts";
import { plain } from "./quiz-ai.ts";
import type { RoundCard } from "./tutor-round.ts";

export type GuestQuestion = {menu_item_id: string; allergen: string; says: string; options: string[]; correct: number; why: string};

// For the first card of the round that has one: its first allergen on the card (not a
// cross-contact note), and whether the restaurant says it can be left out (lib/allergen-sources.ts).
// Null when no card in the round has an allergen.
export function guestQuestion(cards: readonly RoundCard[], random: () => number = Math.random): GuestQuestion | null {
  for (const card of cards) {
    const notes = (card.allergens ?? []).map(note => note.trim()).filter(note => note && !isCC(note));
    if (!notes.length) continue;
    const allergen = notes[0];
    const name = allergen.replace(/\s*\(.*\)\s*$/, "").trim();
    const what = name.toLowerCase();
    const source = readSources(card.details, card.allergens ?? []).list.find(s => plain(s.note) === plain(allergen));
    const right = source?.out === "no" ? `It has ${what} and it can't be removed. Can I suggest something else?`
      : source?.out === "yes" ? `It has ${what}, but it can be made without it. I'll tell the kitchen.`
      : `It has ${what}. Let me ask the kitchen whether it can be removed.`;
    const wrong = ["Yes, it should be fine.", "I don't think so, but I'm not sure."];
    const at = Math.min(2, Math.floor(random() * 3));
    return {
      menu_item_id: card.id, allergen: name,
      says: `I can't have ${what}. Is the ${card.name} OK for me?`,
      options: [...wrong.slice(0, at), right, ...wrong.slice(at)], correct: at,
      why: "Say what's in it, whether it can be removed, and always confirm with the kitchen.",
    };
  }
  return null;
}

