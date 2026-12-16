import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionShapes, type ShapeTable } from "../lib/section-shapes.ts";

const inside = (p: [number, number], loop: [number, number][]) => {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

// Print review (Dec 2026, A2): each section is one smooth shape around its own tables and never
// covers another section's tables, even when the sections sit side by side or wrap around each other.
test("each section's shape holds its own tables and none of another section's", () => {
  const t = (n: number, x: number, y: number, round = false): ShapeTable => ({n, x, y, round, hw: 11, hh: 11});
  const tables = [
    t(1, 40, 40), t(1, 80, 40), t(1, 120, 40), t(1, 160, 70),
    t(2, 40, 90, true), t(2, 80, 90, true), t(2, 40, 130),
    t(3, 120, 100), t(3, 160, 120, true), t(3, 260, 170),
  ];
  const started = Date.now();
  const shapes = sectionShapes(tables);
  assert.ok(Date.now() - started < 1500, "fast enough to print on a phone");
  assert.deepEqual(shapes.map(s => s.n), [1, 2, 3]);
  for (const table of tables) for (const s of shapes) {
    const holds = s.loops.some(loop => inside([table.x, table.y], loop));
    assert.equal(holds, table.n === s.n, `section ${s.n} ${table.n === s.n ? "holds" : "stays off"} the table at ${table.x},${table.y}`);
  }
  // Tables close together make one piece; the far table of section 3 is its own piece, with its own number.
  assert.equal(shapes[0].corners.length, 1);
  assert.equal(shapes[1].corners.length, 1);
  assert.equal(shapes[2].corners.length, shapes[2].loops.length);
  assert.deepEqual(sectionShapes([]), []);
});
