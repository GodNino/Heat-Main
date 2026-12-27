import { test } from "node:test";
import assert from "node:assert/strict";
import { changingShifts, nextShift, withChanging } from "../lib/schedule-changing.ts";
import type { Shift } from "../lib/schedule.ts";

const s = (id: string, start: string, end: string, extra: Partial<Shift> = {}): Shift => ({id, restaurant_id: "r", user_id: "a", position: "Server", starts_at: start, ends_at: end, note: "", published: true, ...extra});
const client = (answer: unknown) => ({rpc: async () => answer}) as unknown as Parameters<typeof changingShifts>[0];

test("a shift being changed joins the published ones, once, in time order", async () => {
  const rows = [{id: "x", user_id: "a", position: "Server", starts_at: "2031-03-04T22:00:00+00:00", ends_at: "2031-03-05T02:00:00+00:00"}, {id: "y", user_id: "b", position: "Server", starts_at: "2031-03-04T22:00:00+00:00", ends_at: "2031-03-05T02:00:00+00:00"}];
  const mine = await changingShifts(client({data: rows, error: null}), "r", new Date(), new Date(), "a");
  assert.deepEqual(mine.map(m => [m.id, m.changing]), [["x", true]]);
  const all = withChanging([s("z", "2031-03-06T22:00:00Z", "2031-03-07T02:00:00Z"), s("w", "2031-03-03T22:00:00Z", "2031-03-04T02:00:00Z")], mine);
  assert.deepEqual(all.map(a => a.id), ["w", "x", "z"]);
  assert.equal(withChanging([s("x", "2031-03-04T20:00:00Z", "2031-03-05T02:00:00Z")], mine).length, 1);
  assert.equal(nextShift([], mine, Date.parse("2031-03-05T01:00:00Z"))?.id, "x");
  assert.equal(nextShift([], mine, Date.parse("2031-03-05T03:00:00Z")), null);
});

test("before the database update there is simply nothing being changed", async () => {
  assert.deepEqual(await changingShifts(client({data: null, error: {message: "function does not exist"}}), "r", new Date(), new Date()), []);
  assert.deepEqual(await changingShifts({rpc: async () => { throw new Error("offline"); }} as unknown as Parameters<typeof changingShifts>[0], "r", new Date(), new Date()), []);
});
