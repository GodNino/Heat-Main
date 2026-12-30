import { test } from "node:test";
import assert from "node:assert/strict";
import { sectionsSheet } from "../lib/sheets.ts";
import { boxGap, placeLabels, SECTION_INKS, shortNames, type Box, type SectionsSheetTable } from "../lib/sections-sheet.ts";
import { SECTION_TONES } from "../lib/tonight-team.ts";

const ctx = {restaurant: "Osaka - Miami", printed: new Date("2026-11-03T12:00:00Z")};
const text = (bytes: Uint8Array) => { let out = ""; for (const b of bytes) out += String.fromCharCode(b); return out; };
const tables: SectionsSheetTable[] = [
  {label: "23", x: 205, y: 240, round: false, hw: 30, hh: 30, section: 1},
  {label: "22", x: 340, y: 250, round: true, hw: 26, hh: 26, section: 1},
  {label: "", x: 190, y: 34, round: true, hw: 15, hh: 15, section: null},
  {label: "805", x: 470, y: 490, round: true, hw: 26, hh: 26, section: 2},
  {label: "HOST", x: 700, y: 400, round: false, hw: 20, hh: 36, section: null, fixture: true},
];
const base = {title: "Tuesday, November 3 · Dinner", day: "2026-11-03", service: "Dinner", width: 1000, height: 640, tables};

test("the floor plan prints sideways on one page with the map, the servers, the S.A.s and the runners", () => {
  const sheet = sectionsSheet({...base,
    sections: [{n: 1, server: "Segundo Diaz", sas: ["Jack Ruiz"]}, {n: 2, server: null, sas: []}],
    runners: [{post: "Hot runner", names: ["Gonzalo Paz"]}, {post: "Cold runner", names: []}],
  }, ctx);
  const body = text(sheet.bytes);
  assert.equal(sheet.filename, "osaka-miami-floor-plan-2026-11-03-dinner.pdf");
  assert.match(body, /\/MediaBox \[0 0 792 612\]/, "US Letter, landscape");
  for (const words of ["Segundo Diaz", "(Segundo)", "S.A. Jack Ruiz", "(S.A. Jack)", "No server", "No S.A.", "Hot kitchen runner", "Gonzalo Paz", "Cold kitchen runner", "805", "HOST"]) assert.ok(body.includes(words), `missing "${words}"`);
  assert.ok(!body.includes("Pick-up"));
  assert.equal(Number(/\/Type \/Pages \/Count (\d+)/.exec(body)![1]), 1);
});

test("the whole-floor S.A. has a place, and a floor with no sections still prints", () => {
  const body = text(sectionsSheet({...base, sections: [{n: 1, server: "Ana", sas: []}], wholeFloor: ["Jack Ruiz"]}, ctx).bytes);
  assert.ok(body.includes("S.A. for the whole floor") && body.includes("S.A.: whole floor") && body.includes("Jack Ruiz"));
  assert.ok(text(sectionsSheet({...base, tables: [], sections: []}, ctx).bytes).includes("No sections yet."));
});

test("it prints in Spanish", () => {
  const body = text(sectionsSheet({...base, sections: [{n: 1, server: null, sas: []}], runners: [{post: "Hot runner", names: []}]}, {...ctx, lang: "es"}).bytes);
  assert.ok(body.includes("Runner de cocina caliente"));
  assert.ok(!body.includes("No server") && !body.includes("Hot kitchen"));
});

test("two people with the same first name get their last initial on the map", () => {
  const short = shortNames(["Andrés Peña", "Andrés Vega", "Lucas Rivera", "Ana"]);
  assert.deepEqual(["Andrés Peña", "Andrés Vega", "Lucas Rivera", "Ana"].map(short), ["Andrés P.", "Andrés V.", "Lucas", "Ana"]);
});

test("names never cover a table or each other", () => {
  const spread = [0, 1, 2, 3].flatMap(col => [0, 1, 2, 3].map(row => ({label: `${col}${row}`, x: 80 + col * 170, y: 40 + row * 90, round: false, hw: 24, hh: 24, section: col + 1})))
    .map(t => ({...t, box: [t.x - 24, t.y - 24, t.x + 24, t.y + 24] as Box}));
  const placed = placeLabels([1, 2, 3, 4].map(n => ({n, server: "Valentina", sas: "S.A. Francisco"})), spread, x => Math.round((x - 80) / 170) + 1, [0, 0, 700, 380]);
  assert.equal(placed.length, 4);
  for (const p of placed) {
    for (const t of spread) assert.ok(boxGap(p.box, t.box) > 0, `label ${p.n} covers table ${t.label}`);
    for (const o of placed) if (o !== p) assert.ok(boxGap(p.box, o.box) > 0);
  }
});

test("there is one print colour for each section colour in the app", () => assert.equal(SECTION_INKS.length, SECTION_TONES));
