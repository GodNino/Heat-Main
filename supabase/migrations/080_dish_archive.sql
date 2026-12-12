-- 080: Archive a dish (seasonal dishes). Approved in mockups/fixes-and-archive.html.
-- An archived dish leaves the menu for the team (they can't read it any more) but keeps its photo, video, quiz and
-- everyone's quiz results. Managers who edit the library still see it, under Archived, and can bring it back.
-- Archived dishes don't count in training numbers (menu covered, quizzes taken, to review).
-- Safe to run twice. Undo: undo/080-undo.sql next to heat-main.
begin;

alter table public.menu_items add column if not exists archived_at timestamptz;
-- Managers who can edit the library archive and bring back (the existing "Owner edits menu" rule decides who).
grant update (archived_at) on public.menu_items to authenticated;

-- Archiving is not an edit: it keeps the dish's "last changed" time, so quiz results don't turn "changed".
-- Same rule as 070 (an explicit new time still counts; video changes don't), with archived_at added.
create or replace function public.set_menu_item_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at is distinct from old.updated_at then
    new.updated_at := clock_timestamp();
  elsif (to_jsonb(new) - 'video_path' - 'video_seconds' - 'video_by' - 'archived_at' - 'updated_at')
      = (to_jsonb(old) - 'video_path' - 'video_seconds' - 'video_by' - 'archived_at' - 'updated_at') then
    new.updated_at := old.updated_at;
  else
    new.updated_at := clock_timestamp();
  end if;
  return new;
end $$;
revoke all on function public.set_menu_item_updated_at() from public, anon, authenticated;

-- The team reads only dishes on the menu; people who edit the library read archived ones too.
drop policy if exists "Members read menu" on public.menu_items;
create policy "Members read menu" on public.menu_items for select to authenticated
  using (public.can_read_restaurant(restaurant_id) and (archived_at is null or public.can_manage(restaurant_id, 'library')));

-- Latest result per dish, now leaving archived dishes out. Every progress number goes through this
-- (My progress, a person's page, Dashboard > Training, the brand dashboard).
create or replace function public.learning_results(rid uuid, learner_id uuid)
returns table(menu_item_id uuid, item_name text, correct integer, total integer,
 created_at timestamptz, needs_review boolean)
language sql stable security definer set search_path='' as $$
 select distinct on (a.menu_item_id) a.menu_item_id,m.name,a.correct,a.total,a.created_at,
   a.questions is distinct from public.build_menu_quiz(m.id)->'questions'
 from public.quiz_attempts a join public.menu_items m on m.id=a.menu_item_id
 where a.user_id=learner_id and m.restaurant_id=rid and a.total>0 and m.archived_at is null
 order by a.menu_item_id,a.created_at desc,a.id desc;
$$;
revoke all on function public.learning_results(uuid,uuid) from public,anon,authenticated;

-- Dashboard > Training: the dish count leaves archived dishes out.
create or replace function public.training_by_library(rid uuid)
returns table(content_type text, items integer, learners integer, taken integer,
  correct integer, total integer, under80 integer, changed integer, active_7d integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'team') then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  return query
  with learners as (select s.user_id from public.training_staff(rid) s),
  results as (
    select i.content_type, r.correct, r.total, r.needs_review
    from learners l
    cross join lateral public.learning_results(rid, l.user_id) r
    join public.menu_items i on i.id = r.menu_item_id
  ), active as (
    select count(distinct a.user_id)::integer n
    from public.quiz_attempts a
    join public.menu_items i on i.id = a.menu_item_id
    join learners l on l.user_id = a.user_id
    where i.restaurant_id = rid and a.total > 0 and a.created_at > now() - interval '7 days'
  )
  select t.kind,
    (select count(*) from public.menu_items i where i.restaurant_id = rid and i.content_type = t.kind and i.archived_at is null)::integer,
    (select count(*) from learners)::integer,
    (select count(*) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.correct), 0) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.total), 0) from results r where r.content_type = t.kind)::integer,
    (select count(*) from results r where r.content_type = t.kind and not r.needs_review and r.correct::numeric / r.total < 0.8)::integer,
    (select count(*) from results r where r.content_type = t.kind and r.needs_review)::integer,
    (select n from active)
  from unnest(array['food', 'cocktails', 'wine']) as t(kind);
end $$;

-- Brand dashboard: same.
create or replace function public.location_stats(rid uuid)
returns table(content_type text, items integer, learners integer, taken integer,
  correct integer, total integer, needs_review integer, active_7d integer)
language sql stable security definer set search_path = '' as $$
  with learners as (
    select m.user_id from public.restaurant_members m where m.restaurant_id = rid
  ), results as (
    select i.content_type, r.correct, r.total, r.needs_review
    from learners l
    cross join lateral public.learning_results(rid, l.user_id) r
    join public.menu_items i on i.id = r.menu_item_id
  ), active as (
    select count(distinct a.user_id)::integer n
    from public.quiz_attempts a
    join public.menu_items i on i.id = a.menu_item_id
    join learners l on l.user_id = a.user_id
    where i.restaurant_id = rid and a.total > 0 and a.created_at > now() - interval '7 days'
  )
  select t.kind,
    (select count(*) from public.menu_items i where i.restaurant_id = rid and i.content_type = t.kind and i.archived_at is null)::integer,
    (select count(*) from learners)::integer,
    (select count(*) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.correct), 0) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.total), 0) from results r where r.content_type = t.kind)::integer,
    (select count(*) from results r where r.content_type = t.kind
       and (r.needs_review or r.correct::numeric / r.total < 0.8))::integer,
    (select n from active)
  from unnest(array['food', 'cocktails', 'wine']) as t(kind);
$$;
revoke all on function public.location_stats(uuid) from public, anon, authenticated;

commit;
