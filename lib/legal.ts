// The terms of use and the privacy policy (Diego, Dec 2026). They stay hidden, and nobody is asked to accept
// anything, until every line of COMPANY is filled in. To publish them:
//   1. A Florida lawyer corrects lib/legal-text.ts.
//   2. Fill in COMPANY below and change VERSION to the day they take effect.
//   3. Migration 101 has to be running in Supabase, or acceptances aren't saved.
// Changing VERSION later asks everyone to accept again, so do it only when something important changes.
//
// To look at the pages before that, run the app with NEXT_PUBLIC_LEGAL_PREVIEW=1: they say "Draft" on top.
const COMPANY = {
  company: "",   // the company's legal name
  address: "",   // its postal address
  support: "",   // the support email
  privacy: "",   // the email for privacy requests
  effective: "", // the day they take effect, written out: "January 15, 2027"
};
export const VERSION = "draft";

// Numbers the texts promise. 60 and 90 are also written in migration 101 (restaurants_to_erase): change both.
const NUMBERS = {age: "14", trialDays: "60", closedDays: "90", answerDays: "30"};

export const LEGAL_READY = Object.values(COMPANY).every(value => value.trim()) && VERSION !== "draft";
export const LEGAL_LIVE = LEGAL_READY || process.env.NEXT_PUBLIC_LEGAL_PREVIEW === "1";
export const EFFECTIVE = COMPANY.effective || "[date]";

const BLANK: Record<string, string> = {company: "[company name]", address: "[address]", support: "[support email]", privacy: "[privacy email]"};
export function fill(text: string) {
  return text.replace(/\{(\w+)\}/g, (all, name: string) => ({...COMPANY, ...NUMBERS} as Record<string, string>)[name] || BLANK[name] || all);
}
