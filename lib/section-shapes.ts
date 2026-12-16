// The shape of each section on the printed sheet (print review, Dec 2026, option A2): one smooth outline
// around a section's tables, where tables that sit near each other blend into one piece, and that stops
// before it reaches another section's tables, so two sections never overlap. Rectangles drawn around a
// section's tables crossed each other whenever a section wasn't a rectangle.
//
// How: on a fine grid, a point is inside section n when it is close to n's tables (a "soft" nearest
// distance, so nearby tables join smoothly) and clearly nearer n's tables than any other section's.
// The edge of that area is traced (marching squares) into closed loops the sheet fills and outlines.

export type ShapeTable = {n: number; x: number; y: number; round: boolean; hw: number; hh: number};
// corners: where the section's number goes, one per piece (a table far from the rest is its own piece).
export type SectionShape = {n: number; loops: [number, number][][]; corners: [number, number][]};

// How far a point is from a table's edge (0 inside it).
function edge(px: number, py: number, t: ShapeTable) {
  if (t.round) return Math.max(0, Math.hypot(px - t.x, py - t.y) - t.hw);
  return Math.hypot(Math.max(0, Math.abs(px - t.x) - t.hw), Math.max(0, Math.abs(py - t.y) - t.hh));
}

export function sectionShapes(tables: ShapeTable[]): SectionShape[] {
  if (!tables.length) return [];
  // Everything is sized from a typical table, so a bigger or smaller map looks the same.
  const sizes = tables.map(t => Math.min(t.hw, t.hh)).sort((a, b) => a - b);
  const m = sizes[Math.floor(sizes.length / 2)] || 10;
  const PAD = 0.45 * m, SOFT = m, GAP = 0.7 * m, STEP = Math.max(0.8, m / 7);
  const x0 = Math.min(...tables.map(t => t.x - t.hw)) - 3 * PAD, y0 = Math.min(...tables.map(t => t.y - t.hh)) - 3 * PAD;
  const x1 = Math.max(...tables.map(t => t.x + t.hw)) + 3 * PAD, y1 = Math.max(...tables.map(t => t.y + t.hh)) + 3 * PAD;
  const nx = Math.ceil((x1 - x0) / STEP) + 1, ny = Math.ceil((y1 - y0) / STEP) + 1;
  const sections = [...new Set(tables.map(t => t.n))].sort((a, b) => a - b);
  // Each grid point's distance to every table, worked out once for all sections.
  const dist = new Float32Array(nx * ny * tables.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const base = (j * nx + i) * tables.length;
    for (let k = 0; k < tables.length; k++) dist[base + k] = edge(x0 + i * STEP, y0 + j * STEP, tables[k]);
  }
  return sections.map(n => {
    const v = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = j * nx + i, base = p * tables.length;
      let sum = 0, other = Infinity;
      for (let k = 0; k < tables.length; k++) {
        const d = dist[base + k];
        if (tables[k].n === n) sum += Math.exp(-d / SOFT); else other = Math.min(other, d);
      }
      const own = sum > 0 ? -SOFT * Math.log(sum) : Infinity;
      // The grid's border is always outside, so every loop closes.
      v[p] = i === 0 || j === 0 || i === nx - 1 || j === ny - 1 ? 1 : Math.max(own - PAD, own - other + GAP);
    }
    return {n, ...trace(v, nx, ny, x0, y0, STEP)};
  }).filter(shape => shape.loops.length);
}

// Marching squares: the line where v crosses 0, joined into closed loops. Each crossing is named by the
// grid edge it sits on, so the two cells that share an edge agree on the point exactly.
function trace(v: Float32Array, nx: number, ny: number, x0: number, y0: number, step: number) {
  const at = (i: number, j: number) => v[j * nx + i];
  const point = new Map<string, [number, number]>();
  const cross = (key: string, ax: number, ay: number, bx: number, by: number, a: number, b: number) => {
    if (!point.has(key)) { const f = a / (a - b); point.set(key, [x0 + (ax + (bx - ax) * f) * step, y0 + (ay + (by - ay) * f) * step]); }
    return key;
  };
  const next = new Map<string, string[]>();
  const link = (a: string, b: string) => { next.set(a, [...(next.get(a) ?? []), b]); next.set(b, [...(next.get(b) ?? []), a]); };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), d = at(i, j + 1), hits: string[] = [];
    if ((a < 0) !== (b < 0)) hits.push(cross(`h${i},${j}`, i, j, i + 1, j, a, b));
    if ((b < 0) !== (c < 0)) hits.push(cross(`v${i + 1},${j}`, i + 1, j, i + 1, j + 1, b, c));
    if ((c < 0) !== (d < 0)) hits.push(cross(`h${i},${j + 1}`, i, j + 1, i + 1, j + 1, d, c));
    if ((d < 0) !== (a < 0)) hits.push(cross(`v${i},${j}`, i, j, i, j + 1, a, d));
    if (hits.length === 2) link(hits[0], hits[1]);
    if (hits.length === 4) { link(hits[0], hits[1]); link(hits[2], hits[3]); }
  }
  const seen = new Set<string>(), loops: [number, number][][] = [];
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let prev = "", here = start;
    while (here && !seen.has(here)) {
      seen.add(here); loop.push(point.get(here)!);
      const step2 = (next.get(here) ?? []).find(k => k !== prev && !seen.has(k)) ?? "";
      prev = here; here = step2;
    }
    if (loop.length > 2) loops.push(loop);
  }
  // The section number goes on each piece's top-left corner (holes inside a piece get none).
  const top = (loop: [number, number][]) => loop.reduce((a, b) => (b[0] + b[1] < a[0] + a[1] ? b : a));
  const outer = loops.filter(loop => !loops.some(other => other !== loop && holds(other, loop[0])));
  return {loops, corners: outer.map(top)};
}

function holds(loop: [number, number][], p: [number, number]) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
