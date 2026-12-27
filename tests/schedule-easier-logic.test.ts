import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SETTINGS, readNeeds, type ScheduleSettings, type Shift } from "../lib/schedule.ts";
import { choiceFor, coverageOf, freeThatDay, fromSaved, halvesOf, needOf, ontoWeek, quickChoices, reviewOf, toSaved, withNeed } from "../lib/schedule-easier.ts";
import { STARTING_SERVICES } from "../lib/services.ts";
import { mayDelete } from "../lib/schedule-sides.ts";
import { PUSH_EVENTS, SCHEDULE_EVENTS, pushMessage } from "../lib/push-messages.ts";

const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString(); // Dec 2026: 21 is a Monday
let n = 0;
const shift = (user: string, day: number, a: number, b: number, extra: Partial<Shift> = {}): Shift => ({id: `s${++n}`, restaurant_id: "r", user_id: user, position: "Server", starts_at: at(day, a), ends_at: at(day, b), note: "", published: true, ...extra});
const settings: ScheduleSettings = {...DEFAULT_SETTINGS, services: STARTING_SERVICES};

test("coverage counts each service, doubles in both, and says who is short", () => {
  const day = new Date(2026, 11, 25);
  const needs = withNeed(withNeed(null, [5, 6], "Server", 1, 3), [5, 6], "Server", 0, 1);
  const shifts = [shift("a", 25, 17, 23), shift("b", 25, 11, 17), shift("c", 25, 11, 23), shift("d", 25, 17, 23, {on_call: true}), shift("e", 25, 17, 23)];
  const off = [{id: "t", user_id: "e", starts_on: "2026-12-25", ends_on: "2026-12-25", note: "", status: "approved" as const}];
  const c = coverageOf(day, shifts, {...settings, staff_needs: needs}, off);
  assert.deepEqual(c.people, [2, 2]);
  assert.deepEqual(c.short, [{half: 1, position: "Server", have: 2, need: 3}]);
  assert.deepEqual(coverageOf(day, shifts, {...settings, staff_needs: needs}, off, () => false).short, []);
  assert.deepEqual(halvesOf(shift("a", 25, 11, 18), settings), [0]);
  // A day that serves no lunch is never short at lunch.
  const dinnerOnly = {...settings, staff_needs: needs, services: {...STARTING_SERVICES, Lunch: {...STARTING_SERVICES.Lunch, on: false}}};
  assert.ok(coverageOf(day, [], dinnerOnly, []).short.every(s => s.half === 1));
});

test("how many you need: set by kind of day, read safely, zero clears it", () => {
  const needs = withNeed(null, [1, 2, 3, 4], "Server", 1, 4);
  assert.deepEqual(needOf(needs, 3, "server"), [0, 4]);
  assert.deepEqual(withNeed(needs, [1, 2, 3, 4], "Server", 1, 0), {});
  assert.deepEqual(readNeeds({"5": {Server: [2, "4"], Host: [0, 0]}, "9": {Server: [1, 1]}, "1": []}), {"5": {Server: [2, 4]}});
  assert.equal(readNeeds([]), null);
});

test("saved weeks land on the right weekday whatever day the week starts, and keep late closes", () => {
  const saved = toSaved([shift("a", 25, 17, 23), {...shift("b", 26, 18, 23), ends_at: at(27, 1)}]);
  assert.deepEqual(saved.map(s => [s.weekday, s.start, s.minutes]), [[5, "17:00", 360], [6, "18:00", 420]]);
  // A week that starts on Thursday (Osaka): Dec 31 – Jan 6.
  const rows = fromSaved(saved, new Date(2026, 11, 31), "r");
  assert.equal(new Date(rows[0].starts_at).toDateString(), new Date(2027, 0, 1).toDateString());
  assert.equal(new Date(rows[1].ends_at).getHours(), 1);
  assert.equal(ontoWeek([shift("a", 25, 17, 23)], new Date(2026, 11, 28), "r")[0].starts_at, new Date(2027, 0, 1, 17).toISOString());
  assert.deepEqual(fromSaved([{user_id: "a", position: "Server", weekday: 5, start: "bad", minutes: 60}], new Date(2026, 11, 28), "r"), []);
});

test("quick shifts, who is free, and what Publish will say", () => {
  assert.deepEqual(quickChoices(settings).map(c => c.name), ["Lunch", "Dinner", "Double"]);
  assert.equal(choiceFor(1, new Date(2026, 11, 25), settings).name, "Dinner");
  assert.deepEqual(quickChoices({shift_presets: [{name: "PM", start: "16:00", end: "22:00"}]}).map(c => c.name), ["PM"]);
  const free = freeThatDay([{user_id: "a"}, {user_id: "b"}, {user_id: "c"}], new Date(2026, 11, 25), [shift("a", 25, 17, 23)], [{id: "u", user_id: "b", weekday: 5, starts: null, ends: null, note: ""}], []);
  assert.deepEqual(free.map(p => p.user_id), ["c"]);
  const was = {user_id: "a", position: "Server", starts_at: at(25, 11), ends_at: at(25, 17)};
  const r = reviewOf([shift("a", 25, 17, 23, {published: false, was}), shift("b", 24, 17, 23, {published: false, was}), shift("c", 23, 17, 23, {published: false})]);
  assert.deepEqual(r.lines.map(l => l.kind), ["new", "moved", "changed"]);
  assert.deepEqual(r.people.sort(), ["a", "b", "c"]);
});

test("the other side can't delete a shift the team has seen, even mid-change; every new notification speaks both languages", () => {
  const kitchen = {all: false, foh: false, kitchen: true};
  assert.equal(mayDelete({position: "Server", published: false, was: null}, kitchen, settings), true);
  assert.equal(mayDelete({position: "Server", published: false, was: {user_id: "a", position: "Server", starts_at: at(25, 11), ends_at: at(25, 17)}}, kitchen, settings), false);
  for (const event of SCHEDULE_EVENTS) { assert.ok((PUSH_EVENTS as readonly string[]).includes(event)); for (const lang of ["en", "es"]) assert.ok(pushMessage(event as typeof PUSH_EVENTS[number], lang, "Sample").body.includes("Sample")); }
});
