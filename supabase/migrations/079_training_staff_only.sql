-- Run once, after 078. The Training dashboard's numbers, for the staff only, with "needs review" split in two.
--   * Staff: members of the restaurant who are not the owner and have no manager access (restaurant_members.access
--     is empty). Managers' own quizzes no longer pull the team's numbers up or down.
--   * "Needs review" was one count mixing two things. Now: under80 = the latest score is under 80% on a quiz that is
--     still current; changed = the dish changed since that quiz was taken (whatever the score).
-- Three new read-only functions, for managers with Team access. Nothing is written, and no table, policy or
-- existing function changes: location_summary, location_activity and team_learning_roster stay as they are.
begin;

-- Who counts as staff here.
create or replace function public.training_staff(rid uuid)
returns table(user_id uuid)
language sql stable security definer set search_path = '' as $$
  select m.user_id from public.restaurant_members m join public.restaurants r on r.id = m.restaurant_id
  where m.restaurant_id = rid and cardinality(m.access) = 0 and m.user_id <> r.owner_id;
$$;
revoke all on function public.training_staff(uuid) from public, anon, authenticated;

-- Per library (food, cocktails, wine), staff only.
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
    (select count(*) from public.menu_items i where i.restaurant_id = rid and i.content_type = t.kind)::integer,
    (select count(*) from learners)::integer,
    (select count(*) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.correct), 0) from results r where r.content_type = t.kind)::integer,
    (select coalesce(sum(r.total), 0) from results r where r.content_type = t.kind)::integer,
    (select count(*) from results r where r.content_type = t.kind and not r.needs_review and r.correct::numeric / r.total < 0.8)::integer,
    (select count(*) from results r where r.content_type = t.kind and r.needs_review)::integer,
    (select n from active)
  from unnest(array['food', 'cocktails', 'wine']) as t(kind);
end $$;

-- Per person, staff only.
create or replace function public.training_people(rid uuid)
returns table(user_id uuid, name text, role text, items_taken integer, correct_sum integer, total_sum integer,
  under80 integer, changed integer, last_attempt_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'team') then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  return query
  select u.id,
    coalesce(nullif(trim(p.display_name), ''), nullif(trim(u.raw_user_meta_data->>'display_name'), ''), u.email::text, u.id::text),
    coalesce(p.role, 'Server'),
    st.items_taken, st.correct_sum, st.total_sum, st.under80, st.changed, st.last_attempt_at
  from public.training_staff(rid) s
  join auth.users u on u.id = s.user_id
  left join public.member_profiles p on p.restaurant_id = rid and p.user_id = u.id
  cross join lateral (
    select count(*)::integer items_taken, coalesce(sum(r.correct), 0)::integer correct_sum, coalesce(sum(r.total), 0)::integer total_sum,
      count(*) filter (where not r.needs_review and r.correct::numeric / r.total < 0.8)::integer under80,
      count(*) filter (where r.needs_review)::integer changed,
      max(r.created_at) last_attempt_at
    from public.learning_results(rid, u.id) r
  ) st
  order by 2, 1;
end $$;

-- Completed quizzes per week by the staff, oldest first, including empty weeks.
create or replace function public.training_weeks(rid uuid, weeks integer default 8)
returns table(week_start date, quizzes integer, learners integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'team') then
    raise exception 'Manager access required' using errcode = '42501';
  end if;
  return query
  with span as (
    select generate_series(
      date_trunc('week', now()) - make_interval(weeks => greatest(1, least(weeks, 26)) - 1),
      date_trunc('week', now()), interval '1 week')::date as week_start
  ), done as (
    select date_trunc('week', a.created_at)::date as week_start, a.user_id
    from public.quiz_attempts a
    join public.menu_items i on i.id = a.menu_item_id
    join public.training_staff(rid) s on s.user_id = a.user_id
    where i.restaurant_id = rid and a.total > 0 and a.created_at >= (select min(sp.week_start) from span sp)
  )
  select sp.week_start, count(d.user_id)::integer, count(distinct d.user_id)::integer
  from span sp left join done d on d.week_start = sp.week_start
  group by sp.week_start order by sp.week_start;
end $$;

revoke all on function public.training_by_library(uuid), public.training_people(uuid), public.training_weeks(uuid, integer) from public, anon;
grant execute on function public.training_by_library(uuid), public.training_people(uuid), public.training_weeks(uuid, integer) to authenticated;

commit;
