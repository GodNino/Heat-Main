-- 093 · Quiz questions made by managers, with AI help or by AI (mockup docs/mockups/quiz-preguntas.html).
--
-- 1. Managers who edit the library (not only the owner) can edit a dish's questions.
-- 2. The question bank can be bigger than one quiz: each attempt takes 6 at random, always with the allergen
--    question. The allergen question is always built from the dish card (never written by hand or by AI).
-- 3. Questions the AI writes wait in quiz_drafts until a manager saves them (unless the restaurant turned off
--    "Review before publishing" in quiz_ai_settings).
-- 4. quiz_ai_card gives the AI the dish card and nothing else, so it only asks about what the card says.
-- 5. claim_request learns 'quiz_ai' (the route's daily limit).
begin;

-- The same checks manage_menu_quiz has always made, in one place, for the bank and for drafts.
-- New, optional per question: source ('ai' or 'manager') and basis (the words on the card it comes from).
create or replace function public.quiz_check_questions(questions jsonb, at_least integer default 1)
returns void language plpgsql immutable set search_path = '' as $$
declare q jsonb; opt jsonb;
begin
  if jsonb_typeof(questions) is distinct from 'array' or jsonb_array_length(questions) not between at_least and 40 then
    raise exception 'Use % to 40 questions', at_least;
  end if;
  for q in select value from jsonb_array_elements(questions) loop
    if q ? 'explanation' and (jsonb_typeof(q->'explanation') is distinct from 'string' or length(q->>'explanation') > 2000) then
      raise exception 'Keep explanations under 2000 characters';
    end if;
    if jsonb_typeof(q->'prompt') is distinct from 'string' or length(trim(q->>'prompt')) not between 1 and 2000
      or jsonb_typeof(q->'topic') is distinct from 'string' or length(trim(q->>'topic')) not between 1 and 100
      or jsonb_typeof(q->'options') is distinct from 'array' then
      raise exception 'Each question needs a question, topic, and answer choices';
    end if;
    if jsonb_array_length(q->'options') not between 2 and 6 or jsonb_typeof(q->'correct') is distinct from 'number' or (q->>'correct') !~ '^[0-9]+$' then
      raise exception 'Use 2–6 answers and select the correct answer';
    end if;
    if (q->>'correct')::integer not between 0 and jsonb_array_length(q->'options') - 1 then
      raise exception 'Select a correct answer';
    end if;
    for opt in select value from jsonb_array_elements(q->'options') loop
      if jsonb_typeof(opt) <> 'string' or length(trim(opt #>> '{}')) not between 1 and 4000 then
        raise exception 'Answer choices cannot be empty';
      end if;
    end loop;
    if (select count(distinct lower(trim(value))) from jsonb_array_elements_text(q->'options')) <> jsonb_array_length(q->'options') then
      raise exception 'Answer choices must be different';
    end if;
    if q ? 'source' and coalesce(q->>'source', '') not in ('ai', 'manager') then
      raise exception 'Unknown question source';
    end if;
    if q ? 'basis' and (jsonb_typeof(q->'basis') is distinct from 'string' or length(q->>'basis') > 600) then
      raise exception 'Keep the card quote under 600 characters';
    end if;
  end loop;
end $$;
revoke all on function public.quiz_check_questions(jsonb, integer) from public, anon, authenticated;

-- The allergen question, always from what the dish card says today.
create or replace function public.quiz_allergen_question(mid uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select value from jsonb_array_elements(public.build_auto_menu_quiz(mid)->'questions')
  where value->>'topic' = 'Allergen notes' limit 1;
$$;
revoke all on function public.quiz_allergen_question(uuid) from public, anon, authenticated;

-- The dish's question bank. With no edits it is the automatic quiz, as before. With edits it is the
-- allergen question first, then the restaurant's own questions (any older hand-written allergen question
-- gives way to the one from the card). "custom" says which, "pick" how many one attempt takes.
create or replace function public.build_menu_quiz(mid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q jsonb; stamp timestamptz; auto_quiz jsonb; allergen jsonb; bank jsonb;
begin
  if not exists(select 1 from public.menu_items where id = mid and public.can_read_restaurant(restaurant_id)) then
    raise exception 'Menu item unavailable';
  end if;
  select questions into q from public.menu_quiz_edits where menu_item_id = mid;
  if not found then
    auto_quiz := public.build_auto_menu_quiz(mid);
    return auto_quiz || jsonb_build_object('version', md5((auto_quiz->'questions')::text), 'custom', false,
      'pick', least(6, jsonb_array_length(auto_quiz->'questions')));
  end if;
  allergen := public.quiz_allergen_question(mid);
  select coalesce(jsonb_agg(value order by n), '[]') into bank
    from jsonb_array_elements(q) with ordinality t(value, n) where value->>'topic' is distinct from 'Allergen notes';
  if allergen is not null then bank := jsonb_build_array(allergen) || bank; end if;
  select updated_at into stamp from public.menu_items where id = mid;
  return jsonb_build_object('version', md5(bank::text), 'updated_at', stamp, 'questions', bank, 'custom', true,
    'pick', least(6, jsonb_array_length(bank)));
end $$;

-- One attempt's questions: the whole bank when it is 6 or fewer; otherwise the allergen question and 5 others
-- at random, in random order after it.
create or replace function public.quiz_pick(bank jsonb)
returns jsonb language sql volatile set search_path = '' as $$
  select case when jsonb_array_length(bank) <= 6 then bank else (
    select jsonb_agg(value order by first desc, r)
    from (
      select value, value->>'topic' = 'Allergen notes' as first, random() as r
      from jsonb_array_elements(bank)
      order by (value->>'topic' = 'Allergen notes') desc, random()
      limit 6
    ) picked
  ) end;
$$;
revoke all on function public.quiz_pick(jsonb) from public, anon, authenticated;

-- Start (or pick up) a quiz. Same rules as before (3 tries, then ask); an unfinished attempt is picked up while
-- the bank is the same, now by its version since every attempt takes its own questions.
create or replace function public.start_menu_quiz(mid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare quiz jsonb; s public.quiz_sessions; used integer; extra integer; owner boolean; pending boolean; picked jsonb;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  perform public.quiz_lock(mid, auth.uid());
  perform 1 from public.menu_items where id = mid for share;
  quiz := public.build_menu_quiz(mid);
  select * into s from public.quiz_sessions where menu_item_id = mid and user_id = auth.uid() and not completed
    and version = quiz->>'version' order by created_at desc limit 1;
  if found then return public.quiz_session_view(s); end if;
  select r.owner_id = auth.uid() into owner from public.menu_items m join public.restaurants r on r.id = m.restaurant_id where m.id = mid;
  select coalesce(p.extra, 0), p.requested into extra, pending from public.quiz_permissions p where p.menu_item_id = mid and p.user_id = auth.uid();
  select (select count(*) from public.quiz_sessions where menu_item_id = mid and user_id = auth.uid())
    + (select count(*) from public.quiz_attempts where menu_item_id = mid and user_id = auth.uid() and session_id is null) into used;
  if not owner and used >= 3 + coalesce(extra, 0) then
    return jsonb_build_object('blocked', true, 'requested', coalesce(pending, false), 'used', used);
  end if;
  -- The card quote stays with managers: it can give the answer away.
  select jsonb_agg(value - 'basis' order by n) into picked from jsonb_array_elements(public.quiz_pick(quiz->'questions')) with ordinality t(value, n);
  insert into public.quiz_sessions(user_id, menu_item_id, version, menu_updated_at, questions, answers)
    values (auth.uid(), mid, quiz->>'version', (quiz->>'updated_at')::timestamptz, picked, array_fill(-1, array[jsonb_array_length(picked)]))
    returning * into s;
  return public.quiz_session_view(s);
end $$;

-- Answering checks the bank has not changed since the attempt started (by version, as above).
create or replace function public.answer_menu_quiz(sid uuid, question_index integer, selected_answer integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.quiz_sessions; quiz jsonb; score integer;
begin
  select * into s from public.quiz_sessions where id = sid and user_id = auth.uid() for update;
  if not found then raise exception 'Quiz session unavailable'; end if;
  perform 1 from public.menu_items where id = s.menu_item_id for share;
  quiz := public.build_menu_quiz(s.menu_item_id);
  if quiz->>'version' is distinct from s.version then raise exception 'The quiz changed. Reopen it to use the latest questions.'; end if;
  if question_index is null or question_index not between 0 and cardinality(s.answers) - 1 or selected_answer is null
    or selected_answer not between 0 and jsonb_array_length(s.questions->question_index->'options') - 1 then
    raise exception 'Choose an available answer';
  end if;
  if s.answers[question_index + 1] >= 0 then
    if s.answers[question_index + 1] <> selected_answer then raise exception 'An answer cannot change after checking it'; end if;
    return public.quiz_session_view(s);
  end if;
  if question_index <> array_position(s.answers, -1) - 1 then raise exception 'Answer questions in order'; end if;
  s.answers[question_index + 1] := selected_answer;
  s.completed := array_position(s.answers, -1) is null;
  update public.quiz_sessions set answers = s.answers, completed = s.completed where id = s.id;
  if s.completed then
    select count(*) into score from jsonb_array_elements(s.questions) with ordinality t(q, n) where (q->>'correct')::integer = s.answers[n];
    insert into public.quiz_attempts(user_id, menu_item_id, menu_updated_at, answers, correct, questions, total, session_id)
      values (auth.uid(), s.menu_item_id, s.menu_updated_at, s.answers, score, s.questions, cardinality(s.answers), s.id);
  end if;
  return public.quiz_session_view(s);
end $$;

-- What a dish's quiz looks like before starting: the bank without answers, how many one attempt takes,
-- and for the start screen how many tries this person used, how many they have, and whether one is open.
create or replace function public.get_menu_quiz(mid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare quiz jsonb; used integer; extra integer; open boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  quiz := public.build_menu_quiz(mid);
  select coalesce(p.extra, 0) into extra from public.quiz_permissions p where p.menu_item_id = mid and p.user_id = auth.uid();
  select (select count(*) from public.quiz_sessions where menu_item_id = mid and user_id = auth.uid())
    + (select count(*) from public.quiz_attempts where menu_item_id = mid and user_id = auth.uid() and session_id is null) into used;
  select exists(select 1 from public.quiz_sessions where menu_item_id = mid and user_id = auth.uid() and not completed
    and version = quiz->>'version') into open;
  return jsonb_build_object('version', quiz->>'version', 'pick', quiz->'pick',
    'used', used, 'allowed', 3 + coalesce(extra, 0), 'open', open,
    'questions', (select jsonb_agg(value - 'correct' - 'explanation' - 'basis' order by n) from jsonb_array_elements(quiz->'questions') with ordinality t(value, n)));
end $$;

-- A result needs review when one of its questions is no longer in the bank (it used to compare the whole
-- list, which no longer works now that every attempt takes its own 6).
create or replace function public.learning_results(rid uuid, learner_id uuid)
returns table(menu_item_id uuid, item_name text, correct integer, total integer,
 created_at timestamptz, needs_review boolean)
language sql stable security definer set search_path = '' as $$
 select distinct on (a.menu_item_id) a.menu_item_id, m.name, a.correct, a.total, a.created_at,
   not coalesce(public.build_menu_quiz(m.id)->'questions' @> a.questions, false)
 from public.quiz_attempts a join public.menu_items m on m.id = a.menu_item_id
 where a.user_id = learner_id and m.restaurant_id = rid and a.total > 0 and m.archived_at is null
 order by a.menu_item_id, a.created_at desc, a.id desc;
$$;
revoke all on function public.learning_results(uuid, uuid) from public, anon, authenticated;

-- Read or save a dish's questions. Now for anyone who edits the library, not only the owner.
-- The allergen question is not saved: it always comes from the card. Saving no questions goes back to
-- the automatic quiz.
create or replace function public.manage_menu_quiz(mid uuid, questions jsonb default null, expected_version text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare current_quiz jsonb; own jsonb; rid uuid;
begin
  select m.restaurant_id into rid from public.menu_items m where m.id = mid for update of m;
  if rid is null or not public.can_manage(rid, 'library') then raise exception 'Only managers who edit the menu can edit quizzes'; end if;
  current_quiz := public.build_menu_quiz(mid);
  if questions is null then return current_quiz; end if;
  if current_quiz->>'version' is distinct from expected_version then raise exception 'This quiz changed. Reload before editing.'; end if;
  perform public.quiz_check_questions(questions, 0);
  select coalesce(jsonb_agg(value order by n), '[]') into own
    from jsonb_array_elements(questions) with ordinality t(value, n) where value->>'topic' is distinct from 'Allergen notes';
  if jsonb_array_length(own) = 0 then
    delete from public.menu_quiz_edits where menu_item_id = mid;
  else
    insert into public.menu_quiz_edits values (mid, own) on conflict (menu_item_id) do update set questions = excluded.questions;
    insert into public.quiz_bank_revisions(menu_item_id, questions) values (mid, own);
  end if;
  update public.menu_items set updated_at = clock_timestamp() where id = mid;
  return public.build_menu_quiz(mid);
end $$;
revoke all on function public.manage_menu_quiz(uuid, jsonb, text) from public, anon;
grant execute on function public.manage_menu_quiz(uuid, jsonb, text) to authenticated;

-- Drafts the AI wrote for a dish, waiting for a manager to look at them.
create table public.quiz_drafts (
  menu_item_id uuid primary key references public.menu_items on delete cascade,
  restaurant_id uuid not null references public.restaurants on delete cascade,
  questions jsonb not null,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.quiz_drafts(restaurant_id);
alter table public.quiz_drafts enable row level security;
revoke all on public.quiz_drafts from anon;
grant select, insert, update, delete on public.quiz_drafts to authenticated;
create policy "Menu editors read drafts" on public.quiz_drafts for select to authenticated
  using (public.can_manage(restaurant_id, 'library'));
create policy "Menu editors write drafts" on public.quiz_drafts for insert to authenticated
  with check (public.can_manage(restaurant_id, 'library')
    and exists (select 1 from public.menu_items m where m.id = menu_item_id and m.restaurant_id = quiz_drafts.restaurant_id));
create policy "Menu editors change drafts" on public.quiz_drafts for update to authenticated
  using (public.can_manage(restaurant_id, 'library'))
  with check (public.can_manage(restaurant_id, 'library')
    and exists (select 1 from public.menu_items m where m.id = menu_item_id and m.restaurant_id = quiz_drafts.restaurant_id));
create policy "Menu editors remove drafts" on public.quiz_drafts for delete to authenticated
  using (public.can_manage(restaurant_id, 'library'));

create or replace function public.quiz_drafts_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.quiz_check_questions(new.questions, 1);
  if exists (select 1 from jsonb_array_elements(new.questions) where value->>'topic' = 'Allergen notes') then
    raise exception 'Allergen questions come from the dish card, not from drafts';
  end if;
  new.created_at := clock_timestamp();
  return new;
end $$;
revoke all on function public.quiz_drafts_check() from public, anon, authenticated;
create trigger quiz_drafts_check before insert or update on public.quiz_drafts
  for each row execute function public.quiz_drafts_check();

-- Per restaurant: whether AI questions wait for a manager, and whether changing a dish asks the AI again.
create table public.quiz_ai_settings (
  restaurant_id uuid primary key references public.restaurants on delete cascade,
  review_first boolean not null default true,
  redo_on_change boolean not null default true,
  updated_at timestamptz not null default clock_timestamp()
);
alter table public.quiz_ai_settings enable row level security;
revoke all on public.quiz_ai_settings from anon;
grant select, insert, update on public.quiz_ai_settings to authenticated;
create policy "Menu editors read quiz AI settings" on public.quiz_ai_settings for select to authenticated
  using (public.can_manage(restaurant_id, 'library'));
create policy "Menu editors add quiz AI settings" on public.quiz_ai_settings for insert to authenticated
  with check (public.can_manage(restaurant_id, 'library'));
create policy "Menu editors change quiz AI settings" on public.quiz_ai_settings for update to authenticated
  using (public.can_manage(restaurant_id, 'library')) with check (public.can_manage(restaurant_id, 'library'));

-- For "AI questions for the whole menu": every dish on the menu, whether it has its own questions,
-- how many of them the AI wrote, and how many drafts wait.
create or replace function public.quiz_bank_overview(rid uuid)
returns table(menu_item_id uuid, name text, content_type text, category text, own integer, ai integer, drafts integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'library') then raise exception 'Manager access required' using errcode = '42501'; end if;
  return query
  select m.id, m.name, m.content_type, m.category,
    coalesce(jsonb_array_length(e.questions), 0)::integer,
    coalesce((select count(*) from jsonb_array_elements(e.questions) where value->>'source' = 'ai'), 0)::integer,
    coalesce(jsonb_array_length(d.questions), 0)::integer
  from public.menu_items m
  left join public.menu_quiz_edits e on e.menu_item_id = m.id
  left join public.quiz_drafts d on d.menu_item_id = m.id
  where m.restaurant_id = rid and m.archived_at is null
  order by m.content_type, m.category, m.name;
end $$;
revoke all on function public.quiz_bank_overview(uuid) from public, anon;
grant execute on function public.quiz_bank_overview(uuid) to authenticated;

-- The dish card, for the AI (app/api/quiz-ai): everything the card says, and only for people who edit the
-- menu. The AI is told to ask only about this.
create or replace function public.quiz_ai_card(mid uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m public.menu_items;
begin
  select * into m from public.menu_items where id = mid;
  if not found or not public.can_manage(m.restaurant_id, 'library') then
    raise exception 'Only managers who edit the menu can use this' using errcode = '42501';
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'restaurant_id', m.restaurant_id, 'name', m.name, 'kind', m.content_type, 'category', m.category,
    'description', m.description, 'ingredients', to_jsonb(m.ingredients), 'allergens', to_jsonb(m.allergens),
    'details', m.details, 'price', m.price_label, 'table_setting', nullif(trim(m.table_setting), ''),
    'observations', nullif(trim(m.observations), ''), 'fire_minutes', m.fire_minutes));
end $$;
revoke all on function public.quiz_ai_card(uuid) from public, anon;
grant execute on function public.quiz_ai_card(uuid) to authenticated;

-- 088, plus quiz_ai: the AI writing or polishing quiz questions. Never from the demo, 300 a day (a whole menu
-- of drafts is one request per dish).
alter table public.request_log drop constraint if exists request_log_kind_check;
alter table public.request_log add constraint request_log_kind_check check (kind in ('tutor', 'assistant', 'report_email', 'notify', 'invite_email', 'quote_email', 'quiz_ai'));
create or replace function public.claim_request(kind text, ref text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  visitor boolean := public.is_anonymous();
  per_day integer;
  used integer;
begin
  if me is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  per_day := case kind
    when 'tutor' then case when visitor then 40 else 400 end
    when 'assistant' then case when visitor then 15 else 150 end
    when 'report_email' then case when visitor then 0 else 20 end
    when 'notify' then case when visitor then 30 else 300 end
    when 'invite_email' then case when visitor then 0 else 40 end
    when 'quote_email' then case when visitor then 0 else 40 end
    when 'quiz_ai' then case when visitor then 0 else 300 end
  end;
  if per_day is null then
    raise exception 'Unknown request.' using errcode = '22023';
  end if;
  if per_day = 0 then
    return false;
  end if;
  delete from public.request_log l where l.user_id = me and l.created_at < now() - interval '2 days';
  select count(*) into used from public.request_log l
  where l.user_id = me and l.kind = claim_request.kind and l.created_at > now() - interval '24 hours';
  if used >= per_day then
    return false;
  end if;
  if ref is not null and exists (
    select 1 from public.request_log l
    where l.user_id = me and l.kind = claim_request.kind and l.ref = claim_request.ref
      and l.created_at > now() - case kind when 'report_email' then interval '10 minutes' when 'invite_email' then interval '2 minutes' when 'quote_email' then interval '2 minutes' else interval '1 minute' end
  ) then
    return false;
  end if;
  insert into public.request_log(user_id, kind, ref) values (me, kind, left(ref, 200));
  return true;
end $$;
revoke all on function public.claim_request(text, text) from public, anon;
grant execute on function public.claim_request(text, text) to authenticated;

commit;
