import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { audienceText, invitedPeople, trainingExtraHours, trainingHoursByPerson, type TeamTraining } from "../lib/team-training.ts";
import { DEFAULT_SETTINGS, type Shift } from "../lib/schedule.ts";

// A training for the whole team (090): schedulers add it as a draft; publishing tells everyone invited;
// the team only sees it once published; its hours are paid and count once inside a shift.
test("team trainings: drafts, publishing, who sees them and paid hours", async () => {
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
    `);
    const uid = (id: number) => `00000000-0000-0000-0000-${String(id).padStart(12, "0")}`;
    // 1 owner · 2 manager with Team · 3 server · 4 cook · 5 stranger
    for (let id = 1; id <= 5; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}'),($1,$3,'{}'),($1,$4,'{}')", [rid, uid(2), uid(3), uid(4)]);
    await db.query("insert into public.schedule_settings(restaurant_id,team_sees_all,time_zone) values($1,false,'America/New_York')", [rid]);
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);

    // The manager schedules the server 11–4 on Wednesday and a training 3–5 for the server only.
    await asUser(2);
    await db.query("insert into public.schedule_shifts(restaurant_id,user_id,position,starts_at,ends_at) values($1,$2,'Server','2026-12-16 11:00-05','2026-12-16 16:00-05')", [rid, uid(3)]);
    const tid = (await db.query<{id: string}>("insert into public.schedule_trainings(restaurant_id,title,starts_at,ends_at) values($1,'Allergens','2026-12-16 15:00-05','2026-12-16 17:00-05') returning id", [rid])).rows[0].id;
    await db.query("insert into public.schedule_training_people(training_id,user_id) values($1,$2)", [tid, uid(3)]);
    await assert.rejects(db.query("insert into public.schedule_training_people(training_id,user_id) values($1,$2)", [tid, uid(5)]));

    // Paid: 5h of shift plus the one training hour after it. The overlapping hour counts once.
    await db.exec("reset role");
    assert.equal(Number((await db.query<{h: string}>("select public.scheduled_hours($1,$2,'2026-12-16 12:00-05',null,true) as h", [rid, uid(3)])).rows[0].h), 6);

    // The server doesn't see the draft; the cook can't add one.
    await asUser(3);
    assert.equal((await db.query("select * from public.schedule_trainings")).rows.length, 0);
    await asUser(4);
    await assert.rejects(db.query("insert into public.schedule_trainings(restaurant_id,title,starts_at,ends_at) values($1,'X',now(),now()+interval '1 hour')", [rid]));

    // Publishing tells the server.
    await asUser(2);
    const done = (await db.query<{r: {trainings: number; people: number}}>("select public.publish_schedule($1,'2026-12-14 00:00-05','2026-12-21 00:00-05') as r", [rid])).rows[0].r;
    assert.equal(done.trainings, 1);
    assert.equal(done.people, 1);

    // Now the server sees it and who goes; the cook (not invited, team sees only their own) doesn't.
    await asUser(3);
    assert.equal((await db.query("select * from public.schedule_trainings")).rows.length, 1);
    assert.equal((await db.query("select * from public.schedule_training_people")).rows.length, 1);
    await asUser(4);
    assert.equal((await db.query("select * from public.schedule_trainings")).rows.length, 0);

    // Inviting the cook makes it a draft again until the next publish.
    await asUser(2);
    await db.query("insert into public.schedule_training_people(training_id,user_id) values($1,$2)", [tid, uid(4)]);
    assert.equal((await db.query<{published: boolean}>("select published from public.schedule_trainings")).rows[0].published, false);
  } finally {
    await db.close();
  }
});

const shift = (user_id: string, starts_at: string, ends_at: string): Shift => ({id: starts_at, restaurant_id: "r", user_id, position: "Server", starts_at, ends_at, note: "", published: true});
const training = (people: string[]): TeamTraining => ({id: "t", restaurant_id: "r", title: "Allergens", place: "", note: "", audience: "people", positions: [], starts_at: "2026-12-16T20:00:00Z", ends_at: "2026-12-16T21:00:00Z", published: true, people});

test("training hours are paid, and count once inside a shift", () => {
  assert.equal(trainingExtraHours(training([]), []), 1);
  assert.equal(trainingExtraHours(training([]), [shift("a", "2026-12-16T16:00:00Z", "2026-12-16T21:00:00Z")]), 0);
  assert.equal(trainingExtraHours(training([]), [shift("a", "2026-12-16T20:30:00Z", "2026-12-17T04:00:00Z")]), 0.5);
  const hours = trainingHoursByPerson([training(["a", "b"])], [shift("a", "2026-12-16T16:00:00Z", "2026-12-16T21:00:00Z")]);
  assert.equal(hours.get("a"), undefined);
  assert.equal(hours.get("b"), 1);
});

test("who a training is for", () => {
  const team = [{user_id: "s", role: "Server"}, {user_id: "b", role: "Bartender"}, {user_id: "c", role: "Line Cook"}];
  assert.deepEqual(invitedPeople("everyone", team, DEFAULT_SETTINGS, [], []), ["s", "b", "c"]);
  assert.deepEqual(invitedPeople("foh", team, DEFAULT_SETTINGS, [], []), ["s", "b"]);
  assert.deepEqual(invitedPeople("boh", team, DEFAULT_SETTINGS, [], []), ["c"]);
  assert.deepEqual(invitedPeople("positions", team, DEFAULT_SETTINGS, ["bartender"], []), ["b"]);
  assert.deepEqual(invitedPeople("people", team, DEFAULT_SETTINGS, [], ["c"]), ["c"]);
  assert.equal(audienceText({audience: "positions", positions: ["Server", "Bartender"], people: []}), "Server, Bartender");
  assert.equal(audienceText({audience: "people", positions: [], people: ["a", "b"]}), "2 people");
  assert.equal(audienceText({audience: "boh", positions: [], people: []}), "Kitchen");
});
