import { test } from "node:test";
import assert from "node:assert/strict";
import { allergyChips, cardService, crewWords, dayLine, missedNights } from "../lib/tonight-card.ts";
import { STARTING_SERVICES } from "../lib/services.ts";

// Thursday, November 19 2026, local time.
const at = (h: number, m = 0, day = 19) => new Date(2026, 10, day, h, m);
const shift = (user_id: string, position: string, from: number, to: number) => ({user_id, position, starts_at: at(from).toISOString(), ends_at: at(to).toISOString()});
const saved = {services: STARTING_SERVICES};

test("the card follows the day: lunch, then dinner, and dinner stays after close", () => {
  const today = [shift("a", "Server", 11, 16), shift("b", "Server", 17, 23)];
  const of = (h: number) => { const s = cardService(at(h), saved, today)!; return [s.name, s.shifts.map(x => x.user_id).join(), s.over]; };
  assert.deepEqual(of(12), ["Lunch", "a", false]);
  assert.deepEqual(of(17), ["Dinner", "b", false]);
  assert.deepEqual(cardService(new Date(at(23).getTime() + 60_000), saved, today)!.over, true);
  assert.equal(cardService(at(18), saved, [])!.name, "Dinner");
  const closed = {services: {...STARTING_SERVICES, Lunch: {...STARTING_SERVICES.Lunch, on: false}, Dinner: {...STARTING_SERVICES.Dinner, days: [5, 6]}}};
  assert.equal(cardService(at(12), closed, []), null);
});

test("the crew in words: floor positions by size, the kitchen as one", () => {
  const crew = [["a", "Server"], ["b", "Server"], ["c", "S.A."], ["d", "S.A."], ["e", "S.A."], ["f", "Bar"], ["g", "Host"], ["h", "Sushi 1"], ["i", "Line cook"]].map(([id, p]) => shift(id, p, 17, 23));
  assert.deepEqual(crewWords([...crew, crew[0]], {kitchen_positions: ["Line cook"]}), ["3 S.A.s", "2 servers", "1 bar", "1 host", "2 in the kitchen"]);
  assert.deepEqual(crewWords([], {kitchen_positions: null}), []);
});

test("guests' allergies as chips", () => {
  const note = (who: string, what: string) => ({who, what, plan: ""});
  assert.deepEqual(allergyChips([note("2 people", "Shellfish")]), ["2 shellfish allergies"]);
  assert.deepEqual(allergyChips([note("Table 4", "shellfish allergy"), note("Ana", "Shellfish"), note("3 guests", "Vegetarian"), note("", " ")]), ["2 shellfish allergies", "3 vegetarian"]);
  assert.deepEqual(allergyChips([note("Seat 2", "Fish")]), ["1 fish allergy"]);
});

test("the day in one line", () => {
  assert.deepEqual(dayLine({working: 14, events: 1, out: 1, posted: true}), ["14 working", "1 event", "1 dish out"]);
  assert.deepEqual(dayLine({working: 0, events: 0, out: 0, posted: false}), ["Nobody scheduled", "No events", "Pre-shift not posted"]);
  assert.deepEqual(dayLine({working: 1, events: 2, out: 0, posted: null}), ["1 working", "2 events"]);
});

test("nights with no report: open days this week, and always last night", () => {
  const none = new Set<string>(), monday = at(0, 0, 16);
  assert.deepEqual(missedNights(at(10), monday, saved, new Set(["2026-11-17"]), none), ["2026-11-16", "2026-11-18"]);
  assert.deepEqual(missedNights(at(10), at(0), saved, none, none), ["2026-11-18"], "the week starts today");
  const closedMondays = {services: {...STARTING_SERVICES, Lunch: {...STARTING_SERVICES.Lunch, on: false}, Dinner: {...STARTING_SERVICES.Dinner, days: [0, 2, 3, 4, 5, 6]}}};
  assert.deepEqual(missedNights(at(10), monday, closedMondays, none, none), ["2026-11-17", "2026-11-18"]);
  assert.deepEqual(missedNights(at(10), monday, {services: null}, none, new Set(["2026-11-17"])), ["2026-11-17"], "no services saved: only nights someone worked");
});
