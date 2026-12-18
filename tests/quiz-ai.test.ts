import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Quiz questions by managers and AI (093): managers who edit the library edit questions; the allergen question
// always comes from the card; each attempt takes 6 (allergen first); AI drafts wait for a manager; the card for
// the AI is only for menu editors; a result needs review only when one of its questions left the bank.
test("quiz AI: who edits, the allergen question, 6 per attempt, drafts and the card", async () => {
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
    // 1 owner · 2 manager who edits the library · 3 server
    for (let id = 1; id <= 3; id++) await db.query("insert into auth.users(id,email) values($1,$2)", [uid(id), `p${id}@test.test`]);
    const dir = new URL("../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(name => name.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file, dir), "utf8"));
    const rid = (await db.query<{id: string}>("insert into public.restaurants(owner_id,name) values($1,'Osaka') returning id", [uid(1)])).rows[0].id;
    await db.query("insert into public.restaurant_members(restaurant_id,user_id,access) values($1,$2,'{library}'),($1,$3,'{}')", [rid, uid(2), uid(3)]);
    const mid = (await db.query<{id: string}>(`insert into public.menu_items(restaurant_id,name,description,ingredients,allergens,category)
      values($1,'Tiradito Nikkei','Thin slices of the catch of the day in a yuzu tiger''s milk.','{corvina,yuzu,"ají amarillo"}','{FSH,SOY}','Raw bar') returning id`, [rid])).rows[0].id;
    await db.query(`insert into public.menu_items(restaurant_id,name,description,ingredients,category) values($1,'Pisco Sour','Pisco, lime, egg white.','{pisco,lime}','Raw bar')`, [rid]);
    const asUser = (id: number) => db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${uid(id)}',false);`);
    const q = (n: number, extra: Record<string, unknown> = {}) => ({prompt: `Question ${n}?`, topic: `Topic ${n}`, options: [`Right ${n}`, `Wrong ${n}`], correct: 0, ...extra});

    // The server can't read the bank or the card; the library manager can.
    await asUser(3);
    await assert.rejects(db.query("select public.manage_menu_quiz($1)", [mid]));
    await assert.rejects(db.query("select public.quiz_ai_card($1)", [mid]));
    await asUser(2);
    const auto = (await db.query<{q: {version: string; custom: boolean; questions: {topic: string}[]}}>("select public.manage_menu_quiz($1) q", [mid])).rows[0].q;
    assert.equal(auto.custom, false);
    const card = (await db.query<{c: {name: string; allergens: string[]}}>("select public.quiz_ai_card($1) c", [mid])).rows[0].c;
    assert.equal(card.name, "Tiradito Nikkei");
    assert.deepEqual(card.allergens, ["FSH", "SOY"]);

    // Saving 10 questions (one of them a hand-written allergen question): the bank is the card's allergen
    // question first, then the 10 minus the hand-written allergen one.
    const mine = [...Array.from({length: 9}, (_, i) => q(i + 1, {source: i < 5 ? "ai" : "manager"})), {prompt: "Allergens?", topic: "Allergen notes", options: ["None", "FSH"], correct: 0}];
    const saved = (await db.query<{q: {version: string; custom: boolean; pick: number; questions: {topic: string; options: string[]; correct: number}[]}}>("select public.manage_menu_quiz($1,$2,$3) q", [mid, JSON.stringify(mine), auto.version])).rows[0].q;
    assert.equal(saved.custom, true);
    assert.equal(saved.questions.length, 10);
    assert.equal(saved.questions[0].topic, "Allergen notes");
    assert.ok(saved.questions[0].options[saved.questions[0].correct].includes("FSH"));
    assert.equal(saved.pick, 6);

    // A draft may not carry an allergen question; a good one saves; the server can't see drafts.
    await assert.rejects(db.query("insert into public.quiz_drafts(menu_item_id,restaurant_id,questions) values($1,$2,$3)", [mid, rid, JSON.stringify([{prompt: "A?", topic: "Allergen notes", options: ["a", "b"], correct: 0}])]));
    await db.query("insert into public.quiz_drafts(menu_item_id,restaurant_id,questions) values($1,$2,$3)", [mid, rid, JSON.stringify([q(20, {source: "ai", basis: "yuzu tiger's milk"})])]);
    await db.query("insert into public.quiz_ai_settings(restaurant_id,review_first) values($1,false)", [rid]);
    const overview = (await db.query<{name: string; own: number; ai: number; drafts: number}>("select * from public.quiz_bank_overview($1)", [rid])).rows;
    const tiradito = overview.find(r => r.name === "Tiradito Nikkei")!;
    assert.deepEqual([tiradito.own, tiradito.ai, tiradito.drafts], [9, 5, 1]);
    await asUser(3);
    assert.equal((await db.query("select * from public.quiz_drafts")).rows.length, 0);
    assert.equal((await db.query("select * from public.quiz_ai_settings")).rows.length, 0);
    await assert.rejects(db.query("insert into public.quiz_drafts(menu_item_id,restaurant_id,questions) values($1,$2,$3)", [mid, rid, JSON.stringify([q(21)])]));

    // The server's attempt: 6 questions, allergen first, picked up again while unfinished.
    const start = await db.query<{s: {id: string; questions: {topic: string; basis?: string}[]}}>("select public.start_menu_quiz($1) s", [mid]);
    const s = start.rows[0].s;
    assert.equal(s.questions.length, 6);
    assert.equal(s.questions[0].topic, "Allergen notes");
    assert.equal(new Set(s.questions.map(x => x.topic)).size, 6);
    assert.equal((await db.query<{s: {id: string}}>("select public.start_menu_quiz($1) s", [mid])).rows[0].s.id, s.id);
    for (let i = 0; i < 6; i++) await db.query("select public.answer_menu_quiz($1,$2,0)", [s.id, i]);
    // learning_results is only called by other functions; read it as the database owner.
    const review = async () => { await db.exec("reset role"); return (await db.query<{needs_review: boolean}>("select needs_review from public.learning_results($1,$2)", [rid, uid(3)])).rows[0].needs_review; };
    assert.equal(await review(), false);

    // The owner removes a question that was in the attempt: that result now needs review.
    await asUser(2);
    const now = (await db.query<{q: {version: string; questions: {topic: string}[]}}>("select public.manage_menu_quiz($1) q", [mid])).rows[0].q;
    const asked = new Set(s.questions.map(x => x.topic));
    const keep = now.questions.filter(x => x.topic !== "Allergen notes" && !asked.has(x.topic) || x.topic === "Allergen notes");
    await db.query("select public.manage_menu_quiz($1,$2,$3)", [mid, JSON.stringify(keep), now.version]);
    assert.equal(await review(), true);

    // Saving nothing goes back to the automatic quiz.
    await asUser(2);
    const last = (await db.query<{q: {version: string}}>("select public.manage_menu_quiz($1) q", [mid])).rows[0].q;
    const back = (await db.query<{q: {custom: boolean}}>("select public.manage_menu_quiz($1,'[]',$2) q", [mid, last.version])).rows[0].q;
    assert.equal(back.custom, false);
  } finally {
    await db.close();
  }
});
