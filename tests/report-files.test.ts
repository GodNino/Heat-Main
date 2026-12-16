import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Shift report attachments (084): up to 5 files per report, in <restaurant>/<report>/<file>,
// seen and added only by people who can read shift reports.
test("report attachments are private to report readers and capped at five", async () => {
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
    // 1 owner; 2 floor manager (preshift); 3 server; 4 outsider (owns another restaurant)
    for (let id = 1; id <= 4; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@osaka.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
    await db.exec("reset role");
    const bucket = (await db.query<{public: boolean; file_size_limit: number}>("select public, file_size_limit from storage.buckets where id='report-files'")).rows[0];
    assert.equal(bucket.public, false, "the bucket is private");
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka Miami') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurants(owner_id,name) values($1,'Elsewhere')", [uid(4)]);
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{preshift}'),($1,$3,'{}')", [rid, uid(2), uid(3)]);

    await asUser(2);
    const report = (await db.query<{id: string}>("select public.submit_shift_report($1,$2::jsonb) as id", [rid, {mood: "rough", issues: [{kind: "equipment", note: "AC dripping"}]}])).rows[0].id;
    const add = async (who: number, name: string) => {
      await asUser(who);
      try { await db.query("insert into storage.objects(bucket_id,name) values('report-files',$1)", [name]); return true; } catch { return false; }
    };
    const see = async (who: number) => { await asUser(who); return (await db.query("select name from storage.objects where bucket_id='report-files'")).rows.length; };

    assert.equal(await add(2, `${rid}/${report}/1-ac.jpg`), true, "the manager who writes reports can attach");
    assert.equal(await add(1, `${rid}/${report}/2-quote.pdf`), true, "the owner can attach");
    assert.equal(await add(3, `${rid}/${report}/3-x.jpg`), false, "a server can't attach");
    assert.equal(await add(4, `${rid}/${report}/4-x.jpg`), false, "someone from another restaurant can't attach");
    assert.equal(await add(2, `${rid}/${uid(9)}/5-x.jpg`), false, "only into a real report's folder");
    assert.equal(await add(2, `${rid}/x.jpg`), false, "not outside a report folder");
    assert.equal(await see(2), 2);
    assert.equal(await see(1), 2);
    assert.equal(await see(3), 0, "a server sees none");
    assert.equal(await see(4), 0, "an outsider sees none");

    for (const n of [3, 4, 5]) assert.equal(await add(2, `${rid}/${report}/${n}-more.jpg`), true);
    assert.equal(await add(2, `${rid}/${report}/6-sixth.jpg`), false, "a sixth file is refused");

    await asUser(3);
    await db.query("delete from storage.objects where bucket_id='report-files'");
    assert.equal(await see(2), 5, "a server can't remove them");
    await asUser(2);
    await db.query("delete from storage.objects where bucket_id='report-files' and name like '%-more.jpg'");
    assert.equal(await see(2), 2, "the manager can take files out");
  } finally {
    await db.close();
  }
});
