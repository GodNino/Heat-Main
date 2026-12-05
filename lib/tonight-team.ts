// Tonight, one screen: the floor map with each section's tables in its own soft colour, and one row per person
// that says everything about their night (section, tables, S.A., side work). These are the small rules that
// screen (app/floor-sections.tsx) shows, kept here so they can be tested.
import type { Phase } from "./sidework-plan.ts";

/** How many section colours there are (globals.css, --sec-1 … --sec-7). Section 8 takes the first colour again. */
export const SECTION_TONES = 7;
/** The colour of section n: 1 … 7, then around again. */
export const sectionTone = (n: number) => ((Math.max(1, Math.round(n)) - 1) % SECTION_TONES) + 1;

/** Table numbers in the order people count them: 11, 12, 13, 17, 18, then 801, then named counters (Bar 1). */
export function byTableNumber(a: string, b: string) {
  const na = /^\d+$/.test(a) ? Number(a) : NaN, nb = /^\d+$/.test(b) ? Number(b) : NaN;
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  if (!Number.isNaN(na)) return -1;
  if (!Number.isNaN(nb)) return 1;
  return a.localeCompare(b, undefined, {numeric: true});
}

/** The parts of a shift, in order, with the words the side work board already uses (and translates). */
export const PHASES: [Phase, string][] = [["opening", "Opening"], ["during", "During the shift"], ["closing", "Closing"]];

/** One person's side work grouped by part of the shift, leaving out the parts they have nothing in. */
export function jobsByPhase(jobs: {phase: Phase; title: string}[]) {
  return PHASES.map(([phase, label]) => ({phase, label, titles: jobs.filter(j => j.phase === phase).map(j => j.title)})).filter(p => p.titles.length);
}

/** The same in one line, for the printed sheet and tests: "Opening: Ice buckets · During the shift: Coffee station". */
export const jobsLine = (jobs: {phase: Phase; title: string}[]) => jobsByPhase(jobs).map(p => `${p.label}: ${p.titles.join(", ")}`).join(" · ");
