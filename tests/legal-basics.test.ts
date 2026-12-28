import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// What the terms and the privacy policy promise (102): accepting, deleting your account, downloading
// everything, and erasing restaurants that left.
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
  const count = async (sql: string, params: unknown[] = []) => Number((await rows<{n: number}>(`select count(*) n from ${sql}`, params))[0].n);
  await root();
  const rid = (await rows<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)]))[0].id;
  for (const [id, name] of [[2, "Ana"], [3, "Luis"]] as const) {
    await db.query("insert into public.restaurant_members(restaurant_id,user_id) values($1,$2)", [rid, uid(id)]);
    await db.query("insert into public.member_profiles(restaurant_id,user_id,display_name,role) values($1,$2,$3,'Server')", [rid, uid(id), name]);
  }
  return {db, as, root, rows, count, rid};
}

test("terms are accepted once per version, only by the person themselves", async () => {
  const {db, as, rows, count} = await kitchen();
  try {
    await as(2);
    await db.query("select public.accept_legal('v1')"); await db.query("select public.accept_legal('v1')");
    assert.equal(await count("public.legal_acceptances"), 1);
    await assert.rejects(db.query("insert into public.legal_acceptances(user_id,version) values($1,'v1')", [uid(3)]), /permission denied/);
    await as(3);
    assert.equal((await rows("select * from public.legal_acceptances")).length, 0);
  } finally { await db.close(); }
});

test("deleting an account removes the person's own things and keeps the restaurant's records", async () => {
  const {db, as, root, rows, count, rid} = await kitchen();
  try {
    const dm = `dm:${uid(2)}:${uid(3)}`;
    await db.query("insert into public.chat_messages(restaurant_id,channel,user_id,body) values($1,$2,$3,'mine'),($1,$2,$4,'theirs')", [rid, dm, uid(2), uid(3)]);
    await db.query("insert into public.schedule_shifts(restaurant_id,user_id,position,starts_at,ends_at,published,created_by) values($1,$2,'Server',now()-interval '9 days',now()-interval '9 days'+interval '6 hours',true,$3)", [rid, uid(2), uid(1)]);
    await db.query("insert into public.time_off_requests(restaurant_id,user_id,starts_on,ends_on,note,status) values($1,$2,current_date-20,current_date-19,'Surgery','approved'),($1,$2,current_date+20,current_date+21,'Doctor','pending')", [rid, uid(2)]);
    await db.query("insert into auth.sessions(user_id) values($1)", [uid(2)]);
    await db.query("insert into auth.identities(user_id) values($1)", [uid(2)]);

    await as(1);
    await assert.rejects(db.query("select public.delete_my_account()"), /You own a restaurant/);
    await as(2);
    await db.query("select public.delete_my_account()");
    await root();
    const gone = (await rows<{email: string; encrypted_password: string; raw_user_meta_data: object; banned: boolean}>("select email,encrypted_password,raw_user_meta_data,banned_until > now() as banned from auth.users where id=$1", [uid(2)]))[0];
    assert.deepEqual(gone, {email: `deleted-${uid(2)}@deleted.invalid`, encrypted_password: "", raw_user_meta_data: {}, banned: true});
    assert.equal(await count("auth.sessions where user_id=$1", [uid(2)]), 0);
    assert.equal(await count("auth.identities where user_id=$1", [uid(2)]), 0);
    assert.equal(await count("public.restaurant_members where user_id=$1", [uid(2)]), 0);
    assert.deepEqual((await rows<{body: string}>("select body from public.chat_messages")).map(r => r.body), ["theirs"]);
    assert.deepEqual((await rows<{note: string; status: string}>("select note,status from public.time_off_requests")), [{note: "", status: "approved"}]);
    assert.equal(await count("public.schedule_shifts where user_id=$1", [uid(2)]), 1, "past shifts stay");
    assert.equal(await count("public.member_profiles where display_name='Ana'"), 1, "with the name they had");
    assert.equal(await count("auth.users where id=$1 and deleted_at is null", [uid(3)]), 1, "nobody else is touched");
  } finally { await db.close(); }
});

