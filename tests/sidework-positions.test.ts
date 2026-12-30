// Database update 106: a job for any position, and the running list's reminders as jobs like the rest.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("the running list becomes During jobs, once each, and nothing else changes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',is_anonymous boolean not null default false,created_at timestamptz not null default now());
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema public,auth,storage to authenticated,anon;
      grant select,insert,delete on storage.objects to authenticated;
    `);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    const files = (await readdir(dir)).filter(name => name.endsWith(".sql")).sort();
    for (const file of files.filter(f => f < "106")) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const owner = "00000000-0000-0000-0000-000000000001";
    await db.query("insert into auth.users(id,email) values($1,'a@osaka.test')", [owner]);
    const place = async (name: string) => (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,$2) returning id", [owner, name])).rows[0].id;
    const rid = await place("Osaka"), other = await place("Without a list");
    const list = (name: string, tasks: string[]) => db.query("insert into public.running_sidework_lists(restaurant_id,name,tasks,created_by) values($1,$2,$3,$4)", [rid, name, tasks, owner]);
    await list("Main", ["Coffee station", " Trays ", "coffee STATION", "", "Napkins"]);
    await list("Short", ["Not used"]);
    const job = (r: string, name: string, phase: string, role: string) => db.query("insert into public.checklist_jobs(restaurant_id,name,steps,phase,role,created_by,sort_order) values($1,$2,array[$2],$3,$4,$5,7)", [r, name, phase, role, owner]);
    await job(rid, "Napkins", "closing", "sa"); await job(rid, "Trays", "during", "server"); await job(other, "Menus", "opening", "server");
    await db.exec(await readFile(new URL("106_sidework_positions.sql", dir), "utf8"));

    const jobs = (await db.query<{name: string; phase: string; role: string; positions: string[]}>("select name, phase, role, positions from public.checklist_jobs where restaurant_id = $1 order by sort_order, name", [rid])).rows;
    assert.deepEqual(jobs, [
      {name: "Napkins", phase: "closing", role: "sa", positions: []},
      {name: "Trays", phase: "during", role: "server", positions: []},
      {name: "Coffee station", phase: "during", role: "server", positions: ["server", "sa"]},
      {name: "Napkins (during)", phase: "during", role: "server", positions: ["server", "sa"]},
    ]);
    assert.equal((await db.query("select 1 from public.checklist_jobs where restaurant_id = $1", [other])).rows.length, 1);
    assert.equal((await db.query("select 1 from public.running_sidework_lists")).rows.length, 2, "the lists are kept");
  } finally { await db.close(); }
});
