// Tonight's sections on paper, to pin up on the floor: US Letter turned sideways, the floor map on the
// left with every table and its number, and the list on the right the way managers write it by hand --
// the servers by section, then the S.A.s with the sections they cover ("1/2") and the runners.
//
// Paper has no colour: each section is one smooth, lightly shaded shape around its tables with its
// number on the corner (lib/section-shapes.ts), and the servers' names are in the list beside the map.
// Everything arrives already worked out; this file only lays it out.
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
  /** The S.A.s and the sections they cover: "1/2". */
  helpers: {name: string; covers: string}[];
  /** Who runs the food: "Hot runner", "Cold runner". */
  runners?: {name: string; covers: string}[];
};

const LIST_W = 190;
const GAP = 18;
const LINE = 0.15;

export function plainSectionsSheet(input: SectionsSheetInput, header: SheetHeader): Uint8Array {
  const sheet = new Sheet(header, new Pdf(792, 612));
  const pdf = sheet.pdf;
  const left = sheet.left;
  const right = sheet.right;

  pdf.text(`${say("Floor plan")} · ${sayParts(input.title)}`, left, sheet.cursor + 12, "bold", 16, 0);
  sheet.gap(28);
  const top = sheet.cursor;
  const bottom = pdf.height - 64;

  // The map, cut to where the tables are and scaled to the room left of the list.
  const boxW = right - left - LIST_W - GAP, boxH = bottom - top;
  const xs = input.tables.flatMap(t => [t.x - t.hw, t.x + t.hw]), ys = input.tables.flatMap(t => [t.y - t.hh - 8, t.y + t.hh]);
  const minX = xs.length ? Math.min(...xs) : 0, minY = ys.length ? Math.min(...ys) : 0;
  const spanX = xs.length ? Math.max(...xs) - minX : input.width, spanY = ys.length ? Math.max(...ys) - minY : input.height;
  // 12pt of room on every side so the section outlines are never cut off by the edge of the map.
  const scale = Math.min((boxW - 24) / spanX, (boxH - 28) / spanY);
  const X = (x: number) => left + 12 + (x - minX) * scale, Y = (y: number) => top + 16 + (y - minY) * scale;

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
  const people = (list: {name: string; covers: string}[]) => { for (const h of list) {
    if (y > bottom) break;
    pdf.text(h.name, lx, y + 8.5, "bold", 10, 0);
    const covers = say(h.covers);
    pdf.text(covers, right - measure(covers, "regular", 9.5), y + 8.5, "regular", 9.5, 0.2);
    y += 16;
  } };
  people(input.helpers);
  if (input.runners?.length && y + 36 < bottom) { y += 8; heading(say("RUNNERS")); people(input.runners); }
  return sheet.finish(`${say("Floor plan")} · ${sayParts(input.title)}`);
}
