import { test } from "node:test";
import assert from "node:assert/strict";
import { newToReview, seenNow, settleSeen } from "../lib/training-seen.ts";

const p = (user_id: string, under80: number, changed: number) => ({user_id, under80, changed});
const ids = (list: {user_id: string}[]) => list.map(x => x.user_id);

test("before Training is opened, everyone to review is new", () => {
  assert.deepEqual(ids(newToReview([p("a", 2, 0), p("b", 0, 1), p("c", 0, 0)], {})), ["a", "b"]);
});

test("after opening, nobody is new until something more comes in", () => {
  const people = [p("a", 2, 0), p("b", 0, 1)];
  const seen = seenNow(people);
  assert.deepEqual(newToReview(people, seen), []);
  assert.deepEqual(ids(newToReview([...people, p("c", 1, 0)], seen)), ["c"]);
  assert.deepEqual(ids(newToReview([p("a", 3, 0), p("b", 0, 1)], seen)), ["a"]);
  assert.deepEqual(ids(newToReview([p("a", 1, 1), p("b", 0, 1)], seen)), ["a"], "one fixed and one changed dish is still news");
});

test("a fixed quiz is forgotten, so failing again counts as new", () => {
  const seen = settleSeen([p("a", 1, 0), p("b", 0, 0), p("c", 4, 0)], seenNow([p("a", 2, 0), p("b", 0, 1)]));
  assert.deepEqual(seen, {a: {under80: 1, changed: 0}}, "a new person isn't marked as seen");
  assert.deepEqual(ids(newToReview([p("a", 2, 0), p("b", 0, 1)], seen)), ["a", "b"]);
});
