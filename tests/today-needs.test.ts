import { test } from "node:test";
import assert from "node:assert/strict";
import { askWords, needsFrom, nightWords, partOfDay, type Facts } from "../lib/today-needs.ts";

// A Thursday with a dinner from 5 PM to 11 PM, local time.
const at = (h: number, m = 0) => new Date(2026, 10, 19, h, m);
const dinner = [{user_id: "a", starts_at: at(17).toISOString(), ends_at: at(23).toISOString()}, {user_id: "b", starts_at: at(17).toISOString(), ends_at: at(23).toISOString()}];
const service: Facts["service"] = {name: "Dinner", opens: 17 * 60, firstIn: 17 * 60, people: 2, servers: 1, sas: 1, sections: true, side: "none"};
const base: Facts = {shifts: dinner, service, servicesSaved: true, canSchedule: true, posted: false, pending: 1, released: 1, timeOff: [{name: "Lucas", from: "2026-11-22", to: "2026-11-22"}], positions: 0, retakes: 0, urgent: 0,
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
  assert.deepEqual([first.title, first.sub], ["Post the pre-shift", "Dinner starts at 5:00 PM"]);
});

test("after close: write the report, and the pre-shift no longer nags", () => {
  const list = keys(at(22, 30));
  assert.ok(list.includes("write_report"));
  assert.ok(!list.includes("preshift") && !list.includes("sidework"));
  assert.ok(!keys(at(22, 30), {...base, reportToday: true}).includes("write_report"));
});

test("an urgent report always leads, and a quiet day has nothing", () => {
  assert.equal(keys(at(16), {...base, urgent: 1})[0], "urgent");
  const quiet: Facts = {shifts: [], service: null, servicesSaved: true, canSchedule: true, posted: null, pending: 0, released: 0, timeOff: [], positions: 0, retakes: 0, urgent: 0, order: "", reportToday: false, events: []};
  assert.deepEqual(keys(at(16), quiet), []);
});

test("the BEO stops asking once the event has started", () => {
  assert.ok(keys(at(17)).includes("events"));
  assert.ok(!keys(at(18, 30)).includes("events"));
});

const calm: Facts = {...base, posted: null, pending: 0, released: 0, timeOff: [], order: "", events: [], service: {...service!, side: "sent"}};
const nobody = {...service!, people: 0};

test("nobody on the schedule leads the list, unless you're closed", () => {
  const empty = needsFrom({...calm, shifts: [], service: nobody}, at(10));
  assert.deepEqual(empty.map(n => [n.key, n.title, n.action]), [["schedule", "Nobody is scheduled today", "Open the schedule"]]);
  // Lunch has people and dinner doesn't.
  assert.equal(needsFrom({...calm, service: nobody}, at(16))[0].title, "Nobody is scheduled for dinner");
  assert.deepEqual(keys(at(10), {...calm, shifts: [], service: null}), [], "closed today");
  assert.deepEqual(keys(at(10), {...calm, shifts: [], service: nobody, canSchedule: false}), [], "not theirs to fix");
  // Services not saved: only when the same day last week had people.
  assert.deepEqual(keys(at(10), {...calm, servicesSaved: false, shifts: [], service: null, lastWeek: 12}), ["schedule"]);
  assert.deepEqual(keys(at(10), {...calm, servicesSaved: false, shifts: [], service: null, lastWeek: 0}), []);
});

test("side work and sections are one line, and say which is missing", () => {
  const of = (sections: boolean | null, side: "sent" | "started" | "none" | null) => needsFrom({...calm, service: {...service!, sections, side}}, at(16)).map(n => [n.title, n.sub]);
  assert.deepEqual(of(false, "none"), [["Side work and sections not sent", "Ready for you to approve for dinner"]]);
  assert.deepEqual(of(true, "started"), [["Side work not sent", "Started, not sent yet"]]);
  assert.deepEqual(of(false, "sent"), [["Sections not sent", "1 server and 1 S.A. for dinner"]]);
  assert.deepEqual(of(true, "sent"), []);
  assert.deepEqual(of(null, null), [], "couldn't be read: says nothing");
});

test("nights with no report", () => {
  const one = (missed: string[]) => needsFrom({...calm, missed}, at(10)).map(n => [n.key, n.title, n.sub]);
  assert.deepEqual(one(["2026-11-18"]), [["missed_report", "No report from last night", "Wednesday's covers, sales and issues are missing."]]);
  assert.deepEqual(one(["2026-11-17"]), [["missed_report", "Tuesday has no report", "Tuesday's covers, sales and issues are missing."]]);
  assert.deepEqual(one(["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18"]), [["missed_reports", "4 nights have no report", "Sunday to Wednesday"]]);
  assert.deepEqual(one([]), []);
  assert.equal(nightWords(["2026-11-15", "2026-11-17"]), "Sunday, Tuesday");
});

test("a single time off request says who, which day and their shift", () => {
  const shift = {starts_at: new Date(2026, 10, 22, 17).toISOString(), ends_at: new Date(2026, 10, 22, 23).toISOString()};
  const [ask] = needsFrom({...calm, timeOff: [{name: "Lucas", from: "2026-11-22", to: "2026-11-22", shift}]}, at(10));
  assert.deepEqual([ask.who, ask.title, ask.sub], ["Lucas", "asked for Sunday off", "On the schedule 5p–11p that day"]);
  assert.equal(needsFrom({...calm, timeOff: [base.timeOff[0], base.timeOff[0]]}, at(10))[0].title, "2 time off requests");
  assert.equal(askWords({from: "2026-11-19", to: "2026-11-19"}, at(10)), "asked for today off");
  assert.equal(askWords({from: "2026-11-26", to: "2026-11-26"}, at(10)), "asked for Nov 26 off");
  assert.equal(askWords({from: "2026-11-22", to: "2026-11-25"}, at(10)), "asked for Nov 22 – Nov 25 off");
});

test("study slipping comes after everything else", () => {
  const study = needsFrom({...calm, pending: 1, study: {active: 0, staff: 18, covered: 4}}, at(10));
  assert.deepEqual(study.map(n => n.key), ["shift_changes", "assign_study"]);
  assert.deepEqual([study[1].title, study[1].sub], ["Nobody studied this week", "0 of 18 · menu covered 4%"]);
  assert.equal(needsFrom({...calm, study: {active: 3, staff: 18, covered: 4}}, at(10))[0].title, "Few people studied this week");
  assert.deepEqual(keys(at(10), {...calm, study: {active: 5, staff: 18, covered: 40}}), [], "a quarter or more is fine");
});
