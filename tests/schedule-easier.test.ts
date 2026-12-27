import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Database update 100: a shift being changed stays visible, removed shifts are told and can be undone,
// saved weeks, how many you need, and open shifts.
const uid = (id: number) => `00000000-0000-0000-0000-${String(id).padStart(12, "0")}`;
async function setup() {
  const db = new PGlite();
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
  // 1 owner · 2 manager with Team · 3, 4 servers · 5 host · 6 kitchen scheduler (chef) · 7 stranger
  for (let id = 1; id <= 7; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
  const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Sample') returning id", [uid(1)])).rows[0].id;
  await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}'),($1,$3,'{}'),($1,$4,'{}'),($1,$5,'{}'),($1,$6,'{schedule_boh}')", [rid, uid(2), uid(3), uid(4), uid(5), uid(6)]);
  await db.query("insert into public.member_profiles(restaurant_id,user_id,role) values($1,$2,'Server'),($1,$3,'Server'),($1,$4,'Host'),($1,$5,'Head Chef') on conflict (restaurant_id,user_id) do update set role = excluded.role", [rid, uid(3), uid(4), uid(5), uid(6)]);
  const as = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
  const rows = async <T = Record<string, unknown>>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;
  const from = "2031-03-03T00:00:00Z", to = "2031-03-10T00:00:00Z";
  const add = async (who: number, day: string, position = "Server") => (await rows<{id: string}>(
    "insert into public.schedule_shifts(restaurant_id,user_id,position,starts_at,ends_at) values($1,$2,$3,$4,$5) returning id",
    [rid, uid(who), position, `2031-03-${day}T22:00:00Z`, `2031-03-${day}T23:30:00Z`]))[0].id;
  const publish = async () => (await rows<{r: {people: number; shifts: number; id: string}}>("select public.publish_schedule($1,$2,$3) as r", [rid, from, to]))[0].r;
  const changing = () => rows<{id: string; starts_at: Date; user_id: string}>("select * from public.changing_shifts($1,$2,$3)", [rid, from, to]);
  return {db, rid, as, rows, add, publish, changing};
}

test("a published shift being changed stays visible as it was, and publishing tells both people", async () => {
  const {db, rid, as, rows, add, publish, changing} = await setup();
  try {
    await as(2);
    const id = await add(3, "04"), fresh = await add(4, "05");
    // A draft nobody has seen isn't "being changed".
    await as(3); assert.equal((await changing()).length, 0);
    await as(2); assert.equal((await publish()).shifts, 2);
    // The manager moves it an hour: the server still sees the old hour, never the new one.
    await db.query("update public.schedule_shifts set starts_at = starts_at - interval '1 hour' where id = $1", [id]);
    await as(3);
    assert.equal((await rows("select id from public.schedule_shifts where id = $1", [id])).length, 0);
    let seen = await changing();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].starts_at.toISOString(), "2031-03-04T22:00:00.000Z");
    // A second edit, and an attempt to write "was" by hand, still remember what was published.
    await as(2);
    await db.query("update public.schedule_shifts set starts_at = starts_at - interval '1 hour', was = '{\"user_id\":\"x\"}' where id = $1", [id]);
    await as(3); seen = await changing();
    assert.equal(seen[0].starts_at.toISOString(), "2031-03-04T22:00:00.000Z");
    // Given to someone else: the first person still sees it; publishing tells them both.
    await as(2); await db.query("update public.schedule_shifts set user_id = $2 where id = $1", [id, uid(4)]);
    await as(3); assert.equal((await changing())[0].user_id, uid(3));
    await as(2); assert.equal((await publish()).people, 2);
    await as(3); assert.equal((await changing()).length, 0);
    // Only your own when the team doesn't see everyone's, and nothing for a stranger.
    await as(2);
    await db.query("insert into public.schedule_settings(restaurant_id,team_sees_all) values($1,false)", [rid]);
    await db.query("update public.schedule_shifts set starts_at = starts_at - interval '1 hour' where id = $1", [fresh]);
    await as(4); assert.equal((await changing()).length, 1);
    await as(3); assert.equal((await changing()).length, 0);
    await as(7); assert.equal((await changing()).length, 0);
  } finally { await db.close(); }
});

