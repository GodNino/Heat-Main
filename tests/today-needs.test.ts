import { test } from "node:test";
import assert from "node:assert/strict";
import { needsFrom, partOfDay, type Facts } from "../lib/today-needs.ts";

// A Thursday with a dinner from 5 PM to 11 PM, local time.
const at = (h: number, m = 0) => new Date(2026, 10, 19, h, m);
const dinner = [{user_id: "a", starts_at: at(17).toISOString(), ends_at: at(23).toISOString()}, {user_id: "b", starts_at: at(17).toISOString(), ends_at: at(23).toISOString()}];
const base: Facts = {shifts: dinner, posted: false, sideJobs: 0, pending: 1, released: 1, timeOff: 1, positions: 0, retakes: 0, urgent: 0,
  order: "Yuzu, sesame oil", reportToday: false, events: [{id: "e", name: "Altamar", starts_at: at(18).toISOString(), unread: 2}]};
const keys = (now: Date, f: Facts = base) => needsFrom(f, now).map(n => n.key);

test("the part of the day follows the clock and the last shift", () => {
  const end = Date.parse(dinner[0].ends_at);
  assert.equal(partOfDay(at(10), end), "morning");
  assert.equal(partOfDay(at(16), end), "afternoon");
  assert.equal(partOfDay(at(22, 30), end), "close");
  assert.equal(partOfDay(at(21), null), "afternoon");
  assert.equal(partOfDay(at(22), null), "close");
});

test("in the morning, last night's order comes first; requests wait at the end", () => {
  const list = keys(at(10));
  assert.equal(list[0], "order");
  assert.ok(list.indexOf("preshift") > 0 && list.indexOf("released") > 0);
  assert.deepEqual(list.slice(-2), ["shift_changes", "time_off"]);
});

test("before service: pre-shift, side work, the open shift and the BEO; no report yet", () => {
  const list = keys(at(16));
  assert.deepEqual(list.slice(0, 4), ["preshift", "sidework", "released", "events"]);
  assert.ok(!list.includes("order") && !list.includes("write_report"));
  const first = needsFrom(base, at(16))[0];
  assert.match(first.sub, /Service starts at 5p · 2 people will read it/);
});

test("after close: write the report, and the pre-shift no longer nags", () => {
  const list = keys(at(22, 30));
  assert.ok(list.includes("write_report"));
  assert.ok(!list.includes("preshift") && !list.includes("sidework"));
  assert.ok(!keys(at(22, 30), {...base, reportToday: true}).includes("write_report"));
});

test("an urgent report always leads, and a quiet day has nothing", () => {
  assert.equal(keys(at(16), {...base, urgent: 1})[0], "urgent");
  const quiet: Facts = {shifts: [], posted: null, sideJobs: null, pending: 0, released: 0, timeOff: 0, positions: 0, retakes: 0, urgent: 0, order: "", reportToday: false, events: []};
  assert.deepEqual(keys(at(16), quiet), []);
});

test("the BEO stops asking once the event has started", () => {
  assert.ok(keys(at(17)).includes("events"));
  assert.ok(!keys(at(18, 30)).includes("events"));
});

test("an empty day, a missing report and slipping study say so, and only when they matter", () => {
  const quiet: Facts = {...base, posted: null, sideJobs: null, pending: 0, released: 0, timeOff: 0, order: "", events: []};
  // Nobody on today's schedule while last Thursday had people: the first thing on the list.
  const empty = needsFrom({...quiet, shifts: [], lastWeek: {people: 12, hours: 71}}, at(10));
  assert.equal(empty[0].key, "schedule");
  assert.equal(empty[0].sub, "Last Thursday 12 people worked 71 h. Publish this week's schedule.");
  // A day you're closed (nobody last week either) raises nothing.
  assert.deepEqual(keys(at(10), {...quiet, shifts: [], lastWeek: {people: 0, hours: 0}}), []);
  // Last night had people and no report.
  const missed = needsFrom({...quiet, workedYesterday: 8, reportYesterday: false}, at(10));
  assert.deepEqual(missed.map(n => [n.key, n.sub, n.hot]), [["missed_report", "Wednesday's covers, sales and issues are missing.", false]]);
  assert.deepEqual(keys(at(10), {...quiet, workedYesterday: 0, reportYesterday: false}), [], "closed last night: nothing to report");
  assert.deepEqual(keys(at(10), {...quiet, workedYesterday: 8, reportYesterday: true}), []);
  // Study: under a quarter of the staff active this week, after everything else.
  const study = needsFrom({...quiet, pending: 1, study: {active: 0, staff: 18, covered: 4}}, at(10));
  assert.deepEqual(study.map(n => n.key), ["shift_changes", "assign_study"]);
  assert.equal(study[1].title, "Nobody studied this week");
  assert.equal(study[1].sub, "0 of 18 · menu covered 4%");
  assert.equal(needsFrom({...quiet, study: {active: 3, staff: 18, covered: 4}}, at(10))[0].title, "Few people studied this week");
  assert.deepEqual(keys(at(10), {...quiet, study: {active: 5, staff: 18, covered: 40}}), [], "a quarter or more is fine");
});
