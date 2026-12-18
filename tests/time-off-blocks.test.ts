import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Blocked days (091): schedulers block a range; the team sees it and can't ask off on it; requests
// sent before the block stay, and a request that misses the block still goes in.
test("time off blocks: who blocks, who sees, and requests on blocked days are refused", async () => {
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

    const ask = (from: string, to: string) => db.query("insert into public.time_off_requests(restaurant_id,starts_on,ends_on) values($1,$2,$3)", [rid, from, to]);

    // The server asks for Dec 28 before anything is blocked.
    await asUser(3);
    await ask("2027-12-28", "2027-12-28");
    // The server can't block days; the manager can.
    await assert.rejects(db.query("insert into public.time_off_blocks(restaurant_id,name,starts_on,ends_on) values($1,'Mine','2027-12-01','2027-12-02')", [rid]));
    await asUser(2);
    await db.query("insert into public.time_off_blocks(restaurant_id,name,starts_on,ends_on) values($1,'Christmas','2027-12-24','2027-12-31')", [rid]);
    await assert.rejects(db.query("insert into public.time_off_blocks(restaurant_id,name,starts_on,ends_on) values($1,'  ','2027-12-01','2027-12-02')", [rid]));

    // The team sees it; a stranger doesn't.
    await asUser(4);
    assert.equal((await db.query("select * from public.time_off_blocks")).rows.length, 1);
    await asUser(5);
    assert.equal((await db.query("select * from public.time_off_blocks")).rows.length, 0);

    // Touching a blocked day is refused (inside, overlapping either end); around it is fine.
    await asUser(3);
    await assert.rejects(ask("2027-12-26", "2027-12-27"));
    await assert.rejects(ask("2027-12-22", "2027-12-24"));
    await assert.rejects(ask("2027-12-31", "2028-01-02"));
    await ask("2027-12-20", "2027-12-23");
    await ask("2028-01-01", "2028-01-01");
    // The managers are held to it too.
    await asUser(2);
    await assert.rejects(ask("2027-12-25", "2027-12-25"));
    // The request sent before the block is still there.
    await asUser(3);
    assert.equal((await db.query("select * from public.time_off_requests where starts_on = '2027-12-28'")).rows.length, 1);

    // Unblocking: the cook can't, the manager can, and then the days can be asked.
    await asUser(4);
    await db.query("delete from public.time_off_blocks");
    await asUser(3);
    assert.equal((await db.query("select * from public.time_off_blocks")).rows.length, 1);
    await asUser(2);
    await db.query("delete from public.time_off_blocks");
    await asUser(3);
    await ask("2027-12-26", "2027-12-27");
  } finally {
    await db.close();
  }
});
