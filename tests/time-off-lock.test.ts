import { test } from "node:test";
import assert from "node:assert/strict";
import { approvedOffOn, notOnTimeOff, dayBlocks, type TimeOff } from "../lib/schedule.ts";

const off: TimeOff[] = [
  {id: "a", user_id: "diego", starts_on: "2026-12-26", ends_on: "2026-12-27", note: "", status: "approved", decided_by: "gaby"},
  {id: "p", user_id: "ana", starts_on: "2026-12-26", ends_on: "2026-12-26", note: "", status: "pending"},
];

test("an approved day off is locked, a waiting one is not", () => {
  assert.equal(approvedOffOn("diego", "2026-12-26", off)?.id, "a");
  assert.equal(approvedOffOn("diego", "2026-12-28", off), undefined);
  assert.equal(approvedOffOn("ana", "2026-12-26", off), undefined);
});

test("copies never land on an approved day off", () => {
  const at = (user_id: string, d: number) => ({user_id, starts_at: new Date(2026, 11, d, 17).toISOString()});
  assert.deepEqual(notOnTimeOff([at("diego", 26), at("diego", 28), at("ana", 26)], off).map(r => `${r.user_id}${new Date(r.starts_at).getDate()}`), ["diego28", "ana26"]);
});

test("the approved block says who approved it", () => {
  assert.deepEqual(dayBlocks("diego", new Date(2026, 11, 26), [], off), [{kind: "time_off", label: "All day", by: "gaby"}]);
});
