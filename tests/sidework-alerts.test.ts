// When the side work notifications go out (lib/sidework-alerts.ts), what they say, and database update 105.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { alertsDue, shiftWorks } from "../lib/sidework-alerts.ts";
import { approveSideworkMessage, shiftReminderMessage } from "../lib/push-messages.ts";
import { STARTING_SERVICES } from "../lib/services.ts";

const settings = {services: STARTING_SERVICES}; // Lunch 11:30 on weekdays, Dinner 17:00 every day
const zone = "America/New_York"; // five hours behind UTC in December
const at = (utc: string) => alertsDue(settings, zone, new Date(`2026-12-29T${utc}:00Z`)).map(a => `${a.kind} ${a.service} ${a.day}`);

test("the doors notification goes out when the doors open, on the restaurant's clock", () => {
  assert.deepEqual(at("21:55"), []);
  assert.deepEqual(at("22:00"), ["doors Dinner 2026-12-29"]);
  assert.deepEqual(at("22:19"), ["doors Dinner 2026-12-29"], "still, if it couldn't go out on time");
  assert.deepEqual(at("22:20"), []);
  assert.deepEqual(at("16:30"), ["doors Lunch 2026-12-29"]);
});

test("the managers hear two hours before, not at the last minute", () => {
  assert.deepEqual(at("19:59"), []);
  assert.deepEqual(at("20:00"), ["approve Dinner 2026-12-29"]);
  assert.deepEqual(at("21:30"), []);
});

test("no opening times saved: nothing goes out", () => {
  assert.deepEqual(alertsDue({services: null}, zone, new Date("2026-12-29T22:00:00Z")), []);
  // A time zone nobody knows falls back to Miami's.
  assert.equal(alertsDue(settings, "Nowhere/Here", new Date("2026-12-29T22:00:00Z")).length, 1);
});

test("a shift counts for its own service and day", () => {
  const dinner = {kind: "approve" as const, day: "2026-12-29", service: "Dinner" as const};
  assert.equal(shiftWorks("2026-12-29T21:00:00Z", zone, dinner, settings), true, "4 pm");
  assert.equal(shiftWorks("2026-12-29T15:00:00Z", zone, dinner, settings), false, "10 am");
  assert.equal(shiftWorks("2026-12-30T21:00:00Z", zone, dinner, settings), false, "tomorrow");
});

test("the words", () => {
  assert.deepEqual([shiftReminderMessage("en", ["Coffee station"], []).title, shiftReminderMessage("en", ["Coffee station"], []).body], ["Your station: Coffee station", "Keep an eye on it the whole shift."]);
  assert.equal(shiftReminderMessage("en", ["Coffee station"], ["Machine clean", "Milk full"]).body, "The whole shift: Machine clean, Milk full.");
  assert.match(shiftReminderMessage("es", ["Coffee station"], []).title, /^Tu estación/);
  assert.match(approveSideworkMessage("en", "Osaka", "Dinner").body, /^The dinner side work at Osaka isn't posted yet\./);
  assert.match(approveSideworkMessage("es", "Osaka", "Lunch").body, /almuerzo en Osaka/);
});

test("105: the new tables are closed to the app, and the report leaves reminders out", () => {
  const sql = readFileSync(new URL("../supabase/migrations/105_sidework_approve.sql", import.meta.url), "utf8");
  for (const table of ["sidework_notices", "server_keys"]) {
    assert.ok(sql.includes(`alter table public.${table} enable row level security;`));
    assert.ok(sql.includes(`revoke all on public.${table} from public, anon, authenticated;`));
  }
  assert.match(sql, /a\.phase is distinct from 'during'/);
});