test("removing a shift the team saw is recorded, told and undone; a draft isn't", async () => {
  const {db, rid, as, rows, add, publish, changing} = await setup();
  try {
    await as(2);
    const id = await add(3, "04"), draft = await add(3, "05");
    await db.query("delete from public.schedule_shifts where id = $1", [draft]);
    assert.equal((await rows("select id from public.schedule_removals")).length, 0);
    await publish();
    await db.query("delete from public.schedule_shifts where id = $1", [id]);
    const removal = (await rows<{id: string}>("select id from public.schedule_removals where shift_id = $1", [id]))[0].id;
    assert.deepEqual((await rows<{user_ids: string[]}>("select user_ids from public.schedule_audience('shift_removed',$1)", [removal]))[0].user_ids, [uid(3)]);
    // The person sees it; a coworker doesn't, can't announce it, can't undo it, and nobody reads the whole row.
    await as(3); assert.equal((await rows("select id from public.schedule_removals")).length, 1);
    await assert.rejects(db.query("select shift from public.schedule_removals"));
    await assert.rejects(db.query("select public.restore_shift($1)", [removal]));
    await as(4); assert.equal((await rows("select id from public.schedule_removals")).length, 0);
    await assert.rejects(db.query("select * from public.schedule_audience('shift_removed',$1)", [removal]));
    // Undo: published again, same id, and a second undo says so.
    await as(2); await db.query("select public.restore_shift($1)", [removal]);
    await assert.rejects(db.query("select public.restore_shift($1)", [removal]), /already back/);
    await as(3); assert.equal((await rows("select id from public.schedule_shifts where id = $1", [id])).length, 1);
    // Removed in the middle of a change: the person hears about what they saw, and undo keeps the change a draft.
    await as(2);
    await db.query("update public.schedule_shifts set starts_at = starts_at - interval '1 hour' where id = $1", [id]);
    await db.query("delete from public.schedule_shifts where id = $1", [id]);
    const again = (await rows<{id: string; starts_at: Date}>("select id, starts_at from public.schedule_removals"))[0];
    assert.equal(again.starts_at.toISOString(), "2031-03-04T22:00:00.000Z");
    await db.query("select public.restore_shift($1)", [again.id]);
    const back = (await rows<{published: boolean; starts_at: Date}>("select published, starts_at from public.schedule_shifts where id = $1", [id]))[0];
    assert.equal(back.published, false); assert.equal(back.starts_at.toISOString(), "2031-03-04T21:00:00.000Z");
    await as(3); assert.equal((await changing())[0].starts_at.toISOString(), "2031-03-04T22:00:00.000Z");
    // The kitchen can change a floor shift, but not delete one the team has seen, not even mid-change.
    await as(6); await db.query("delete from public.schedule_shifts where id = $1", [id]);
    assert.equal((await rows("select id from public.schedule_shifts where id = $1", [id])).length, 1);
    // Deleting a restaurant with published shifts still works.
    await as(2); await publish();
    await db.exec("reset role"); await db.query("delete from public.restaurants where id = $1", [rid]);
  } finally { await db.close(); }
});

test("saved weeks and how many you need are for schedulers", async () => {
  const {db, rid, as, rows} = await setup();
  try {
    const save = (by: number, name: string) => db.query("insert into public.schedule_saved_weeks(restaurant_id,name,shifts,created_by) values($1,$2,$3,$4)", [rid, name, JSON.stringify([{user_id: uid(3), position: "Server", weekday: 5, start: "17:00", minutes: 360}]), uid(by)]);
    await as(2); await save(2, "A normal week");
    await assert.rejects(save(2, "a normal WEEK "));
    await as(6); assert.equal((await rows("select id from public.schedule_saved_weeks")).length, 1);
    await as(3); assert.equal((await rows("select id from public.schedule_saved_weeks")).length, 0);
    await assert.rejects(save(3, "Mine"));
    await as(2);
    await db.query("insert into public.schedule_settings(restaurant_id,staff_needs) values($1,$2)", [rid, JSON.stringify({"5": {Server: [2, 4]}})]);
    await assert.rejects(db.query("update public.schedule_settings set staff_needs = '[]' where restaurant_id = $1", [rid]));
  } finally { await db.close(); }
});

