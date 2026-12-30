// Tonight's floor plan on paper, to pin up on the floor and read from a few steps away: US Letter turned sideways
// (mockups floor-print, Dec 2026). The map fills the page, each section is one soft area in its colour with a label
// (its number, the server, the S.A.s), like a marker on a printed plan. Under it, one box per section with full names,
// and a strip with who runs the food and who helps the whole floor.
//
// The colours are the app's section colours, dark enough that a black and white printer still shows the outlines and
// numbers. The labels find their own place: never over a table, over their own section when there's room.
import { say, sayParts } from "./print-lang.ts";
import { Pdf, measure, type Ink, type SheetHeader } from "./pdf.ts";
import { sectionShapes } from "./section-shapes.ts";
import { firstName, sectionTone } from "./tonight-team.ts";

// fixture: the bar or the host stand, drawn for reference with its name.
export type SectionsSheetTable = {label: string; x: number; y: number; round: boolean; hw: number; hh: number; section: number | null; fixture?: boolean};
export type SectionsSheetInput = {
  /** "Tuesday, November 3 · Dinner". */
  title: string;
  /** "2026-11-03", for the file's name. */
  day: string;
  service: string;
  /** The map's own size; the sheet cuts it to where the tables are. */
  width: number;
  height: number;
  tables: SectionsSheetTable[];
  /** server null: nobody yet. */
  sections: {n: number; server: string | null; sas: string[]}[];
  /** The S.A.s who help every section. */
  wholeFloor?: string[];
  /** Who runs the food: "Hot runner", "Cold runner", with their names (none: a line to write one on). */
  runners?: {post: string; names: string[]}[];
};

/** The app's section colours in light mode (--sec-N-line in app/globals.css). */
export const SECTION_INKS = ["#534AB7", "#0F6E56", "#993C1D", "#185FA5", "#854F0B", "#993556", "#3B6D11", "#475467", "#8E24AA", "#0A7C94"];
const rgb = (hex: string): readonly [number, number, number] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as readonly [number, number, number];
const inkOf = (n: number) => rgb(SECTION_INKS[sectionTone(n) - 1]);
/** The same colour as a light wash (the marker). */
const wash = (ink: readonly [number, number, number]): Ink => ink.map(c => 1 - (1 - c) * 0.16) as unknown as readonly [number, number, number];

export type Box = [number, number, number, number];
type Point = [number, number];
/** How far apart two boxes are (0: they touch). */
export const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(a[0] - b[2], b[0] - a[2], 0), Math.max(a[1] - b[3], b[1] - a[3], 0));

