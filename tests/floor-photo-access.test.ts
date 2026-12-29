import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Migration 104: the floor plan photo goes only in your own restaurant's folder, and trigger functions aren't callable.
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
    create function storage.foldername(text) returns text[] language sql as $$ select (string_to_array($1,'/'))[1:array_length(string_to_array($1,'/'),1)-1] $$;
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
  // Owner uid(1); uid(2) is a manager with pre-shift access; uid(3) is a plain employee; uid(4) is the learner.
  const rid = (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)]))[0].id;
  await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,array['preshift'])", [rid, uid(2)]);
  await db.query("insert into public.restaurant_members(restaurant_id,user_id) values($1,$2),($1,$3)", [rid, uid(3), uid(4)]);
  await db.exec("grant select,insert,delete on storage.objects to authenticated");
  return { db, as, root, rows, rid };
}

test("floor plan photos stay inside your own restaurant", async () => {
  const { db, as, root, rows, rid } = await kitchen();
  const add = (folder: string) => db.query("insert into storage.objects(bucket_id,name) values('menu-photos',$1)", [`${folder}/floor/plan.jpg`]);
  try {
    // uid(3) also owns a rival restaurant whose name is its own id and a slash: what used to fool the check.
    const rival = (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Rival') returning id", [uid(3)]))[0].id;
    await db.query("update public.restaurants set name=$1 where id=$2", [`${rival}/x`, rival]);
    await as(2); await add(rid); // Pre-shift access is enough for your own restaurant
    await as(3); await add(rival);
    await assert.rejects(add(rid), /row-level security/);
    await as(4); await assert.rejects(add(rid), /row-level security/);
    await root();
    const open = await rows("select 1 from pg_proc where proname in ('schedule_training_people_changed','shift_changes_follow_shift') and (has_function_privilege('anon',oid,'execute') or has_function_privilege('authenticated',oid,'execute'))");
    assert.equal(open.length, 0);
  } finally { await db.close(); }
});
