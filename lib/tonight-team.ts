// Tonight, one screen: the floor map with each section's tables in its own soft colour, and one row per person
// that says everything about their night (section, tables, S.A., side work). These are the small rules that
// screen (app/floor-sections.tsx) shows, kept here so they can be tested.
import type { Phase } from "./sidework-plan.ts";

/** How many section colours there are (globals.css, --sec-1 … --sec-10). Section 11 takes the first colour again. */
export const SECTION_TONES = 10;
/** The colour of section n: 1 … 10, then around again. */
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

/** The first name, for the short labels on the map ("Ana Ruiz" → "Ana"). */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

/** A section's tag on the map: "1 · Ana + Luis", "4 · No server", "2 · Carlos + Luis + Sam". */
export function tagText(n: number, server: string | null, sas: string[]) {
  return [`${n} · ${server ? firstName(server) || "Team member" : "No server"}`, ...sas.map(s => firstName(s) || "Team member")].join(" + ");
}

/** How a section's side work is going: jobs done, jobs in all, and how many are late. */
export function progressOf(jobs: {done: boolean; late: boolean}[]) {
  return {done: jobs.filter(j => j.done).length, total: jobs.length, late: jobs.filter(j => j.late).length};
}

/** The line about tables in no section: "Table 51 isn't in any section." / "Tables 51 and 52 aren't in any section." */
export function freeTablesText(labels: string[]) {
  if (!labels.length) return "";
  if (labels.length === 1) return `Table ${labels[0]} isn't in any section.`;
  return `Tables ${labels.slice(0, -1).join(", ")} and ${labels.at(-1)} aren't in any section.`;
}

/** The row of the floor plan for S.A.s who help every section. */
export const WHOLE_FLOOR = "Whole floor";
/** A server's S.A.s: the ones in their section, then the ones on the whole floor. */
export function sasOf<T extends {id: string}>(own: T[], rows: {section: string; sa: T[]}[]) {
  const all = rows.filter(r => r.section === WHOLE_FLOOR).flatMap(r => r.sa);
  return [...own, ...all.filter(h => !own.some(o => o.id === h.id))];
}

/** Give section s to server p (null: Pick-up). A server works one section, so if p already had another, the two
 *  sections trade servers. */
export function swapServer<T extends {id: string}, S extends {server: T | null}>(sections: S[], s: S, p: T | null): S[] {
  return sections.map(x => x === s ? {...x, server: p} : p && x.server?.id === p.id ? {...x, server: s.server} : x);
}

/** Put the servers who have no section into the sections with no server: the sections with most tables first (when there
 *  are more sections than servers), each server in the order given. Nobody already placed moves. */
export function fillServers<T extends {id: string}, S extends {n: number; server: T | null; tables: string[]}>(sections: S[], waiting: T[]): {sections: S[]; placed: string[]} {
  const empty = sections.filter(s => s.n > 0 && !s.server).sort((a, b) => b.tables.length - a.tables.length || a.n - b.n)
    .slice(0, waiting.length).sort((a, b) => a.n - b.n);
  return {sections: sections.map(s => { const i = empty.indexOf(s); return i < 0 ? s : {...s, server: waiting[i]}; }), placed: empty.map((_, i) => waiting[i].id)};
}

/** Number the sections 1, 2, 3… in the order they had, with no gaps (posts, n 0, stay as they are). */
export function renumber<S extends {n: number}>(sections: S[]): S[] {
  const order = sections.filter(s => s.n > 0).map(s => s.n).sort((a, b) => a - b);
  return sections.map(s => s.n > 0 ? {...s, n: order.indexOf(s.n) + 1} : s);
}

/** The number for a new section: the first one nobody uses. */
export function nextSection(used: number[]) { let n = 1; while (used.includes(n)) n++; return n; }

/** "4", "4 and 5", "3, 4 and 5". */
export const listNumbers = (ns: number[]) => ns.length < 2 ? ns.join("") : `${ns.slice(0, -1).join(", ")} and ${ns.at(-1)}`;