test("only the owner downloads everything, and never private chats", async () => {
  const {db, as, root, rows, rid} = await kitchen();
  try {
    await db.query("insert into public.chat_messages(restaurant_id,channel,user_id,body) values($1,$2,$3,'secret'),($1,'foh',$3,'hello team')", [rid, `dm:${uid(2)}:${uid(3)}`, uid(2)]);
    const {EXPORT_PARTS} = await import("../lib/restaurant-export.ts");
    await as(1);
    for (const {part} of EXPORT_PARTS) await db.query("select public.restaurant_export($1,$2)", [rid, part]);
    const chats = (await rows<{x: {body: string}[]}>("select public.restaurant_export($1,'group_chats') x", [rid]))[0].x;
    assert.deepEqual(chats.map(m => m.body), ["hello team"]);
    const team = (await rows<{x: {name: string}[]}>("select public.restaurant_export($1,'team',1) x", [rid]))[0].x;
    assert.deepEqual(team.map(m => m.name), ["Luis"], "the second page starts where the first ended");
    await assert.rejects(db.query("select public.restaurant_export($1,'restaurant_invites')", [rid]), /no such part/);
    await as(2);
    await assert.rejects(db.query("select public.restaurant_export($1,'team')", [rid]), /Only the owner/);
    await root();
    // Whoever owns the brand is an owner of its locations too (035).
    const brand = (await rows<{id: string}>("insert into public.organizations(owner_id,name) values($1,'Osaka') returning id", [uid(4)]))[0].id;
    await db.query("update public.restaurants set organization_id = $1 where id = $2", [brand, rid]);
    await as(4);
    await db.query("select public.restaurant_export($1,'team')", [rid]);
    await root();
  } finally { await db.close(); }
});

test("only restaurants that left are due, and their files go first", async () => {
  const {db, as, root, rows, count, rid} = await kitchen();
  try {
    const make = async (owner: number, name: string, set: string) => (await rows<{id: string}>(`insert into public.restaurants(owner_id,name) values($1,$2) returning id`, [uid(owner), name]).then(async r => { await db.exec(`update public.restaurants set ${set} where id='${r[0].id}'`); return r; }))[0].id;
    const closed = await make(4, "Closed long ago", "closed_at = now() - interval '91 days'");
    await make(4, "Closed last week", "closed_at = now() - interval '7 days'");
    await make(4, "Old trial", "trial_ends_at = now() - interval '61 days'");
    await make(1, "Old trial still used", "trial_ends_at = now() - interval '61 days'");
    await make(4, "New trial", "trial_ends_at = now() - interval '10 days'");
    await db.query("insert into auth.sessions(user_id,updated_at) values($1,now()-interval '3 days')", [uid(1)]);
    await db.query("insert into storage.objects(bucket_id,name) values('menu-photos',$1),('menu-photos',$2)", [`${closed}/a.jpg`, `${rid}/b.jpg`]);
    await as(4);
    await assert.rejects(db.query("select * from public.restaurants_to_erase()"), /permission denied/);
    await assert.rejects(db.query("select public.erase_restaurant($1)", [closed]), /permission denied/);
    await root(); await db.exec("set role service_role");
    assert.deepEqual((await rows<{name: string}>("select name from public.restaurants_to_erase() order by name")).map(r => r.name), ["Closed long ago", "Old trial"]);
    await assert.rejects(db.query("select public.erase_restaurant($1)", [rid]), /isn't due/);
    await assert.rejects(db.query("select public.erase_restaurant($1)", [closed]), /files have to go first/);
    await root(); await db.query("delete from storage.objects where name=$1", [`${closed}/a.jpg`]);
    await db.exec("set role service_role"); await db.query("select public.erase_restaurant($1)", [closed]);
    await root();
    assert.equal(await count("public.restaurants where id=$1", [closed]), 0);
    assert.equal(await count("public.restaurants"), 5);
  } finally { await db.close(); }
});
