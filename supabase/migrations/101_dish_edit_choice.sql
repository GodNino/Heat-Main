-- Run once, after 100. Editing a dish: "Ask the team to review" or "Small fix" (Gaby, Dec 2026).
--
-- Before this, correcting one word on a dish could change its quiz (and other dishes' quizzes, which borrow its
-- text as wrong choices), and everyone who had taken it was told to do it again.
--
--   1. dish_edit_people(dish): how many people have a quiz result on the dish. The app asks only when someone does.
--   2. save_dish_edit(dish, seen, changes, small):
--        small = true   saves the dish and keeps every result that was good until now, and any quiz someone is
--                       in the middle of. Refused when the allergens changed: the team has to know about those.
--        small = false  saves the dish and puts it under To review for everyone who has a result on it. Anyone
--                       who already used all their tries gets one more, so nobody is stuck.
--   3. dish_review_audience(dish): who gets the notification (next to push_audience and schedule_audience).
--   4. learning_results() reads both. With neither, a result is judged exactly as in 093.
--
-- Additive, except: 093's learning_results is replaced by the same one plus the two rules above. No dish, result
-- or quiz is changed by running this.
--
-- To undo: undo/101-undo.sql (kept next to the project). It puts 093's learning_results back and drops the rest.
begin;

-- The quiz version a result still counts for after a small fix. Null for every result until then.
alter table public.quiz_attempts add column if not exists kept_version text;

-- When a manager last asked the team to review a dish. Only the functions here read or write it.
create table public.dish_reviews (
  menu_item_id uuid primary key references public.menu_items on delete cascade,
  asked_at timestamptz not null default clock_timestamp(),
  asked_by uuid references auth.users on delete set null
);
alter table public.dish_reviews enable row level security;
revoke all on public.dish_reviews from public, anon, authenticated;

create or replace function public.learning_results(rid uuid, learner_id uuid)
returns table(menu_item_id uuid, item_name text, correct integer, total integer,
 created_at timestamptz, needs_review boolean)
language sql stable security definer set search_path = '' as $$
 select last.menu_item_id, last.name, last.correct, last.total, last.created_at,
   not coalesce(quiz.now->'questions' @> last.questions, false)
     and last.kept_version is distinct from quiz.now->>'version'
   or exists (select 1 from public.dish_reviews d where d.menu_item_id = last.menu_item_id and d.asked_at > last.created_at)
 from (
   select distinct on (a.menu_item_id) a.menu_item_id, m.name, a.correct, a.total, a.created_at, a.questions, a.kept_version
   from public.quiz_attempts a join public.menu_items m on m.id = a.menu_item_id
   where a.user_id = learner_id and m.restaurant_id = rid and a.total > 0 and m.archived_at is null
   order by a.menu_item_id, a.created_at desc, a.id desc
 ) last
 cross join lateral (select public.build_menu_quiz(last.menu_item_id) as now offset 0) quiz
 order by last.menu_item_id;
$$;
revoke all on function public.learning_results(uuid, uuid) from public, anon, authenticated;

-- Everyone on the restaurant's team, other than the person asking, with a result on this dish.
create or replace function public.dish_learners(mid uuid)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct a.user_id), '{}')
  from public.quiz_attempts a
  join public.menu_items m on m.id = a.menu_item_id
  join public.restaurant_members r on r.restaurant_id = m.restaurant_id and r.user_id = a.user_id
  where a.menu_item_id = mid and a.total > 0 and a.user_id is distinct from (select auth.uid());
$$;
revoke all on function public.dish_learners(uuid) from public, anon, authenticated;

create or replace function public.dish_edit_people(mid uuid)
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.menu_items m where m.id = mid and public.can_manage(m.restaurant_id, 'library')) then
    raise exception 'Only managers who edit the menu can do this' using errcode = '42501';
  end if;
  return cardinality(public.dish_learners(mid));
end $$;
revoke all on function public.dish_edit_people(uuid) from public, anon;
grant execute on function public.dish_edit_people(uuid) to authenticated;

