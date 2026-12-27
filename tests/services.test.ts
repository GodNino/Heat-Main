import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { STARTING_SERVICES, chipsFor, daysWords, nextUp, readServices, serviceAt, serviceForStart, serviceToReport, servicesOn, splitOf, splitTimes, toggleDay, worksService, inHowLong, type CardShift } from "../lib/services.ts";

// Dec 2026: the 14th is a Monday, the 19th a Saturday, the 15th a Tuesday.
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
const iso = (day: number, h: number, m = 0) => at(day, h, m).toISOString();
const osaka = {services: STARTING_SERVICES};

test("services: which service a shift belongs to, with and without saved services", () => {
  // Not saved: the old rule. Before "Dinner starts at" (4pm unless set) is Lunch on a weekday, Brunch on a weekend.
  assert.equal(serviceForStart(at(14, 11), {}), "Lunch");
  assert.equal(serviceForStart(at(19, 10), {}), "Brunch");
  assert.equal(serviceForStart(at(14, 16), {}), "Dinner");
  assert.equal(serviceForStart(at(14, 15), {dinner_starts: 15}), "Dinner");

  // Saved: halfway between the openings. Weekday 11:30 and 5:00 → 2:15 PM; weekend 10:30 and 5:00 → 1:45 PM.
  assert.equal(splitOf(at(14, 0), osaka), 14 * 60 + 15);
  assert.equal(splitOf(at(19, 0), osaka), 13 * 60 + 45);
  assert.equal(serviceForStart(at(14, 14), osaka), "Lunch");
  assert.equal(serviceForStart(at(14, 14, 15), osaka), "Dinner");
  assert.equal(serviceForStart(at(14, 16), osaka), "Dinner");
  assert.equal(serviceForStart(at(19, 9, 30), osaka), "Brunch");
  assert.equal(serviceForStart(at(19, 14), osaka), "Dinner");
  assert.ok(worksService(iso(19, 9, 30), "Lunch", osaka), "any daytime service counts as the daytime half");

  // A dinner-only Monday: every shift is dinner, and the chips only offer Dinner.
  const noMondayLunch = {services: {...STARTING_SERVICES, Lunch: {...STARTING_SERVICES.Lunch, days: [2, 3, 4, 5]}}};
  assert.deepEqual(servicesOn(at(14, 0), noMondayLunch).map(s => s.name), ["Dinner"]);
  assert.equal(serviceForStart(at(14, 11), noMondayLunch), "Dinner");
  assert.deepEqual(chipsFor(at(14, 0), noMondayLunch), ["Dinner"]);
  assert.deepEqual(chipsFor(at(14, 0), noMondayLunch, "Lunch"), ["Dinner", "Lunch"], "a picked service stays offered");
  assert.deepEqual(chipsFor(at(14, 0), {}), ["Brunch", "Lunch", "Dinner"], "not saved: all three, as before");

  // Where a screen starts.
  assert.equal(serviceAt(at(19, 9), osaka), "Brunch");
  assert.equal(serviceAt(at(19, 15), osaka), "Dinner");
  assert.equal(serviceAt(at(15, 12), osaka), "Lunch");
  assert.equal(serviceAt(at(15, 12), {}), "Lunch");
  assert.equal(serviceAt(at(15, 17), {}), "Dinner");
});

test("services: the setting reads safely, keeps one daytime service a day, and says where days split", () => {
  assert.equal(readServices(null), null);
  assert.equal(readServices([1, 2]), null);
  const read = readServices({Lunch: {on: true, days: [5, 1, 1, 9], opens: "11:30"}, Dinner: {on: true, days: [], opens: "17:00"}})!;
  assert.deepEqual(read.Lunch, {on: true, days: [1, 5], opens: "11:30"});
  assert.equal(read.Dinner.on, false, "a service with no days is off");
  assert.equal(read.Brunch.on, false, "a missing service is off");

  const {services, movedFrom} = toggleDay(STARTING_SERVICES, "Brunch", 5);
  assert.equal(movedFrom, "Lunch");
  assert.deepEqual(services.Brunch.days, [0, 5, 6]);
  assert.deepEqual(services.Lunch.days, [1, 2, 3, 4]);
  assert.equal(toggleDay(STARTING_SERVICES, "Dinner", 1).movedFrom, null, "dinner never takes a day from lunch");

  assert.deepEqual(splitTimes(STARTING_SERVICES), [{minutes: 14 * 60 + 15, days: [1, 2, 3, 4, 5]}, {minutes: 13 * 60 + 45, days: [6, 0]}]);
  assert.equal(daysWords([1, 2, 3, 4, 5]), "Mon – Fri");
  assert.equal(daysWords([0, 6]), "Sat, Sun");
  assert.equal(daysWords([5, 6, 0]), "Fri – Sun");
  assert.equal(daysWords([0, 1, 2, 3, 4, 5, 6]), "Every day");
  assert.equal(daysWords([1, 3, 5]), "Mon, Wed, Fri");
  assert.equal(inHowLong(at(14, 16, 15), 17 * 60), "in 45 min");
  assert.equal(inHowLong(at(14, 15, 45), 17 * 60), "in 1 h 15 min");
  assert.equal(inHowLong(at(14, 17, 5), 17 * 60), "");
});

