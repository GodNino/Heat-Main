import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Editing a dish (101): a small fix keeps everyone's results; asking for a review flags them, gives a try back to
// whoever ran out, and says who to notify.
test("a dish edit is a small fix or a review", async () => {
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
    // 1 owner · 2 manager who edits the library · 3 server · 4 server who never took it
    for (let id = 1; id <= 4; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{library}'),($1,$3,'{}'),($1,$4,'{}')", [rid, uid(2), uid(3), uid(4)]);
    const add = async (name: string, about: string) => (await db.query<{id: string}>(
      "insert into public.menu_items(restaurant_id,name,description,ingredients,allergens,category) values($1,$2,$3,$4,'{Fish}','Raw') returning id", [rid, name, about, [`${name} fish`, "lime"]])).rows[0].id;
    const mid = await add("Tiradito", "Thin slices of fish in a bright yuzu sauce."), other = await add("Ceviche", "Fish cured in lime with sweet potato.");
    for (const name of ["Causa", "Nigiri", "Temaki"]) await add(name, `${name} the way we make it here.`);
    const asUser = async (id: number) => { await db.exec("reset role"); await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${uid(id)}',false);`); };
    const take = async (dish: string) => {
      const s = (await db.query<{s: {id: string; blocked?: boolean; questions: unknown[]}}>("select public.start_menu_quiz($1) s", [dish])).rows[0].s;
      if (!s.blocked) for (let i = 0; i < s.questions.length; i++) await db.query("select public.answer_menu_quiz($1,$2,0)", [s.id, i]);
      return s;
    };
    const flags = async () => { await asUser(3); return Object.fromEntries((await db.query<{menu_item_id: string; needs_review: boolean}>("select * from public.get_quiz_progress($1)", [rid])).rows.map(r => [r.menu_item_id === mid ? "tiradito" : "ceviche", r.needs_review])); };
    const seen = async () => (await db.query<{updated_at: string}>("select updated_at::text from public.menu_items where id=$1", [mid])).rows[0].updated_at;
    const save = async (changes: object, small: boolean, stamp?: string) => (await db.query<{r: string | null}>("select public.save_dish_edit($1,$2,$3,$4) r", [mid, stamp ?? await seen(), JSON.stringify(changes), small])).rows[0].r;

    await asUser(3);
    await take(mid); await take(other);
    assert.deepEqual(await flags(), {tiradito: false, ceviche: false});

    // Only menu editors; the count leaves out whoever never took it.
    await assert.rejects(db.query("select public.dish_edit_people($1)", [mid]), /Only managers/);
    await assert.rejects(save({name: "Mine"}, true), /Only managers/);
    await asUser(2);
    assert.equal((await db.query<{n: number}>("select public.dish_edit_people($1) n", [mid])).rows[0].n, 1);

    // The old way flags both dishes for one word, which is what this is for.
    await db.exec("reset role; begin");
    await db.query("update public.menu_items set description='Thin slices of fish in a bright yuzu dressing.', ingredients='{Tiradito fish,limes}' where id=$1", [mid]);
    assert.equal((await flags()).tiradito, true);
    await db.exec("rollback");

    // A small fix saves the words and keeps every result, on this dish and the ones that borrow its text.
    await asUser(2);
    assert.equal(await save({description: "Thin slices of fish in a bright yuzu dressing.", ingredients: ["Tiradito fish", "limes"]}, true), mid);
    const row = (await db.query<{description: string; ingredients: string[]; category: string}>("select description,ingredients,category from public.menu_items where id=$1", [mid])).rows[0];
    assert.deepEqual(row, {description: "Thin slices of fish in a bright yuzu dressing.", ingredients: ["Tiradito fish", "limes"], category: "Raw"});
    assert.deepEqual(await flags(), {tiradito: false, ceviche: false});
    // And a second one on top of it.
    await asUser(2);
    await save({ingredients: ["Tiradito fish", "lime juice"]}, true);
    assert.deepEqual(await flags(), {tiradito: false, ceviche: false});

    // Allergens are never a small fix, and somebody else's newer save is not written over.
    await asUser(2);
    await assert.rejects(save({allergens: ["Fish", "Soy"]}, true), /allergens changed/);
    assert.equal(await save({name: "Late"}, true, "2020-01-01T00:00:00Z"), null);

    // Someone in the middle of the quiz keeps going after a small fix.
    await asUser(3);
    const open = (await db.query<{s: {id: string}}>("select public.start_menu_quiz($1) s", [mid])).rows[0].s;
    await asUser(2);
    await save({ingredients: ["Tiradito fish", "lime"]}, true);
    await asUser(3);
    assert.equal((await take(mid)).id, open.id);
    await take(mid);
    assert.equal((await take(mid)).blocked, true, "3 tries used");

    // Asking for a review flags this dish even when no question changed, tells who took it, and gives a try back.
    await asUser(2);
    await assert.rejects(db.query("select * from public.dish_review_audience($1)", [mid]), /Not a dish/);
    await save({price: 30}, false);
    assert.deepEqual((await db.query<{user_ids: string[]}>("select * from public.dish_review_audience($1)", [mid])).rows[0].user_ids, [uid(3)]);
    assert.deepEqual(await flags(), {tiradito: true, ceviche: false});
    await assert.rejects(db.query("select * from public.dish_review_audience($1)", [mid]), /Not a dish/);
    await assert.rejects(db.query("select * from public.dish_reviews"), /permission denied/);
    assert.ok(!(await take(mid)).blocked);
    assert.equal((await flags()).tiradito, false);
  } finally {
    await db.close();
  }
});
