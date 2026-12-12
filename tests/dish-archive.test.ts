import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Archive a dish (080): the team stops seeing it, library managers still do, its quiz results are kept
// but leave the training numbers, and bringing it back brings them back.
test("an archived dish leaves the menu and the training numbers, and comes back whole", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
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
    for (let id = 1; id <= 5; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `person${id}@example.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, dir), "utf8"));
    }
    // Production has menu_items.details (wine region, producer, custom card fields), added by hand
    // before migrations were kept here; the quiz builder reads it.
    await db.exec("alter table public.menu_items add column if not exists details jsonb");
    const asUser = (id: number) => db.exec(`reset role; set role authenticated;
      select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
    const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

    const rid = (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Miami') returning id", [uid(1)]))[0].id;
    const item = async (name: string) => (await rows<{id: string}>(
      "insert into public.menu_items(restaurant_id,name,description,ingredients,content_type) values($1,$2,'Description',array['Lime'],'food') returning id", [rid, name]))[0].id;
    const tiradito = await item("Tiradito"), gyoza = await item("Pumpkin gyoza");
    await db.query("insert into public.restaurant_members(restaurant_id,user_id) values($1,$2)", [rid, uid(2)]);
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}')", [rid, uid(3)]);
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{library}')", [rid, uid(4)]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid(1)]);
    for (const mid of [tiradito, gyoza]) await db.query(
      `insert into public.quiz_attempts(user_id,menu_item_id,menu_updated_at,answers,correct,total,questions)
       select $1,id,updated_at,array_fill(0,array[6]),6,6,public.build_menu_quiz(id)->'questions' from public.menu_items where id=$2`, [uid(2), mid]);
    const seen = async (who: number) => { await asUser(who); const r = (await rows<{name: string}>("select name from public.menu_items order by name")).map(x => x.name); await db.exec("reset role"); return r; };
    const food = async () => { await asUser(3); const r = (await rows<{items: number; taken: number}>("select items,taken from public.training_by_library($1) where content_type='food'", [rid]))[0]; await db.exec("reset role"); return [r.items, r.taken]; };
    const mine = async () => { await asUser(2); const r = (await rows<{menu_item_id: string}>("select menu_item_id from public.get_quiz_progress($1)", [rid])).length; await db.exec("reset role"); return r; };

    assert.deepEqual(await seen(2), ["Pumpkin gyoza", "Tiradito"]);
    assert.deepEqual(await food(), [2, 2]);

    // A library manager archives the gyoza (an ordinary update, under the existing edit rule).
    await asUser(4);
    assert.equal((await rows("update public.menu_items set archived_at=now() where id=$1 returning id", [gyoza])).length, 1);
    await db.exec("reset role");
    assert.equal((await rows("select 1 from public.menu_items m join public.quiz_attempts a on a.menu_item_id=m.id where m.id=$1 and a.menu_updated_at=m.updated_at", [gyoza])).length, 1, "archiving is not an edit: the result still matches the dish");
    assert.deepEqual(await seen(2), ["Tiradito"], "the team no longer sees it");
    assert.deepEqual(await seen(4), ["Pumpkin gyoza", "Tiradito"], "a library manager still does");
    assert.deepEqual(await seen(1), ["Pumpkin gyoza", "Tiradito"], "so does the owner");
    assert.deepEqual(await food(), [1, 1], "it leaves the training numbers");
    assert.equal(await mine(), 1, "and the person's own progress");
    assert.equal((await rows("select 1 from public.quiz_attempts where menu_item_id=$1", [gyoza])).length, 1, "the result itself is kept");

    // Staff can't archive.
    await asUser(2);
    assert.equal((await rows("update public.menu_items set archived_at=null where id=$1 returning id", [gyoza])).length, 0);
    await db.exec("reset role");

    // Bring it back: everything returns.
    await asUser(4); await rows("update public.menu_items set archived_at=null where id=$1", [gyoza]); await db.exec("reset role");
    assert.deepEqual(await seen(2), ["Pumpkin gyoza", "Tiradito"]);
    assert.deepEqual(await food(), [2, 2]);
    assert.equal(await mine(), 2);
  } finally {
    await db.close();
  }
});