-- Returns null when somebody else saved the dish first (seen is the updated_at the form was opened with).
create or replace function public.save_dish_edit(mid uuid, seen timestamptz, changes jsonb, small boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.menu_items; new public.menu_items; before jsonb; dish record; quiz jsonb;
begin
  select * into old from public.menu_items where id = mid for update;
  if old.id is null or not public.can_manage(old.restaurant_id, 'library') then
    raise exception 'Only managers who edit the menu can do this' using errcode = '42501';
  end if;
  if old.updated_at is distinct from seen then return null; end if;
  new := jsonb_populate_record(old, changes);
  if small is not false then
    if (select array_agg(x order by x) from unnest(old.allergens) x) is distinct from (select array_agg(x order by x) from unnest(new.allergens) x) then
      raise exception 'The allergens changed, so this can’t be a small fix. Choose “Ask the team to review”.' using errcode = '22023';
    end if;
    -- Every quiz in the restaurant as it is now: other dishes borrow this one's text as wrong choices.
    select jsonb_object_agg(d.id, public.build_menu_quiz(d.id)) into before
    from (select distinct m.id from public.menu_items m where m.restaurant_id = old.restaurant_id and m.archived_at is null
      and (exists (select 1 from public.quiz_attempts a where a.menu_item_id = m.id)
        or exists (select 1 from public.quiz_sessions s where s.menu_item_id = m.id and not s.completed))) d;
  end if;

  -- Only what the Edit dish form changes. Everything else on the dish stays as it is.
  update public.menu_items set name = new.name, description = new.description, ingredients = new.ingredients,
    allergens = new.allergens, photo_path = new.photo_path, category = new.category, content_type = new.content_type,
    price = new.price, price_label = new.price_label, fire_minutes = new.fire_minutes,
    table_setting = new.table_setting, observations = new.observations, details = new.details
  where id = mid;

  if small is not false then
    for dish in select key::uuid as id, value as was from jsonb_each(coalesce(before, '{}')) loop
      quiz := public.build_menu_quiz(dish.id);
      continue when quiz->>'version' = dish.was->>'version';
      update public.quiz_attempts a set kept_version = quiz->>'version'
        where a.menu_item_id = dish.id and (dish.was->'questions' @> a.questions or a.kept_version = dish.was->>'version');
      update public.quiz_sessions s set version = quiz->>'version'
        where s.menu_item_id = dish.id and not s.completed and s.version = dish.was->>'version';
    end loop;
  else
    insert into public.dish_reviews(menu_item_id, asked_at, asked_by) values (mid, clock_timestamp(), (select auth.uid()))
      on conflict (menu_item_id) do update set asked_at = excluded.asked_at, asked_by = excluded.asked_by;
    -- 3 tries plus the extra ones: enough for one more after the ones already used (counted as start_menu_quiz does).
    insert into public.quiz_permissions(user_id, menu_item_id, extra)
      select t.id, mid, t.used - 2 from (
        select p.id, (select count(*) from public.quiz_sessions s where s.menu_item_id = mid and s.user_id = p.id)
          + (select count(*) from public.quiz_attempts a where a.menu_item_id = mid and a.user_id = p.id and a.session_id is null) as used
        from unnest(public.dish_learners(mid)) p(id)
      ) t where t.used >= 3
      on conflict (user_id, menu_item_id) do update set extra = greatest(public.quiz_permissions.extra, excluded.extra), requested = false;
  end if;
  return mid;
end $$;
revoke all on function public.save_dish_edit(uuid, timestamptz, jsonb, boolean) from public, anon;
grant execute on function public.save_dish_edit(uuid, timestamptz, jsonb, boolean) to authenticated;

-- Who is told that a dish needs another look: only by the manager who just asked.
create or replace function public.dish_review_audience(ref uuid)
returns table(restaurant_name text, user_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare rid uuid;
begin
  select m.restaurant_id into rid from public.menu_items m join public.dish_reviews d on d.menu_item_id = m.id
    where m.id = ref and d.asked_by = (select auth.uid()) and d.asked_at > now() - interval '10 minutes';
  if rid is null or not public.can_manage(rid, 'library') then raise exception 'Not a dish you sent for review' using errcode = '42501'; end if;
  return query select (select r.name from public.restaurants r where r.id = rid), public.dish_learners(ref);
end $$;
revoke all on function public.dish_review_audience(uuid) from public, anon;
grant execute on function public.dish_review_audience(uuid) to authenticated;

commit;
