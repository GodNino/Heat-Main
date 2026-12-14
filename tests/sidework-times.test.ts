// Side work times (lib/sidework-times.ts): when each part of the shift is due, from the service's opening.
import test from "node:test";
import assert from "node:assert/strict";
import { clockOf, doorsOpenIn, dueAt, extraOn, isLate, minutesOf, ownTime, phaseNow, phaseTime, realSteps, untilText } from "../lib/sidework-times.ts";

const at = (h: number, m = 0) => { const d = new Date(2026, 11, 14); d.setHours(h, m, 0, 0); return d; };
const five = 17 * 60;

test("opening is due half an hour before the doors open, during runs from the opening", () => {
  assert.equal(phaseTime("opening", five), "by 4:30");
  assert.equal(phaseTime("during", five), "from 5:00");
  assert.equal(phaseTime("closing", five), "");
  assert.equal(phaseTime("opening", null), "");
  assert.equal(clockOf(11 * 60 + 30), "11:30");
  assert.equal(clockOf(12 * 60), "12:00");
});

test("an opening job is late only today, after its time, while not done", () => {
  assert.equal(isLate("opening", false, five, at(16, 31), true), true);
  assert.equal(isLate("opening", false, five, at(16, 30), true), false);
  assert.equal(isLate("opening", true, five, at(18), true), false);
  assert.equal(isLate("opening", false, five, at(18), false), false);
  assert.equal(isLate("closing", false, five, at(23), true), false);
  assert.equal(isLate("opening", false, null, at(23), true), false);
});

test("the part of the shift happening now, and the countdown to the doors", () => {
  assert.equal(phaseNow(five, at(16), true), "opening");
  assert.equal(phaseNow(five, at(17), true), "during");
  assert.equal(phaseNow(five, at(16), false), null);
  assert.equal(doorsOpenIn(five, at(16, 35)), "Doors open in 25 min");
  assert.equal(doorsOpenIn(five, at(15, 55)), "Doors open in 1 h 5 min");
  assert.equal(doorsOpenIn(five, at(15)), "Doors open in 2 h");
  assert.equal(doorsOpenIn(five, at(17)), "");
});

test("a job whose only step is its own name has no steps to show", () => {
  assert.deepEqual(realSteps("Fold napkins", ["Fold napkins"]), []);
  assert.deepEqual(realSteps("Polish glassware", ["Wine glasses", "Sake cups"]), ["Wine glasses", "Sake cups"]);
});

test("someone given side work for a while: on until their last day, then off by themselves", () => {
  assert.equal(extraOn(undefined, "2026-12-14"), false);
  assert.equal(extraOn(null, "2026-12-14"), true);
  assert.equal(extraOn("2027-01-31", "2027-01-31"), true);
  assert.equal(extraOn("2027-01-31", "2027-02-01"), false);
  assert.equal(untilText("2027-01-31"), "until Jan 31");
  assert.equal(untilText(null), "");
});

test("a Before service job's own Due by time", () => {
  assert.equal(minutesOf("17:30:00"), 1050);
  assert.equal(minutesOf(null), null);
  assert.equal(dueAt(1080, "17:30"), 1050); // doors 6:00, due 5:30
  assert.equal(dueAt(1080, null), 1050); // no own time: half an hour before
  assert.equal(dueAt(720, "17:30"), 690); // lunch at 12: 5:30 doesn't apply
  assert.equal(dueAt(null, "17:45"), 1065); // no doors time saved: its own time still counts
  assert.equal(ownTime("opening", 1080, "17:00"), "by 5:00");
  assert.equal(ownTime("opening", 1080, "17:30"), "");
  assert.equal(ownTime("closing", 1080, "17:00"), "");
  const at = (h: number, m: number) => new Date(2026, 11, 14, h, m);
  assert.equal(isLate("opening", false, 1080, at(17, 10), true, "17:00"), true);
  assert.equal(isLate("opening", false, 1080, at(17, 10), true), false);
});
