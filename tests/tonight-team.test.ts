import { test } from "node:test";
import assert from "node:assert/strict";
import { byTableNumber, jobsByPhase, jobsLine, sectionTone, SECTION_TONES } from "../lib/tonight-team.ts";

test("each section gets its own colour, and section 8 starts the colours again", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(sectionTone), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(sectionTone(SECTION_TONES + 1), 1);
  assert.equal(sectionTone(15), 1);
  assert.equal(sectionTone(0), 1, "a broken number still gets a colour");
});

test("a section's tables read in the order people count them", () => {
  assert.deepEqual(["18", "11", "801", "Bar 2", "13", "Bar 10", "12"].sort(byTableNumber), ["11", "12", "13", "18", "801", "Bar 2", "Bar 10"]);
});

test("side work under a name is grouped by part of the shift, in shift order", () => {
  const jobs = [
    {phase: "closing" as const, title: "Polish glasses"},
    {phase: "opening" as const, title: "Ice buckets"},
    {phase: "opening" as const, title: "Lemons"},
    {phase: "during" as const, title: "Coffee station"},
  ];
  assert.deepEqual(jobsByPhase(jobs).map(p => p.phase), ["opening", "during", "closing"]);
  assert.equal(jobsLine(jobs), "Opening: Ice buckets, Lemons · During the shift: Coffee station · Closing: Polish glasses");
  assert.equal(jobsLine([{phase: "closing", title: "Mop"}]), "Closing: Mop", "parts with nothing are left out");
  assert.equal(jobsLine([]), "");
});
