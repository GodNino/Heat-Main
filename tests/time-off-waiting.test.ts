import { test } from "node:test";
import assert from "node:assert/strict";
import { decidable, splitPending } from "../lib/time-off-waiting.ts";

// The Home notice, the Time off tab's number and the list use one rule (Dec 2026): a notice
// must never lead to an empty list.
const req = (id: string, user_id: string, ends_on: string, status: "pending" | "approved" | "denied" = "pending") => ({id, user_id, starts_on: ends_on, ends_on, note: "", status});

test("a request counts only if it's still to come, not yours, and on your side", () => {
  const roles = new Map([["ana", "Server"], ["luis", "Line cook"], ["me", "Manager"]]);
  const list = [req("1", "ana", "2026-12-20"), req("2", "luis", "2026-12-20"), req("3", "me", "2026-12-20"), req("4", "ana", "2026-12-05"), req("5", "ana", "2026-12-11"), req("6", "ana", "2026-12-21", "approved")];
  const owner = {userId: "me", access: {all: true, foh: true, kitchen: true}, settings: {kitchen_positions: null}, roles};
  const floor = {...owner, access: {all: false, foh: true, kitchen: false}};
  assert.deepEqual(splitPending(decidable(list, owner), "2026-12-11").waiting.map(r => r.id), ["1", "2", "5"]);
  assert.deepEqual(splitPending(decidable(list, owner), "2026-12-11").past.map(r => r.id), ["4"]);
  // A floor manager doesn't decide the kitchen's time off.
  assert.deepEqual(splitPending(decidable(list, floor), "2026-12-11").waiting.map(r => r.id), ["1", "5"]);
});
