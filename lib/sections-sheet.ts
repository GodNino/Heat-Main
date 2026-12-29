// Tonight's sections on paper, to pin up on the floor: US Letter turned sideways, the floor map on the
// left with every table and its number, and the list on the right the way managers write it by hand --
// the servers by section, then the S.A.s with the sections they cover ("1/2") and the runners.
//
// Paper has no colour: each section is one smooth, lightly shaded shape around its tables with its
// number on the corner (lib/section-shapes.ts), and the servers' names are in the list beside the map.
// Everything arrives already worked out; this file only lays it out.
//
// With tonight's side work ready too (crew), it's one upright page to hang up: the map on top, and under it a line for
// each person with where they are and their side work before, during and after (Gaby, Dec 2026).
import { say, sayParts } from "./print-lang.ts";
import { Pdf, Sheet, measure, wrap, type SheetHeader } from "./pdf.ts";
import { sectionShapes } from "./section-shapes.ts";

// fixture: the bar or the host stand, drawn for reference with its name.
export type SectionsSheetTable = {label: string; x: number; y: number; round: boolean; hw: number; hh: number; section: number | null; fixture?: boolean};
export type SectionsSheetInput = {
  /** "Tuesday, November 3 · Dinner". */
  title: string;
  /** "2026-11-03", for the file's name. */
  day: string;
  service: string;
  /** The map's own size; the sheet scales it to fit. */
  width: number;
  height: number;
  tables: SectionsSheetTable[];
  /** Each section's name tag on the map, where the screen shows it. Not printed: names are in the list. */
  tags: {n: number; name: string; x: number; y: number}[];
  sections: {n: number; server: string; sas: string[]; where: string}[];
  /** The S.A.s and what they cover: "1/2", "Hot runner". */
  helpers: {name: string; covers: string}[];
  /** Tonight's side work by person, in groups (Servers, S.A.s, Runners). */
  crew?: CrewGroup[];
};
export type CrewGroup = {title: string; people: {n: number | null; name: string; place: string; before: string[]; during: string[]; after: string[]}[]};

const LIST_W = 190;
const GAP = 18;
const LINE = 0.15;

// The map, cut to where the tables are and scaled to fit a box. Says how tall it came out.
function drawMap(pdf: Pdf, input: SectionsSheetInput, left: number, top: number, boxW: number, boxH: number, centered = false): number {
  const xs = input.tables.flatMap(t => [t.x - t.hw, t.x + t.hw]), ys = input.tables.flatMap(t => [t.y - t.hh - 8, t.y + t.hh]);
  const minX = xs.length ? Math.min(...xs) : 0, minY = ys.length ? Math.min(...ys) : 0;
  const spanX = xs.length ? Math.max(...xs) - minX : input.width, spanY = ys.length ? Math.max(...ys) - minY : input.height;
  // 12pt of room on every side so the section outlines are never cut off by the edge of the map.
  const scale = Math.min((boxW - 24) / spanX, (boxH - 28) / spanY);
  const inset = centered ? Math.max(12, (boxW - spanX * scale) / 2) : 12;
  const X = (x: number) => left + inset + (x - minX) * scale, Y = (y: number) => top + 16 + (y - minY) * scale;

  // Each section: one smooth, lightly shaded shape around its tables that never runs into another
  // section (print review, Dec 2026, option A2). The tables stay white on top, with their numbers.
  const shapes = sectionShapes(input.tables.filter(t => t.section && !t.fixture)
    .map(t => ({n: t.section!, x: X(t.x), y: Y(t.y), round: t.round, hw: t.hw * scale, hh: t.hh * scale})));
  for (const s of shapes) pdf.shape(s.loops, 0.94, 0.15, 0.9);
  for (const t of input.tables) {
    if (t.fixture) {
      pdf.fill(X(t.x - t.hw), Y(t.y - t.hh), 2 * t.hw * scale, 2 * t.hh * scale, 0.93);
      pdf.stroke(X(t.x - t.hw), Y(t.y - t.hh), 2 * t.hw * scale, 2 * t.hh * scale, 0.35, 1);
      const size = 7, name = t.label.toUpperCase();
      if (t.hw >= t.hh || measure(name, "bold", size) < 2 * t.hw * scale) pdf.text(name, X(t.x) - measure(name, "bold", size) / 2, Y(t.y) + 2.5, "bold", size, 0.35, 0.6);
      continue;
    }
    // Tables in no section are drawn lighter, so the sections stand out.
    const line = t.section ? LINE : 0.65, ink = t.section ? 0 : 0.5;
    if (t.round) pdf.circle(X(t.x), Y(t.y), t.hw * scale, 1, line, t.section ? 1.1 : 0.8);
    else { pdf.fill(X(t.x - t.hw), Y(t.y - t.hh), 2 * t.hw * scale, 2 * t.hh * scale, 1); pdf.stroke(X(t.x - t.hw), Y(t.y - t.hh), 2 * t.hw * scale, 2 * t.hh * scale, line, t.section ? 1.1 : 0.8); }
    if (t.label) {
      const size = Math.min(9, Math.max(5.5, t.hw * scale * 0.55));
      pdf.text(t.label, X(t.x) - measure(t.label, "bold", size) / 2, Y(t.y) + size * 0.35, "bold", size, ink);
    }
  }
  // The section's number on the top-left corner of its shape (each piece, if a table sits apart), matching the list.
  for (const s of shapes) for (const [cx, cy] of s.corners) {
    const n = String(s.n);
    pdf.circle(cx + 2, cy + 2, 7, 0);
    pdf.text(n, cx + 2 - measure(n, "bold", 8) / 2, cy + 4.8, "bold", 8, 1);
  }
  return spanY * scale + 28;
}

