import { test } from "node:test";
import assert from "node:assert/strict";
import { WHOLE_FLOOR, sasOf, swapServer, byTableNumber, freeTablesText, jobsByPhase, jobsLine, progressOf, sectionTone, SECTION_TONES, tagText } from "../lib/tonight-team.ts";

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

test("a section's tag on the map: number, server's first name, then each S.A.", () => {
  assert.equal(tagText(1, "Ana Ruiz", ["Luis Pérez"]), "1 · Ana + Luis");
  assert.equal(tagText(4, null, []), "4 · Pick-up");
  assert.equal(tagText(2, "Carlos", ["Luis Pérez", "Sam"]), "2 · Carlos + Luis + Sam");
  assert.equal(tagText(3, " ", []), "3 · Team member");
});

test("a section's side work: done, in all, late", () => {
  assert.deepEqual(progressOf([{done: true, late: false}, {done: false, late: true}, {done: false, late: false}]), {done: 1, total: 3, late: 1});
  assert.deepEqual(progressOf([]), {done: 0, total: 0, late: 0});
});

test("tables in no section, in words", () => {
  assert.equal(freeTablesText([]), "");
  assert.equal(freeTablesText(["51"]), "Table 51 isn't in any section.");
  assert.equal(freeTablesText(["51", "52"]), "Tables 51 and 52 aren't in any section.");
  assert.equal(freeTablesText(["50", "51", "52"]), "Tables 50, 51 and 52 aren't in any section.");
});

test("a server's S.A.s: their section's, then the whole floor's, each once", () => {
  const ana = {id: "a", name: "Ana"}, luis = {id: "l", name: "Luis"};
  assert.deepEqual(sasOf([], [{section: "1", sa: [luis]}, {section: WHOLE_FLOOR, sa: [ana]}]), [ana]);
  assert.deepEqual(sasOf([luis], [{section: "1", sa: [luis]}, {section: WHOLE_FLOOR, sa: [ana, luis]}]), [luis, ana]);
  assert.deepEqual(sasOf([luis], [{section: "Hot runner", sa: [ana]}]), [luis], "runner posts don't count");
});

test("changing a section's server: two sections trade, a free server just takes it", () => {
  const ana = {id: "a"}, luis = {id: "l"}, sam = {id: "s"};
  const one = {n: 1, server: ana}, two = {n: 2, server: luis}, open = {n: 3, server: null};
  const servers = (list: {server: {id: string} | null}[]) => list.map(x => x.server?.id ?? null);
  assert.deepEqual(servers(swapServer([one, two, open], one, luis)), ["l", "a", null], "they trade");
  assert.deepEqual(servers(swapServer([one, two, open], one, sam)), ["s", "l", null], "a free server");
  assert.deepEqual(servers(swapServer([one, two, open], one, null)), [null, "l", null], "Pick-up");
  assert.deepEqual(servers(swapServer([one, two, open], open, ana)), [null, "l", "a"], "from Pick-up, the server moves");
});
