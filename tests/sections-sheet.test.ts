import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { sectionsSheet } from "../lib/sheets.ts";

const ctx = {restaurant: "Osaka - Miami", printed: new Date("2026-11-03T12:00:00Z")};
const text = (bytes: Uint8Array) => { let out = ""; for (const b of bytes) out += String.fromCharCode(b); return out; };

test("tonight's sections print sideways with the map, the servers and the S.A.s", () => {
  const sheet = sectionsSheet({
    title: "Tuesday, November 3 · Dinner", day: "2026-11-03", service: "Dinner", width: 1000, height: 640,
    tables: [
      {label: "23", x: 205, y: 240, round: false, hw: 30, hh: 30, section: 1},
      {label: "22", x: 340, y: 250, round: true, hw: 26, hh: 26, section: 1},
      {label: "", x: 190, y: 34, round: true, hw: 15, hh: 15, section: null},
      {label: "805", x: 470, y: 490, round: true, hw: 26, hh: 26, section: null},
    ],
    tags: [{n: 1, name: "Segundo", x: 270, y: 200}],
    sections: [{n: 1, server: "Segundo", sas: ["Jack"], where: "23, 22"}, {n: 2, server: "Pick-up", sas: [], where: "805"}],
    helpers: [{name: "Jack", covers: "1/2"}, {name: "Gonzalo", covers: "Hot runner"}],
  }, ctx);
  const body = text(sheet.bytes);
  assert.equal(sheet.filename, "osaka-miami-sections-2026-11-03-dinner.pdf");
  assert.match(body, /\/MediaBox \[0 0 792 612\]/, "US Letter, landscape");
  for (const words of ["SERVERS", "SERVER ASSISTANTS", "Segundo", "Pick-up", "1/2", "Hot runner", "805", "23, 22"]) assert.ok(body.includes(words), `missing "${words}"`);
  assert.match(body, / c [\d.]+ [\d.]+ m| B 0 g| f 0 g/, "round tables are drawn as circles");
  assert.equal(Number(/\/Type \/Pages \/Count (\d+)/.exec(body)![1]), 1);
});

test("with side work, the sheet stands upright: the map on top, then each person's place and jobs", () => {
  const places = ["11 · 12 · 13 · 14 · 15 · 16", "17 · 18 · 19 · 20 · 21 · 22", "23 · 24 · 25 · 26 · 27 · 28", "29 · 30 · 31 · 32 · 33 · 34"];
  const person = (n: number | null, name: string, place: string, before: string, during: string, after: string) =>
    ({n, name, place, before: before ? [before] : [], during: during ? [during] : [], after: after ? [after] : []});
  const sheet = sectionsSheet({
    title: "Tuesday, November 3 · Dinner", day: "2026-11-03", service: "Dinner", width: 960, height: 520,
    tables: Array.from({length: 24}, (_, i) => ({label: String(11 + i), x: 90 + (i % 8) * 110, y: 110 + Math.floor(i / 8) * 150, round: i % 3 > 0, hw: 26, hh: 26, section: Math.floor(i / 6) + 1})),
    tags: [{n: 1, name: "Lucas", x: 365, y: 160}, {n: 2, name: "Gaby", x: 420, y: 210}, {n: 3, name: "Sofía", x: 530, y: 310}, {n: 4, name: "Valentina", x: 600, y: 455}],
    sections: [], helpers: [],
    crew: [
      {title: "Servers", people: [person(1, "Lucas Rivera", places[0], "Oshiboris and wood", "Coffee station", "Polish wine glasses"), person(2, "Gaby Soto", places[1], "Stations and menus", "Marking trays", "Roll-ups"),
        person(3, "Sofía Mendoza", places[2], "Ice buckets and fridges", "Side station", "Menus and candles away"), person(4, "Valentina Cruz", places[3], "Tables and chairs", "Coffee station", "Clean side station")]},
      {title: "S.A.s", people: [person(1, "Camila Ortiz", places[0], "Kitchen setup", "Side station", "To-go station"), person(1, "Tomás Vega", places[0], "Floor setup", "Wine glasses", "Chairs and silverware"),
        person(2, "Andrés Peña", places[1], "Sugar, tea and torches", "Trays / BTG", "Wooden plates and torches"), person(3, "Francisco Gil", places[2], "Gari, wasabi and soy", "Wine glasses", "Coffee and bar"),
        person(4, "Ricardo Luna", places[3], "Plates, candles and water", "Trays / BTG", "Trays and pitchers")]},
      {title: "Runners", people: [person(null, "Isabella Paz", "Cold runner", "", "", ""), person(null, "Mateo Ríos", "Hot runner", "", "", "Roll-ups")]},
    ],
  }, ctx);
  const body = text(sheet.bytes);
  assert.match(body, /\/MediaBox \[0 0 612 792\]/, "US Letter, upright");
  for (const words of ["WHERE", "BEFORE", "DURING", "AFTER", "Lucas Rivera", "Coffee station", "Cold runner", "Wooden plates"]) assert.ok(body.includes(words), `missing "${words}"`);
  assert.equal(Number(/\/Type \/Pages \/Count (\d+)/.exec(body)![1]), 1, "it fits on one page");
  if (process.env.SHEET_OUT) writeFileSync(process.env.SHEET_OUT, sheet.bytes);
});
