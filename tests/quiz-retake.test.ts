import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Migration 103: any manager who can edit the menu — not only the owner — sees and approves quiz retake requests.
const uid = (id: number) => `00000000-0000-0000-0000-${String(id).padStart(12, "0")}`;

async function kitchen() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,email text,phone text,encrypted_password text,raw_user_meta_data jsonb default '{}',is_anonymous boolean not null default false,
      created_at timestamptz not null default now(),last_sign_in_at timestamptz,banned_until timestamptz,deleted_at timestamptz,email_change text,phone_change text,confirmation_token text,
      recovery_token text,email_change_token_new text,email_change_token_current text,phone_change_token text,reauthentication_token text);
    create table auth.identities(id uuid default gen_random_uuid(),user_id uuid references auth.users(id) on delete cascade);
    create table auth.sessions(id uuid default gen_random_uuid(),user_id uuid references auth.users(id) on delete cascade,created_at timestamptz default now(),updated_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    alter table storage.objects enable row level security;
    grant usage on schema public,auth,storage to authenticated,anon,service_role;
  `);
  for (let id = 1; id <= 4; id++) await db.query("insert into auth.users(id,email,encrypted_password,raw_user_meta_data) values($1,$2,'x','{\"display_name\":\"Someone\"}')", [uid(id), `p${id}@osaka.test`]);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
  const as = async (id: number) => { await db.exec(`reset role; select set_config('request.jwt.claim.sub','${uid(id)}',false); set role authenticated;`); };
  const root = () => db.exec("reset role; select set_config('request.jwt.claim.sub','',false);");
  const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
  await root();
  // Owner uid(1); uid(2) is a manager with library access; uid(3) is a plain employee; uid(4) is the learner.
  const rid = (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)]))[0].id;
  await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,array['library'])", [rid, uid(2)]);
  await db.query("insert into public.restaurant_members(restaurant_id,user_id) values($1,$2),($1,$3)", [rid, uid(3), uid(4)]);
  const mid = (await rows<{id: string}>(
    "insert into public.menu_items(restaurant_id,name,description,ingredients,photo_path) values($1,'Toro','Fatty tuna',array['tuna'],$2) returning id",
    [rid, `${rid}/toro.jpg`])).map(r => r.id)[0];
  return { db, as, root, rows, rid, mid };
}

test("a manager with library access, not only the owner, works quiz retake requests", async () => {
  const { db, as, root, rows, rid, mid } = await kitchen();
  try {
    // The learner asks to retake the quiz.
    await as(4);
    await db.query("select public.request_quiz_retake($1)", [mid]);

    // A manager who can edit the menu sees the request and can approve it.
    await as(2);
    const seen = await rows<{ user_id: string }>("select * from public.quiz_retake_requests($1)", [rid]);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].user_id, uid(4));
    await db.query("select public.approve_quiz_retake($1,$2)", [mid, uid(4)]);
    await root(); // the table itself is manager-blind; read it as the database to check the effect
    const extra = (await rows<{ extra: number; requested: boolean }>(
      "select extra, requested from public.quiz_permissions where menu_item_id=$1 and user_id=$2", [mid, uid(4)]))[0];
    assert.equal(extra.extra, 1, "the learner gets one more try");
    assert.equal(extra.requested, false, "the request is cleared");
    await as(2);
    assert.equal((await rows("select * from public.quiz_retake_requests($1)", [rid])).length, 0);

    // The owner can still do it too.
    await as(4); await db.query("select public.request_quiz_retake($1)", [mid]);
    await as(1);
    assert.equal((await rows("select * from public.quiz_retake_requests($1)", [rid])).length, 1);

    // A plain employee cannot read or approve.
    await as(3);
    await assert.rejects(async () => { await db.query("select public.quiz_retake_requests($1)", [rid]); }, /Manager access required/);
    await assert.rejects(async () => { await db.query("select public.approve_quiz_retake($1,$2)", [mid, uid(4)]); }, /Manager access required/);
    await root();
  } finally { await db.close(); }
});
