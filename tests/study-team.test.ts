import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Assigned study for the team (087): many people at once, Standards and Our story, and the overview.
test("assign study to many people, readings, and the team overview", async () => {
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
    for (let id = 1; id <= 5; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@osaka.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    await db.exec("alter table public.menu_items add column if not exists details jsonb");
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
    const one = async <T,>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows;

    await db.exec("reset role");
    const rid = (await one<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)]))[0].id;
    for (const user of [2, 3, 4]) await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{}')", [rid, uid(user)]);
    const dish = async (name: string) => (await one<{id: string}>("insert into public.menu_items(restaurant_id,name,description,ingredients) values($1,$2,'D',array['Lime']) returning id", [rid, name]))[0].id;
    const ceviche = await dish("Ceviche"), brasa = await dish("Brasa");
    const sop = (await one<{id: string}>("insert into public.sops(restaurant_id,name,steps,created_by) values($1,'Greeting',array['Smile'],$2) returning id", [rid, uid(1)]))[0].id;
    const story = (await one<{id: string}>("insert into public.story_topics(restaurant_id,title,created_by) values($1,'Our chef',$2) returning id", [rid, uid(1)]))[0].id;
    // Person 3 already passed the Ceviche on its current quiz.
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid(1)]);
    await db.query(`insert into public.quiz_attempts(user_id,menu_item_id,menu_updated_at,answers,correct,total,questions,created_at)
      select $1,id,updated_at,array_fill(0,array[6]),6,6,public.build_menu_quiz(id)->'questions',now()-interval '3 days' from public.menu_items where id=$2`, [uid(3), ceviche]);

    // Only someone who runs the team can assign.
    await asUser(2);
    await assert.rejects(db.query("select * from public.assign_study_many($1,$2,$3)", [rid, [uid(3)], [ceviche]]), /access to the team/);
    await asUser(1);
    await assert.rejects(db.query("select * from public.assign_study_many($1,$2,$3)", [rid, [uid(5)], [ceviche]]), /Team member unavailable/);
    const got = await one<{user_id: string; added: number}>("select * from public.assign_study_many($1,$2,$3,$4,$5,'Before Friday',current_date - 1) order by user_id",
      [rid, [uid(2), uid(3)], [ceviche, brasa], [sop], [story]]);
    assert.deepEqual(got.map(r => r.added), [4, 3], "person 3 already passed the Ceviche, so it is skipped for them");

    // The employee sees their readings; opening one marks it read.
    await asUser(3);
    assert.deepEqual((await one<{title: string; read_at: string | null}>("select title, read_at from public.my_readings($1) order by title", [rid])).map(r => [r.title, r.read_at]), [["Greeting", null], ["Our chef", null]]);
    await db.query("select public.mark_reading_read($1,'standard',$2)", [rid, sop]);
    assert.equal((await one<{n: number}>("select count(*)::int as n from public.my_readings($1) where read_at is not null", [rid]))[0].n, 1);
    await asUser(4);
    assert.equal((await one("select * from public.my_readings($1)", [rid])).length, 0, "nobody sees another person's readings");

    // Asking again skips a page read since it last changed.
    await asUser(1);
    const again = await one<{added: number}>("select * from public.assign_study_many($1,$2,'{}',$3,'{}')", [rid, [uid(3)], [sop]]);
    assert.equal(again[0].added, 0);

    // The overview: person 3 has Brasa + the story open (both overdue) and the standard done; person 2 has 4 open.
    const view = await one<{name: string; total: number; done: number; overdue: number}>("select name,total,done,overdue from public.team_study_overview($1)", [rid]);
    assert.deepEqual(view.map(r => [r.name, r.total, r.done, r.overdue]), [["p2@osaka.test", 4, 0, 4], ["p3@osaka.test", 3, 1, 2]]);
    await asUser(3);
    await assert.rejects(db.query("select * from public.team_study_overview($1)", [rid]), /access to the team/);

    // The manager's list for one person, and removing a reading.
    await asUser(1);
    const list = await one<{id: string; kind: string}>("select id, kind from public.team_member_readings($1,$2)", [rid, uid(3)]);
    assert.equal(list.length, 2);
    await db.query("select public.remove_reading($1)", [list[0].id]);
    assert.equal((await one("select * from public.team_member_readings($1,$2)", [rid, uid(3)])).length, 1);
  } finally { await db.close(); }
});