test("open shifts: posted to the position, asked for, and decided by a manager", async () => {
  const {db, rid, as, rows, add, publish} = await setup();
  try {
    const list = () => rows<{id: string; mine: string | null; asks: {user_id: string; hours: number}[]}>("select * from public.open_shift_list($1)", [rid]);
    const post = async (position: string, by: number) => (await rows<{id: string}>("insert into public.open_shifts(restaurant_id,position,starts_at,ends_at) values($1,$2,'2031-03-04T22:00:00Z','2031-03-05T02:00:00Z') returning id", [rid, position, uid(by)].slice(0, 2)))[0].id;
    await as(3); await assert.rejects(post("Server", 3));
    // The kitchen's scheduler can't post floor shifts.
    await as(6); await assert.rejects(post("Server", 6));
    await as(2); const id = await post("Server", 2);
    assert.deepEqual(new Set((await rows<{user_ids: string[]}>("select user_ids from public.schedule_audience('open_shift_posted',$1)", [id]))[0].user_ids), new Set([uid(3), uid(4)]));
    // Servers see it; the host and a stranger don't, and can't ask.
    await as(5); assert.equal((await list()).length, 0);
    await assert.rejects(db.query("select public.ask_open_shift($1,true)", [id]));
    await as(7); assert.equal((await list()).length, 0);
    await assert.rejects(db.query("select public.ask_open_shift($1,true)", [id]));
    for (const who of [3, 4]) { await as(who); await db.query("select public.ask_open_shift($1,true)", [id]); }
    // Each sees their own answer, never who else asked; asking twice changes nothing.
    await db.query("select public.ask_open_shift($1,true)", [id]);
    const forServer = await list(); assert.equal(forServer[0].mine, "asked"); assert.deepEqual(forServer[0].asks, []);
    assert.deepEqual((await rows<{user_ids: string[]}>("select user_ids from public.schedule_audience('open_shift_wanted',$1)", [id]))[0].user_ids.sort(), [uid(1), uid(2)]);
    await assert.rejects(db.query("select public.decide_open_shift($1,$2,true)", [id, uid(4)]));
    await as(2); assert.equal((await list())[0].asks.length, 2);
    await db.query("select public.decide_open_shift($1,$2,false)", [id, uid(3)]);
    await assert.rejects(db.query("select public.decide_open_shift($1,$2,true)", [id, uid(3)]), /asking/);
    await db.query("select public.decide_open_shift($1,$2,true)", [id, uid(4)]);
    await assert.rejects(db.query("select public.decide_open_shift($1,$2,true)", [id, uid(4)]), /already taken/);
    assert.deepEqual((await rows<{user_ids: string[]}>("select user_ids from public.schedule_audience('open_shift_decided',$1)", [id]))[0].user_ids, [uid(4)]);
    // It's on their schedule, published.
    await as(4); assert.equal((await rows("select id from public.schedule_shifts where user_id = $1 and published", [uid(4)])).length, 1);
    assert.equal((await list()).length, 0);
    // Already working then, or off that day: refused.
    await as(2); const other = await post("Server", 2); await add(3, "04"); await publish();
    await as(3); await assert.rejects(db.query("select public.ask_open_shift($1,true)", [other]), /already work/);
    await db.exec("reset role"); await db.query("delete from public.schedule_shifts");
    await db.query("insert into public.time_off_requests(restaurant_id,user_id,starts_on,ends_on,status) values($1,$2,'2031-03-04','2031-03-04','approved')", [rid, uid(3)]);
    await as(3); await assert.rejects(db.query("select public.ask_open_shift($1,true)", [other]), /time off/);
    // Taking it back.
    await as(2); await db.query("delete from public.open_shifts where id = $1", [other]); assert.equal((await list()).length, 0);
  } finally { await db.close(); }
});

test("the undo script puts the database back", {skip: !existsSync(new URL("../../undo/100-undo.sql", import.meta.url))}, async () => {
  const {db, as, rows, add, publish} = await setup();
  try {
    await as(2); const id = await add(3, "04"); await publish();
    await db.exec("reset role"); await db.exec(await readFile(new URL("../../undo/100-undo.sql", import.meta.url), "utf8"));
    await as(2); await db.query("update public.schedule_shifts set starts_at = starts_at - interval '1 hour' where id = $1", [id]);
    assert.equal((await publish()).people, 1);
    await db.query("delete from public.schedule_shifts where id = $1", [id]);
    assert.equal((await rows("select id from public.schedule_shifts")).length, 0);
    await db.exec("reset role"); await db.exec(await readFile(new URL("../supabase/migrations/100_schedule_easier.sql", import.meta.url), "utf8"));
  } finally { await db.close(); }
});