/** A rectangle with round corners; the top two stay square when `flat`. */
function rounded(x: number, y: number, w: number, h: number, r: number, flat = false): Point[] {
  const arc = (cx: number, cy: number, from: number): Point[] => [0, 1, 2, 3, 4, 5].map(i => { const a = (from + i * 18) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
  return [...(flat ? [[x, y], [x + w, y]] as Point[] : [...arc(x + r, y + r, 180), ...arc(x + w - r, y + r, 270)]), ...arc(x + w - r, y + h - r, 0), ...arc(x + r, y + h - r, 90)];
}

/** First names for the map; two people with the same one get their last initial too ("Andrés V."). */
export function shortNames(names: string[]) {
  const all = [...new Set(names)], first = (n: string) => firstName(n) || n;
  return (name: string) => {
    if (all.filter(n => first(n).toLowerCase() === first(name).toLowerCase()).length < 2) return first(name);
    const last = name.trim().split(/\s+/).at(-1) ?? "";
    return last && last !== first(name) ? `${first(name)} ${last[0]}.` : first(name);
  };
}

/** "Maximiliano Fernández" → "Maximiliano F.", when the whole name has no room. */
const initialed = (name: string) => { const parts = name.trim().split(/\s+/); return parts.length > 1 ? `${parts[0]} ${parts.at(-1)![0]}.` : name; };
/** The S.A.s of a box, as many lines as they need; a name is never split in two. */
function nameLines(names: string[], room: number): string[] {
  const lines: string[] = [];
  let line = "S.A. ";
  names.forEach((full, i) => {
    const end = i < names.length - 1 ? "," : "", name = measure(`S.A. ${full}${end}`, "bold", 9.5) > room ? initialed(full) : full;
    const next = `${line}${line && !line.endsWith(" ") ? " " : ""}${name}${end}`;
    if (i && measure(next, "bold", 9.5) > room) { lines.push(line); line = name + end; } else line = next;
  });
  return [...lines, line];
}

export type Label = {n: number; server: string; sas: string};
export type Placed = Label & {box: Box; one: boolean; size: number};
const PAD = 5;
/** A label's size: the number and the server, then the S.A.s under them or after them. */
function labelSize(l: Label, size: number, one: boolean): [number, number] {
  const head = PAD + size * 1.1 + 4 + measure(l.server, "bold", size), sas = l.sas ? measure(l.sas, "bold", size * 0.74) : 0;
  return one || !l.sas ? [head + (sas ? sas + size * 0.5 : 0) + PAD, size * 1.4] : [Math.max(head, PAD + sas) + PAD, size * 2.25];
}

/**
 * A spot for every label. All the labels share one text size: the biggest at which each has a spot of its own that
 * doesn't lean on somebody else's section. When even the smallest is tight, a label may lean on a neighbour, and as a
 * last resort one drops its S.A.s (they are in the boxes below). Never over a table or another label.
 */
export function placeLabels(labels: Label[], tables: (SectionsSheetTable & {box: Box})[], owner: (x: number, y: number) => number, area: Box): Placed[] {
  const spots = (l: Label, size: number, taken: Box[], strict: boolean) => {
    const own = tables.filter(t => t.section === l.n && !t.fixture).map(t => t.box), others = tables.filter(t => t.section !== l.n || t.fixture).map(t => t.box);
    if (!own.length) return {count: 0, best: null as Placed | null};
    const cx = own.reduce((a, b) => a + b[0] + b[2], 0) / own.length / 2, cy = own.reduce((a, b) => a + b[1] + b[3], 0) / own.length / 2;
    let best: Placed | null = null, least = Infinity, count = 0;
    for (const one of l.sas ? [false, true] : [true]) {
      const [w, h] = labelSize(l, size, one);
      const x0 = Math.max(area[0], Math.min(...own.map(b => b[0])) - w - 20), x1 = Math.min(area[2] - w, Math.max(...own.map(b => b[2])) + 20);
      const y0 = Math.max(area[1], Math.min(...own.map(b => b[1])) - h - 20), y1 = Math.min(area[3] - h, Math.max(...own.map(b => b[3])) + 20);
      for (let y = y0; y <= y1; y += 1.5) for (let x = x0; x <= x1; x += 2) {
        const b: Box = [x, y, x + w, y + h];
        const mine = Math.min(...own.map(o => boxGap(b, o)));
        if (mine < 1.5 || mine > 20) continue;
        const near = others.length ? Math.min(...others.map(o => boxGap(b, o))) : 99;
        if (near < 1.5 || taken.some(o => boxGap(b, o) < 3)) continue;
        let foreign = 0, home = 0;
        // Looked at a little outside the label too, so it doesn't brush the next section's outline.
        for (const u of [0, 0.25, 0.5, 0.75, 1]) for (const v of [0, 0.5, 1]) { const who = owner(x - 3 + (w + 6) * u, y - 3 + (h + 6) * v); if (who === l.n) home += 1; else if (who) foreign += 1; }
        if (strict && foreign) continue;
        count += 1;
        const cost = foreign * 14 - home * 1.5 + mine * 0.7 + Math.max(0, 4 - mine) + Math.max(0, 4 - near) + Math.max(0, mine - near) * 3 + (one ? 2 : 0) + Math.hypot(x + w / 2 - cx, y + h / 2 - cy) * 0.04;
        if (cost < least) { least = cost; best = {...l, box: b, one, size}; }
      }
    }
    return {count, best};
  };
  const attempt = (size: number, strict: boolean): Placed[] | null => {
    const done: Placed[] = [];
    let left = [...labels];
    while (left.length) {
      // The one with the fewest choices goes first.
      const next = left.map(l => ({l, ...spots(l, size, done.map(d => d.box), strict)})).sort((a, b) => a.count - b.count)[0];
      if (!next.best) {
        if (strict) return null;
        const bare = next.l.sas ? spots({...next.l, sas: ""}, size, done.map(d => d.box), false).best : null;
        if (bare) done.push(bare);
      } else done.push(next.best);
      left = left.filter(l => l !== next.l);
    }
    return done;
  };
  for (const size of [15, 14, 13, 12, 11, 10]) { const done = attempt(size, true); if (done) return done; }
  for (const size of [12, 11, 10, 9]) { const done = attempt(size, false)!; if (done.length === labels.length && done.every(d => d.sas === labels.find(l => l.n === d.n)!.sas)) return done; }
  return attempt(9, false)!;
}

const LEFT = 28, TOP = 26, LINE = 0.8;

export function plainSectionsSheet(input: SectionsSheetInput, header: SheetHeader): Uint8Array {
  const pdf = new Pdf(792, 612);
  const right = pdf.width - LEFT, width = right - LEFT;
  /** The text at the biggest size that fits, cut with … if even the smallest doesn't. */
  const fit = (text: string, room: number, size: number, least: number): [string, number] => {
    let s = size, t = text;
    while (s > least && measure(t, "bold", s) > room) s -= 0.5;
    while (t.length > 1 && measure(t, "bold", s) > room) t = `${t.replace(/…$/, "").slice(0, -1)}…`;
    return [t, s];
  };
  const badge = (n: number, x: number, y: number, r: number) => { const size = r * (n > 9 ? 1.15 : 1.35); pdf.circle(x, y, r, inkOf(n)); pdf.text(String(n), x - measure(String(n), "bold", size) / 2, y + size * 0.36, "bold", size, 1); };

  pdf.fill(0, 0, pdf.width, pdf.height, 1);
  // The day, big. The restaurant and what this is, on the right.
  const side = `${header.restaurant} · ${header.kind}`;
  const [title, titleSize] = fit(sayParts(input.title), width - measure(side, "regular", 10.5) - 20, 21, 14);
  pdf.text(title, LEFT, TOP + 17, "bold", titleSize);
  pdf.text(side, right - measure(side, "regular", 10.5), TOP + 17, "regular", 10.5, 0.3);

  // From the bottom up: the date it was printed, the strip, the boxes. The map takes everything left.
  const foot = pdf.height - 20;
  pdf.text(`HEAT · ${say("Printed")} ${header.printed}`, LEFT, foot, "regular", 7.5, 0.42);
  let y = foot - 14;

  const POST: Record<string, string> = {"Hot runner": "Hot kitchen runner", "Cold runner": "Cold kitchen runner"};
  const strip = [...(input.runners ?? []).map(r => ({label: say(POST[r.post] ?? r.post), names: r.names})), ...(input.wholeFloor?.length ? [{label: say("S.A. for the whole floor"), names: input.wholeFloor}] : [])];
  if (strip.length) {
    const h = 28, w = (width - (strip.length - 1) * 8) / strip.length;
    y -= h;
    strip.forEach((item, i) => {
      const x = LEFT + i * (w + 8), lw = measure(item.label, "regular", 10.5);
      pdf.shape([rounded(x, y, w, h, 6)], 0.94);
      pdf.text(item.label, x + 10, y + 18, "regular", 10.5, 0.2);
      if (item.names.length) { const [t, s] = fit(item.names.join(", "), w - lw - 28, 16, 9); pdf.text(t, x + 18 + lw, y + 19, "bold", s); }
      else pdf.fill(x + 18 + lw, y + 20, w - lw - 30, 0.7, 0.55);
    });
    y -= 9;
  }

  const sections = [...input.sections].sort((a, b) => a.n - b.n);
  if (sections.length) {
    const rows = sections.length <= 5 ? 1 : sections.length <= 12 ? 2 : 3, cols = Math.max(3, Math.ceil(sections.length / rows));
    const w = (width - (cols - 1) * 7) / cols;
    const cards = sections.map(s => ({...s, lines: s.sas.length ? nameLines(s.sas, w - 16) : [say(input.wholeFloor?.length ? "S.A.: whole floor" : "No S.A.")]}));
    for (let r = rows - 1; r >= 0; r -= 1) {
      const list = cards.slice(r * cols, (r + 1) * cols);
      if (!list.length) continue;
      const h = 31 + 11.5 * Math.max(...list.map(c => c.lines.length));
      y -= h;
      list.forEach((c, i) => {
        const x = LEFT + i * (w + 7);
        pdf.shape([rounded(x, y, w, 12, 5)], inkOf(c.n));
        pdf.shape([rounded(x, y + 4, w, h - 4, 5, true)], 1, LINE, 0.8);
        badge(c.n, x + 17, y + 17.5, 9);
        const name = c.server ?? say("No server");
        const [t, s] = fit(measure(name, "bold", 10) > w - 38 ? initialed(name) : name, w - 38, 13, 8.5);
        pdf.text(t, x + 31, y + 17.5 + s * 0.36, "bold", s, c.server ? 0 : NO_SERVER);
        c.lines.forEach((l, k) => pdf.text(l, x + 8, y + 37 + k * 11.5, "bold", 9.5, c.sas.length ? 0.1 : 0.42));
      });
      y -= 6;
    }
    y -= 3;
  } else { y -= 14; pdf.text(say("No sections yet."), LEFT, y + 10, "regular", 11, 0.35); y -= 6; }

  drawMap(pdf, input, [LEFT, TOP + 30, right, y], badge);
  return pdf.build(`${say("Floor plan")} · ${sayParts(input.title)}`);
}
const NO_SERVER = rgb("#B5301C");

function drawMap(pdf: Pdf, input: SectionsSheetInput, area: Box, badge: (n: number, x: number, y: number, r: number) => void) {
  if (!input.tables.length) return;
  // Cut to where the tables are. The tables keep their shape and spread out to fill the page (up to a third more),
  // so there's room for the names between them.
  const EDGE = 12, SIDE = 18;
  const minX = Math.min(...input.tables.map(t => t.x - t.hw)), maxX = Math.max(...input.tables.map(t => t.x + t.hw));
  const minY = Math.min(...input.tables.map(t => t.y - t.hh)), maxY = Math.max(...input.tables.map(t => t.y + t.hh));
  const roomX = area[2] - area[0] - 2 * SIDE, roomY = area[3] - area[1] - 2 * EDGE;
  const scale = Math.min(1.1, roomX / (maxX - minX), roomY / (maxY - minY));
  const kx = Math.min(1.33, roomX / ((maxX - minX) * scale)), ky = Math.min(1.33, roomY / ((maxY - minY) * scale));
  const ox = area[0] + SIDE + (roomX - (maxX - minX) * scale * kx) / 2, oy = area[1] + EDGE + (roomY - (maxY - minY) * scale * ky) / 2;
  const tables = input.tables.map(t => {
    const x = ox + (t.x - minX) * scale * kx, py = oy + (t.y - minY) * scale * ky, hw = t.hw * scale, hh = t.hh * scale;
    return {...t, x, y: py, hw, hh, box: [x - hw, py - hh, x + hw, py + hh] as Box};
  });
  // The areas are worked out before spreading, so tables that sit together stay in one piece.
  const shapes = sectionShapes(input.tables.filter(t => t.section && !t.fixture).map(t => ({n: t.section!, x: (t.x - minX) * scale, y: (t.y - minY) * scale, round: t.round, hw: t.hw * scale, hh: t.hh * scale})))
    .map(s => ({n: s.n, loops: s.loops.map(l => l.map(([x, y]): Point => [ox + x * kx, oy + y * ky])), corners: s.corners.map(([x, y]): Point => [ox + x * kx, oy + y * ky])}));
  for (const s of shapes) pdf.shape(s.loops, wash(inkOf(s.n)), inkOf(s.n), 1.2);

  for (const t of tables) {
    if (t.fixture) {
      pdf.shape([rounded(t.x - t.hw, t.y - t.hh, 2 * t.hw, 2 * t.hh, 3)], 0.93, 0.6, 0.9);
      const name = say(t.label.toUpperCase()), size = 9, tall = t.hh > t.hw;
      if (tall) pdf.textUp(name, t.x + size * 0.36, t.y + measure(name, "bold", size) / 2, "bold", size, 0.3);
      else pdf.text(name, t.x - measure(name, "bold", size) / 2, t.y + size * 0.36, "bold", size, 0.3);
      continue;
    }
    // Tables in no section are drawn lighter, so the sections stand out.
    const line: Ink = t.section ? inkOf(t.section) : 0.7, thick = t.section ? 1.3 : 0.8;
    if (t.round) pdf.circle(t.x, t.y, t.hw, 1, line, thick);
    else pdf.shape([rounded(t.x - t.hw, t.y - t.hh, 2 * t.hw, 2 * t.hh, Math.min(3.5, t.hw / 3))], 1, line, thick);
    if (t.label) {
      let size = Math.min(13, t.hw * 0.72);
      while (size > 5 && measure(t.label, "bold", size) > 2 * t.hw - 5) size -= 0.5;
      pdf.text(t.label, t.x - measure(t.label, "bold", size) / 2, t.y + size * 0.36, "bold", size, t.section ? 0.07 : 0.5);
    }
  }

  // Which section is at a point, read from a fine grid (quicker than asking each outline every time).
  const STEP = 3, across = Math.ceil((area[2] - area[0]) / STEP) + 1, down = Math.ceil((area[3] - area[1]) / STEP) + 1, grid = new Uint8Array(across * down);
  for (const s of shapes) for (let j = 0; j < down; j += 1) {
    const y = area[1] + j * STEP, cuts: number[] = [];
    for (const l of s.loops) for (let i = 0, k = l.length - 1; i < l.length; k = i, i += 1) if ((l[i][1] > y) !== (l[k][1] > y)) cuts.push(l[i][0] + (l[k][0] - l[i][0]) * (y - l[i][1]) / (l[k][1] - l[i][1]));
    cuts.sort((a, b) => a - b);
    for (let c = 0; c + 1 < cuts.length; c += 2) for (let i = Math.max(0, Math.ceil((cuts[c] - area[0]) / STEP)); i < across && area[0] + i * STEP <= cuts[c + 1]; i += 1) grid[j * across + i] = s.n;
  }
  const owner = (x: number, y: number) => grid[Math.min(down - 1, Math.max(0, Math.round((y - area[1]) / STEP))) * across + Math.min(across - 1, Math.max(0, Math.round((x - area[0]) / STEP)))] ?? 0;

  const short = shortNames([...input.sections.flatMap(s => [...(s.server ? [s.server] : []), ...s.sas]), ...(input.wholeFloor ?? [])]);
  const labels = input.sections.filter(s => tables.some(t => t.section === s.n && !t.fixture))
    .map(s => ({n: s.n, server: s.server ? short(s.server) : say("No server"), sas: s.sas.length ? `S.A. ${s.sas.map(short).join(", ")}` : ""}));
  const placed = placeLabels(labels, tables, owner, area);
  // A piece of a section with no label on it (or one that only touches it) carries the section's number.
  for (const s of shapes) {
    const own = placed.find(p => p.n === s.n);
    const pieces = s.corners.map(corner => { const loop = s.loops.find(l => l.includes(corner)) ?? s.loops.find(l => l.some(p => p[0] === corner[0] && p[1] === corner[1])) ?? [corner];
      return {corner, away: own ? Math.min(...loop.map(([x, y]) => boxGap([own.box[0] + 5, own.box[1] + 5, own.box[2] - 5, own.box[3] - 5], [x, y, x, y]))) : Infinity}; });
    const nearest = Math.min(...pieces.map(p => p.away));
    for (const p of pieces) if (!own || (p.away > nearest && p.away > 1.5 && placed.every(l => boxGap(l.box, [p.corner[0], p.corner[1], p.corner[0], p.corner[1]]) > 8))) badge(s.n, p.corner[0] + 1, p.corner[1] + 1, 7);
  }
  for (const p of placed) {
    const [x, y, x1, y1] = p.box, ink = inkOf(p.n), r = p.size * 0.55, base = y + p.size * 0.7;
    pdf.shape([rounded(x, y, x1 - x, y1 - y, 5)], 1, ink, 1.2);
    badge(p.n, x + PAD + r - 1, base, r);
    const nx = x + PAD + 2 * r + 4;
    pdf.text(p.server, nx, base + p.size * 0.36, "bold", p.size, input.sections.find(s => s.n === p.n)?.server ? 0.07 : NO_SERVER);
    if (p.sas) pdf.text(p.sas, p.one ? nx + measure(p.server, "bold", p.size) + p.size * 0.5 : x + PAD, p.one ? base + p.size * 0.32 : y + p.size * 1.92, "bold", p.size * 0.74, 0.07);
  }
}