export function plainSectionsSheet(input: SectionsSheetInput, header: SheetHeader): Uint8Array {
  if (input.crew?.length) return crewSheet(input, header);
  const sheet = new Sheet(header, new Pdf(792, 612));
  const pdf = sheet.pdf;
  const left = sheet.left;
  const right = sheet.right;

  pdf.text(`${say("Sections")} · ${sayParts(input.title)}`, left, sheet.cursor + 12, "bold", 16, 0);
  sheet.gap(28);
  const top = sheet.cursor;
  const bottom = pdf.height - 64;

  drawMap(pdf, input, left, top, right - left - LIST_W - GAP, bottom - top);

  // The list, like the paper one: servers by section, then the S.A.s.
  const lx = right - LIST_W;
  let y = top;
  const heading = (text: string) => { pdf.text(text, lx, y + 8, "bold", 7.5, 0.2, 0.8); y += 14; pdf.fill(lx, y - 3, LIST_W, 0.6, 0.6); y += 6; };
  heading(say("SERVERS"));
  if (!input.sections.length) { pdf.text(say("No sections yet."), lx, y + 8, "regular", 9, 0.35); y += 16; }
  for (const s of input.sections) {
    const n = String(s.n);
    pdf.circle(lx + 7, y + 5, 7, 0);
    pdf.text(n, lx + 7 - measure(n, "bold", 8) / 2, y + 7.8, "bold", 8, 1);
    pdf.text(s.server, lx + 20, y + 8.5, "bold", 10, 0);
    y += 14;
    for (const line of wrap(sayParts(s.where), "regular", 7.5, LIST_W - 20).slice(0, 2)) { pdf.text(line, lx + 20, y + 6, "regular", 7.5, 0.35); y += 9.5; }
    y += 6;
    if (y > bottom - 60) break;
  }
  y += 8;
  heading(say("SERVER ASSISTANTS"));
  if (!input.helpers.length) { pdf.text(say("No S.A.s yet."), lx, y + 8, "regular", 9, 0.35); y += 16; }
  for (const h of input.helpers) {
    pdf.text(h.name, lx, y + 8.5, "bold", 10, 0);
    pdf.text(h.covers, right - measure(h.covers, "regular", 9.5), y + 8.5, "regular", 9.5, 0.2);
    y += 16;
    if (y > bottom) break;
  }
  return sheet.finish(`${say("Sections")} · ${sayParts(input.title)}`);
}

// One upright page: the map, then everyone by role with their section and side work.
const HEAD_H = 18, SIZE = 8.5, LEAD = 10.5;
function crewSheet(input: SectionsSheetInput, header: SheetHeader): Uint8Array {
  const sheet = new Sheet(header, new Pdf(612, 792));
  const {pdf, left, right} = sheet, width = right - left;
  pdf.text(sayParts(input.title), left, sheet.cursor + 12, "bold", 16, 0);
  sheet.gap(26);
  if (input.tables.length) {
    // The more people, the less room the map takes, so it stays on one page.
    const people = input.crew!.reduce((n, g) => n + g.people.length, 0);
    const tall = drawMap(pdf, input, left, sheet.cursor, width, Math.max(230, 340 - Math.max(0, people - 10) * 12), true);
    sheet.gap(tall + 8);
  }
  const col = {who: left, place: left + 108, before: left + 208, during: left + 318, after: left + 424};
  const room = {who: 86, place: 96, before: 104, during: 100, after: right - left - 424};
  const heads = () => {
    const y = sheet.cursor;
    pdf.fill(left, y, width, HEAD_H, 0.15);
    for (const [x, label] of [[col.who + 6, "WHO"], [col.place, "WHERE"], [col.before, "BEFORE"], [col.during, "DURING"], [col.after, "AFTER"]] as const) pdf.text(say(label), x, y + 12, "bold", 7.5, 1, 0.8);
    sheet.gap(HEAD_H + 2);
  };
  heads();
  for (const group of input.crew!) {
    sheet.need(16 + LEAD + 8);
    pdf.text(say(group.title === "S.A.s" ? "Server assistants" : group.title).toUpperCase(), left, sheet.cursor + 10, "bold", 7.5, 0.35, 0.8);
    sheet.gap(15);
    for (const p of group.people) {
      const lines = {
        who: wrap(p.name, "bold", 9, room.who),
        place: wrap(/^\d/.test(p.place) ? p.place.replaceAll(" · ", ", ") : sayParts(p.place), "regular", SIZE, room.place),
        before: p.before.flatMap(t => wrap(t, "regular", SIZE, room.before)),
        during: p.during.flatMap(t => wrap(t, "regular", SIZE, room.during)),
        after: p.after.flatMap(t => wrap(t, "regular", SIZE, room.after)),
      };
      const tall = Math.max(1, ...Object.values(lines).map(l => l.length)) * LEAD + 6;
      const page = pdf.pageCount;
      sheet.need(tall);
      if (pdf.pageCount !== page) heads();
      const y = sheet.cursor;
      if (p.n !== null) { const n = String(p.n); pdf.circle(left + 7, y + 7, 6.5, 0); pdf.text(n, left + 7 - measure(n, "bold", 7.5) / 2, y + 9.7, "bold", 7.5, 1); }
      lines.who.forEach((t, i) => pdf.text(t, left + 18, y + 10 + i * LEAD, "bold", 9, 0));
      for (const key of ["place", "before", "during", "after"] as const) lines[key].forEach((t, i) => pdf.text(t, col[key], y + 10 + i * LEAD, "regular", SIZE, key === "place" ? 0.35 : 0.1));
      sheet.gap(tall);
      pdf.fill(left, sheet.cursor - 1, width, 0.4, 0.75);
    }
    sheet.gap(5);
  }
  return sheet.finish(sayParts(input.title));
}
