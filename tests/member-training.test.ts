import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { trainingDay, inTraining } from "../lib/training.ts";

// New hires in training (089): someone who joins starts two weeks of training; the team reads it; only managers
// with Team access change or end it; people already on the team are not touched.
test("new hires start two weeks of training; the team reads it, managers change it", async () => {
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
    // 1 owner · 2 manager with Team · 3 server (new) · 4 cook (new) · 5 owner of another restaurant
    for (let id = 1; id <= 5; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurants(owner_id,name) values($1,'Other')", [uid(5)]);
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}'),($1,$3,'{}'),($1,$4,'{}')", [rid, uid(2), uid(3), uid(4)]);
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);

    // Everyone who joined has two weeks from today.
    const rows = (await db.query<{user_id: string; days: number}>("select user_id, live_on - starts_on as days from public.member_training order by user_id")).rows;
    assert.deepEqual(rows.map(r => [r.user_id, r.days]), [[uid(2), 14], [uid(3), 14], [uid(4), 14]]);

    // The team reads it; another restaurant doesn't.
    await asUser(3);
    assert.equal((await db.query("select * from public.member_training")).rows.length, 3);
    assert.equal((await db.query("update public.member_training set live_on = live_on + 1")).affectedRows, 0);
    assert.equal((await db.query("delete from public.member_training")).affectedRows, 0);
    await asUser(5);
    assert.equal((await db.query("select * from public.member_training")).rows.length, 0);

    // A manager with Team access ends it for the manager ("Live now") and moves the cook's day.
    await asUser(2);
    assert.equal((await db.query("delete from public.member_training where user_id = $1", [uid(2)])).affectedRows, 1);
    assert.equal((await db.query("update public.member_training set live_on = starts_on + 21 where user_id = $1", [uid(4)])).affectedRows, 1);
    await assert.rejects(db.query("update public.member_training set live_on = starts_on where user_id = $1", [uid(4)]), /check/);
    // And starts it again for someone on the team, but not for a stranger.
    await db.query("insert into public.member_training(restaurant_id,user_id,starts_on,live_on) values($1,$2,current_date,current_date+14)", [rid, uid(2)]);
    await assert.rejects(db.query("insert into public.member_training(restaurant_id,user_id,starts_on,live_on) values($1,$2,current_date,current_date+14)", [rid, uid(5)]));
  } finally {
    await db.close();
  }
});

test("training days: day 1 is the first day, the live day is not training", () => {
  const t = {starts_on: "2026-12-14", live_on: "2026-12-28"};
  assert.equal(inTraining(t, "2026-12-13"), false);
  assert.equal(inTraining(t, "2026-12-14"), true);
  assert.equal(inTraining(t, "2026-12-27"), true);
  assert.equal(inTraining(t, "2026-12-28"), false);
  assert.deepEqual(trainingDay(t, "2026-12-18"), {day: 5, of: 14});
});

test("two weeks from a day lands on the same weekday two weeks later", async () => {
  const { plusDays } = await import("../lib/training.ts");
  assert.equal(plusDays("2026-12-14", 14), "2026-12-28");
  assert.equal(plusDays("2026-12-31", 1), "2027-01-01");
});
