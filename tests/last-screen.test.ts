import assert from "node:assert/strict";
import test from "node:test";
import { clearLastScreen, mayOpen, readLastScreen, saveLastScreen } from "../lib/last-screen.ts";

function box() {
  const kept = new Map<string, string>();
  return {getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k)};
}
const screen = {user: "u1", restaurant: "r1", view: "schedule", type: "food", side: "words"};

test("a reload finds the screen it left", () => {
  const b = box();
  saveLastScreen(screen, b);
  assert.deepEqual(readLastScreen("u1", b), screen);
});

test("someone else on the same tab, a sign out or broken storage starts on Home", () => {
  const b = box();
  saveLastScreen(screen, b);
  assert.equal(readLastScreen("u2", b), null);
  clearLastScreen(b);
  assert.equal(readLastScreen("u1", b), null);
  b.setItem("heat-last-screen", "{oops");
  assert.equal(readLastScreen("u1", b), null);
  assert.equal(readLastScreen("u1", null), null);
});

test("a screen that needs access is only kept for people who still have it", () => {
  assert.equal(mayOpen("team", false, []), false);
  assert.equal(mayOpen("team", false, ["team"]), true);
  assert.equal(mayOpen("reports", false, ["preshift"]), true);
  assert.equal(mayOpen("assistant", false, []), false);
  assert.equal(mayOpen("schedule", false, []), true);
  assert.equal(mayOpen("library-settings", true, []), true);
});