test("services: the Before the shift card follows the day", () => {
  const shift = (user: string, day: number, from: number, to: number, position = "Server"): CardShift => ({user_id: user, starts_at: iso(day, from), ends_at: iso(day, to), position});
  const saturday = [shift("a", 19, 9, 15), shift("b", 19, 9, 15, "Server assistant"), shift("c", 19, 16, 23), shift("d", 19, 16, 23)];

  const morning = nextUp(at(19, 8), osaka, saturday)!;
  assert.equal(morning.name, "Brunch");
  assert.equal(morning.opens, 10 * 60 + 30);
  assert.equal(morning.shifts.length, 2);
  assert.equal(morning.later?.name, "Dinner");

  const afternoon = nextUp(at(19, 15), osaka, saturday)!;
  assert.equal(afternoon.name, "Dinner");
  assert.equal(afternoon.firstIn, 16 * 60);
  assert.equal(afternoon.later, null);

  assert.equal(nextUp(at(19, 23, 30), osaka, saturday), null, "after the last shift the card steps aside");

  // Brunch people all gone home before the split: the card moves on to dinner.
  const early = [shift("a", 19, 8, 12), shift("c", 19, 16, 23)];
  assert.equal(nextUp(at(19, 12, 30), osaka, early)!.name, "Dinner");

  // Not saved: a day with only dinner shifts has no lunch on the card.
  const dinnerOnly = [shift("c", 15, 16, 23)];
  const unsaved = nextUp(at(15, 10), {}, dinnerOnly)!;
  assert.equal(unsaved.name, "Dinner");
  assert.equal(unsaved.opens, null);
  assert.equal(unsaved.firstIn, 16 * 60);
});

test("services: database update 078 saves the setting for schedulers only, in the right shape", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',is_anonymous boolean not null default false,created_at timestamptz not null default now());
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema public,auth,storage to authenticated,anon;
      grant select,insert,delete on storage.objects to authenticated;
    `);
    const uid = (id: number) => `00000000-0000-0000-0000-${String(id).padStart(12, "0")}`;
    for (let id = 1; id <= 3; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@osaka.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
    await db.exec("reset role");
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)])).rows[0].id;
    // 2: GM with Team access; 3: a server.
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}'),($1,$3,'{}')", [rid, uid(2), uid(3)]);

    await asUser(2);
    await db.query("insert into public.schedule_settings(restaurant_id,services) values($1,$2)", [rid, JSON.stringify(STARTING_SERVICES)]);
    const saved = (await db.query<{services: unknown}>("select services from public.schedule_settings where restaurant_id=$1", [rid])).rows[0].services;
    assert.deepEqual(readServices(saved), STARTING_SERVICES);
    await assert.rejects(db.query("update public.schedule_settings set services=$2 where restaurant_id=$1", [rid, JSON.stringify({Breakfast: {on: true}})]), /check/i, "only Lunch, Brunch and Dinner");
    await assert.rejects(db.query("update public.schedule_settings set services='[1]' where restaurant_id=$1", [rid]), /check/i);

    // The server reads it (their screens follow it) but can't change it.
    await asUser(3);
    assert.equal((await db.query("select services from public.schedule_settings where restaurant_id=$1", [rid])).rows.length, 1);
    const changed = await db.query("update public.schedule_settings set services=null where restaurant_id=$1 returning restaurant_id", [rid]);
    assert.equal(changed.rows.length, 0);
  } finally {
    await db.close();
  }
});

test("services: a shift report starts on the service it is about", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0);
  const saved = {services: STARTING_SERVICES};
  assert.equal(serviceToReport(at(27, 0), at(27, 12), saved), "Brunch", "Sunday at noon");
  assert.equal(serviceToReport(at(27, 0), at(27, 16), saved), "Brunch", "still Brunch until Dinner opens at 5");
  assert.equal(serviceToReport(at(27, 0), at(27, 22), saved), "Dinner");
  assert.equal(serviceToReport(at(27, 0), at(28, 1), saved), "Dinner", "after midnight it is still last night");
  assert.equal(serviceToReport(at(28, 0), at(28, 12), saved), "Lunch");
  assert.equal(serviceToReport(at(27, 0), at(27, 12), {}), "Brunch", "not saved: weekends are Brunch");
  assert.equal(serviceToReport(at(28, 0), at(28, 17), {}), "Dinner");
  const closedMonday = {services: {...STARTING_SERVICES, Lunch: {...STARTING_SERVICES.Lunch, days: [2, 3, 4, 5]}, Dinner: {...STARTING_SERVICES.Dinner, days: [0, 2, 3, 4, 5, 6]}}};
  assert.equal(serviceToReport(at(28, 0), at(28, 12), closedMonday), "All day", "no service that day");
});
