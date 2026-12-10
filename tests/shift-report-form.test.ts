import { test } from "node:test";
import assert from "node:assert/strict";
import { change, compTotal, issueTitle, joinShoutouts, splitShoutouts, toggleItem, weekBefore } from "../lib/shift-report.ts";

// The shift report form (Dec 2026): tap-to-add low stock and shout-outs, comps, and last week's numbers.
test("tapping a suggestion adds it to the list once and takes it out again", () => {
  assert.equal(toggleItem("", "Uni"), "Uni");
  assert.equal(toggleItem("Uni", "Yuzu"), "Uni, Yuzu");
  assert.equal(toggleItem("Uni, Yuzu, Albariño", "Yuzu"), "Uni, Albariño");
  assert.equal(toggleItem("Uni, Yuzu", "Uni"), "Yuzu");
  assert.equal(toggleItem("Uni, Yuzu", "yuzu"), "Uni");
  assert.equal(toggleItem("2 cases of uni\n", "Yuzu"), "2 cases of uni\nYuzu");
  // A name inside another word is not the same item.
  assert.equal(toggleItem("Unagi sauce", "Una"), "Unagi sauce, Una");
});

test("shout-outs keep the names as chips and the rest as the why", () => {
  const roster = ["Ana", "Mia", "Luis"];
  assert.deepEqual(splitShoutouts("Ana, Mia: covered the bar", roster), {names: ["Ana", "Mia"], why: "covered the bar"});
  assert.deepEqual(splitShoutouts("ana", roster), {names: ["Ana"], why: ""});
  assert.deepEqual(splitShoutouts("Everyone: great night", roster), {names: [], why: "Everyone: great night"});
  assert.deepEqual(splitShoutouts("Kitchen crushed it", roster), {names: [], why: "Kitchen crushed it"});
  assert.equal(joinShoutouts(["Ana", "Mia"], "covered the bar"), "Ana, Mia: covered the bar");
  assert.equal(joinShoutouts([], "Kitchen crushed it"), "Kitchen crushed it");
  assert.equal(joinShoutouts(["Ana"], " "), "Ana");
});

test("comps add up and show on the issue", () => {
  const issues = [{kind: "complaint" as const, note: "Slow mains", comp: 45}, {kind: "complaint" as const, note: "", comp: 30}, {kind: "equipment" as const, note: "Ice machine"}];
  assert.equal(compTotal({issues}), 75);
  assert.equal(issueTitle(issues[0]), "Guest complaint or comp · $45 comped");
  assert.equal(issueTitle(issues[2]), "Equipment");
});

test("last week's numbers compare the same weekday", () => {
  assert.equal(weekBefore("2026-12-10"), "2026-12-03");
  assert.equal(weekBefore("2026-03-03"), "2026-02-24");
  assert.deepEqual(change(184, 162), {pct: 14, text: "▲ 14%"});
  assert.deepEqual(change(90, 100), {pct: -10, text: "▼ 10%"});
  assert.equal(change(100, 0), null);
  assert.equal(change(100, null), null);
});
