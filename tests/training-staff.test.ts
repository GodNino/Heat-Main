import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Training (079): the staff only (no owner, no one with manager access), and "needs review" split into
// scored under 80% and dish changed since the quiz.
test("training numbers count the staff only and split low scores from changed dishes", async () => {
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

    // Owner 1: Miami (two dishes, one cocktail) and Chicago, in one brand. 2 and 3 serve in Miami.
    const restaurant = async (name: string) => (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,$2) returning id", [uid(1), name]))[0].id;
    const miami = await restaurant("Miami"), chicago = await restaurant("Chicago");
    const brand = (await rows<{id: string}>("insert into public.organizations(owner_id,name) values($1,'Osaka') returning id", [uid(1)]))[0].id;
    await db.query("update public.restaurants set organization_id=$1", [brand]);
    const item = async (rid: string, name: string, type = "food") => (await rows<{id: string}>(
      "insert into public.menu_items(restaurant_id,name,description,ingredients,content_type) values($1,$2,'Description',array['Lime'],$3) returning id", [rid, name, type]))[0].id;
    const tiradito = await item(miami, "Tiradito"), ceviche = await item(miami, "Ceviche"), sour = await item(miami, "Pisco Sour", "cocktails");
    await item(chicago, "Tiradito");
    for (const member of [2, 3]) await db.query("insert into public.restaurant_members(restaurant_id,user_id) values($1,$2)", [miami, uid(member)]);
    // 5 is a manager (Team access): their quizzes stay out of the training numbers.
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{team}')", [miami, uid(5)]);
    // Results carry the quiz they were taken on, so a current quiz is not "needs review".
    // Building that quiz checks who is asking, so these rows are written as the owner.
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid(1)]);
    const attempt = (learner: number, mid: string, correct: number, ago: string) => db.query(
      `insert into public.quiz_attempts(user_id,menu_item_id,menu_updated_at,answers,correct,total,questions,created_at)
       select $1,id,updated_at,array_fill(0,array[6]),$3,6,public.build_menu_quiz(id)->'questions',now()-$4::interval from public.menu_items where id=$2`,
      [uid(learner), mid, correct, ago]);
    await attempt(2, tiradito, 3, "20 days");   // an older, weaker try at the same dish...
    await attempt(2, tiradito, 6, "1 day");     // ...is replaced by the latest one
    await attempt(2, ceviche, 4, "2 days");     // below 80%: needs review
    await attempt(3, sour, 6, "10 days");       // not active in the last week
    await attempt(1, tiradito, 0, "1 day");     // the owner practising is not a learner
    await attempt(5, tiradito, 1, "1 day");     // a manager practising is not a learner either
    await attempt(5, ceviche, 1, "1 day");
    // The cocktail changes after 3 took its quiz: that result is "changed", not a low score.
    await db.query("update public.menu_items set name='Pisco Sour Clásico', ingredients=array['Pisco','Lime','Egg white'] where id=$1", [sour]);

    await asUser(5);
    type Lib = {content_type: string; items: number; learners: number; taken: number; correct: number; total: number; under80: number; changed: number; active_7d: number};
    const libs = await rows<Lib>("select * from public.training_by_library($1)", [miami]);
    const food = libs.find(r => r.content_type === "food")!, drinks = libs.find(r => r.content_type === "cocktails")!;
    assert.deepEqual({...food}, {content_type: "food", items: 2, learners: 2, taken: 2, correct: 10, total: 12, under80: 1, changed: 0, active_7d: 1}, "the manager's two low scores are left out");
    assert.deepEqual([drinks.taken, drinks.under80, drinks.changed], [1, 0, 1]);

    type P = {user_id: string; name: string; items_taken: number; under80: number; changed: number};
    const people = await rows<P>("select * from public.training_people($1)", [miami]);
    assert.deepEqual(people.map(p => p.user_id).sort(), [uid(2), uid(3)], "staff only: no owner, no manager");
    assert.deepEqual(people.filter(p => p.user_id === uid(2)).map(p => [p.items_taken, p.under80, p.changed]), [[2, 1, 0]]);
    assert.deepEqual(people.filter(p => p.user_id === uid(3)).map(p => [p.items_taken, p.under80, p.changed]), [[1, 0, 1]]);

    const weeks = await rows<{quizzes: number}>("select * from public.training_weeks($1,8)", [miami]);
    assert.equal(weeks.length, 8);
    assert.equal(weeks.reduce((sum, w) => sum + w.quizzes, 0), 4, "the owner's and the manager's practice are left out");

    // A server can't read any of it; nobody can call the staff list directly.
    await asUser(3);
    for (const fn of ["training_by_library($1)", "training_people($1)", "training_weeks($1)"])
      await assert.rejects(db.query(`select * from public.${fn}`, [miami]), /Manager access required/);
    await assert.rejects(db.query("select * from public.training_staff($1)", [miami]), /permission denied/);
  } finally {
    await db.close();
  }
});
