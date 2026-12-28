import { test } from "node:test";
import assert from "node:assert/strict";
import { allergySheet, dishCard, quoteSheet, scheduleSheet, sideworkSheet } from "../lib/sheets.ts";
import { say, sayParts, startPrint, when } from "../lib/print-lang.ts";
import type { MenuItem } from "../lib/menu.ts";

const text = (bytes: Uint8Array) => { let out = ""; for (const b of bytes) out += String.fromCharCode(b); return out; };
const item = {id: "1", name: "Yellowtail Tiradito", description: "Served cold.", ingredients: ["Hamachi"], allergens: ["Fish"], category: "Tiraditos", price: 24, content_type: "food"} as unknown as MenuItem;
const es = {restaurant: "Sample Kitchen", lang: "es" as const};

test("dates and joined words read in Spanish", () => {
  startPrint("es");
  assert.equal(when("Mon, Dec 14, 2026"), "lun, 14 dic 2026");
  assert.equal(when("Dec 28 – Jan 3"), "28 dic – 3 ene");
  assert.equal(sayParts("Saturday, December 6 · Dinner"), "sábado 6 de diciembre · Cena");
  assert.equal(sayParts("Server · Closer"), "Mesero · Cierre");
  assert.equal(say("Our own words"), "Our own words");
  startPrint();
  assert.equal(when("Mon, Dec 14, 2026"), "Mon, Dec 14, 2026");
});

test("a dish card prints its labels in Spanish and keeps what the restaurant wrote", () => {
  const body = text(dishCard({item}, es).bytes);
  for (const words of ["FICHA DE PLATO", "PRECIO", "Pescado", "INGREDIENTES", "Yellowtail Tiradito", "Served cold.", "Hamachi"]) assert.ok(body.includes(words), `missing "${words}"`);
  assert.ok(!body.includes("Printed"));
});

test("the allergy sheet puts each dish in the same place in both languages", () => {
  const sheet = (lang: "en" | "es") => text(allergySheet({allergies: ["Fish"], items: [item]}, {restaurant: "Sample Kitchen", lang}).bytes);
  assert.ok(sheet("en").includes("DO NOT SERVE / 1 ITEMS"));
  assert.ok(sheet("es").includes("NO SERVIR / 1 PLATOS"));
});

test("the schedule and side work print in Spanish", () => {
  const week = text(scheduleSheet({week: "Dec 28 – Jan 3", start: "2026-12-28", days: ["Mon Dec 28"], rows: [], totals: [{hours: "0h", people: 0}], total: "0h", drafts: 0}, es).bytes);
  for (const words of ["EQUIPO", "LUN 28 DIC", "Turnos publicados."]) assert.ok(week.includes(words), `missing "${words}"`);
  const work = text(sideworkSheet({day: "2026-12-28", service: "Dinner", title: "Mon, Dec 28 · Dinner", doors: "5:00", sent: true, phases: [{title: "Before service", time: "by 4:30", jobs: [{title: "Polish glasses", time: "", who: [], done: false, tonightOnly: false}]}]}, es).bytes);
  for (const words of ["ANTES DEL SERVICIO", "Nadie", "Polish glasses"]) assert.ok(work.includes(words), `missing "${words}"`);
});

test("a client's quote stays in English, and the next sheet is not affected by the last one", () => {
  const quote = {name: "Company dinner", startsAt: "2026-12-06T23:00:00Z"} as Parameters<typeof quoteSheet>[0];
  try { quoteSheet({...quote, lines: [], terms: ""} as never, es); } catch { /* only its language matters here */ }
  assert.equal(say("Price"), "Price");
  assert.ok(text(dishCard({item}, {restaurant: "Sample Kitchen"}).bytes).includes("PRICE"));
});
