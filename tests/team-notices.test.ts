import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Important notices (092): any manager posts one; the whole team reads it and marks it seen;
// only managers see who saw it; up to 3 showing at a time; push_audience reaches everyone.
test("team notices: who posts, who reads, seen, the limit and the phone audience", async () => {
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
    // 1 owner · 2 manager (Pre-shift only) · 3 server · 4 cook · 5 stranger
    for (let id = 1; id <= 5; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{preshift}'),($1,$3,'{}'),($1,$4,'{}')", [rid, uid(2), uid(3), uid(4)]);
    await db.query("insert into public.schedule_settings(restaurant_id,team_sees_all,time_zone) values($1,false,'America/New_York')", [rid]);
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);

    const post = (title: string, expires = "now() + interval '2 days'") => db.query<{id: string}>(`insert into public.team_notices(restaurant_id,title,body,event_at,expires_at) values($1,$2,'All invited',now() + interval '1 day',${expires}) returning id`, [rid, title]);

    // The server can't post; a manager with any access can.
    await asUser(3);
    await assert.rejects(post("Nope"));
    await asUser(2);
    const id = (await post("Christmas party")).rows[0].id;

    // Everyone on the team reads it; a stranger doesn't.
    for (const who of [1, 3, 4]) { await asUser(who); assert.equal((await db.query("select * from public.team_notices")).rows.length, 1); }
    await asUser(5);
    assert.equal((await db.query("select * from public.team_notices")).rows.length, 0);
    await assert.rejects(db.query("insert into public.team_notice_seen(notice_id) values($1)", [id]));

    // Seen: the server marks it; the cook sees only their own marks; the manager sees who saw it.
    await asUser(3);
    await db.query("insert into public.team_notice_seen(notice_id) values($1)", [id]);
    await asUser(4);
    assert.equal((await db.query("select * from public.team_notice_seen")).rows.length, 0);
    // The cook's edit changes nothing (RLS hides the row from updates).
    await db.query("update public.team_notices set title = 'X'");
    assert.equal((await db.query<{title: string}>("select title from public.team_notices")).rows[0].title, "Christmas party");
    await asUser(2);
    assert.equal((await db.query("select * from public.team_notice_seen")).rows.length, 1);

    // The phone audience: everyone but the person posting.
    const aud = (await db.query<{user_ids: string[]}>("select user_ids from public.push_audience('team_notice',$1)", [id])).rows[0].user_ids;
    assert.deepEqual([...aud].sort(), [uid(1), uid(3), uid(4)].sort());
    await asUser(3);
    await assert.rejects(db.query("select * from public.push_audience('team_notice',$1)", [id]));

    // Up to 3 showing at a time; an expired one doesn't count.
    await asUser(1);
    await db.exec("reset role");
    await db.query("insert into public.team_notices(restaurant_id,title,expires_at,created_by,created_at) values($1,'Old',now() - interval '1 day',$2,now() - interval '3 days')", [rid, uid(1)]);
    await asUser(1);
    await post("Second"); await post("Third");
    await assert.rejects(post("Fourth"));
    // The manager edits and removes; then there's room again.
    await asUser(2);
    await db.query("update public.team_notices set title = 'Christmas party (moved)' where id = $1", [id]);
    await db.query("delete from public.team_notices where id = $1", [id]);
    await post("Fourth");
  } finally {
    await db.close();
  }
});
