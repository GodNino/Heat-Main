-- 087: assigned study for the whole team (Gaby, Dec 16).
--   * reading_assignments: Standards and Our story can be assigned too. They have no quiz, so one counts as
--     done once the person opens it (read_at). Asking again clears read_at.
--   * assign_study_many: one call gives dishes, standards and story topics to many people at once. A dish
--     someone already passed on its current quiz is skipped for them, and so is a page they read since it last
--     changed. Returns how many things each person got, so the app notifies only them.
--   * my_readings / mark_reading_read / team_member_readings / remove_reading: the employee's and manager's lists.
--   * team_study_overview: one row per person with something assigned: how many, how many done, how many
--     overdue (in the restaurant's own time zone), and the next due day. Done ones count for 7 days, then drop off.
-- Additive only: nothing existing is dropped or changed.
-- To undo: drop the functions below and the table public.reading_assignments.
begin;

create table if not exists public.reading_assignments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('standard', 'story')),
  ref_id uuid not null,
  note text not null default '' check (char_length(note) <= 200),
  due_on date,
  assigned_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, kind, ref_id)
);
create index if not exists reading_assignments_team on public.reading_assignments (restaurant_id, user_id);
alter table public.reading_assignments enable row level security;
revoke all on public.reading_assignments from anon, authenticated;

-- The page behind a reading, if it still exists: its title and when it last changed.
create or replace function public.reading_page(rid uuid, page_kind text, page uuid)
returns table(title text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.name, s.updated_at from public.sops s where page_kind = 'standard' and s.id = page and s.restaurant_id = rid
  union all
  select t.title, t.updated_at from public.story_topics t where page_kind = 'story' and t.id = page and t.restaurant_id = rid
$$;

-- Passed on the dish's current quiz: the newest attempt after `since` is 80% or better.
create or replace function public.study_passed(learner uuid, mid uuid, since timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select a.total > 0 and a.correct::numeric / a.total >= 0.8
    from public.quiz_attempts a join public.menu_items m on m.id = a.menu_item_id
    where a.user_id = learner and a.menu_item_id = mid and a.menu_updated_at = m.updated_at and a.created_at > since
    order by a.created_at desc, a.id desc limit 1), false)
$$;

create or replace function public.assign_study_many(rid uuid, learner_ids uuid[], mids uuid[] default '{}', sop_ids uuid[] default '{}',
  story_ids uuid[] default '{}', note text default '', due date default null)
returns table(user_id uuid, added integer)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare learner uuid; dishes integer; pages integer;
begin
  if not public.can_manage(rid, 'team') then raise exception 'You do not have access to the team.'; end if;
  mids := coalesce(mids, '{}'); sop_ids := coalesce(sop_ids, '{}'); story_ids := coalesce(story_ids, '{}');
  if coalesce(cardinality(learner_ids), 0) = 0 then raise exception 'Choose at least one person'; end if;
  if cardinality(mids) + cardinality(sop_ids) + cardinality(story_ids) = 0 then raise exception 'Choose something to study'; end if;
  if cardinality(learner_ids) > 300 or cardinality(mids) + cardinality(sop_ids) + cardinality(story_ids) > 500 then raise exception 'Too many at once'; end if;
  if char_length(coalesce(note, '')) > 200 then raise exception 'The note is too long'; end if;
  if exists (select 1 from unnest(mids) w(id) where not exists (select 1 from public.menu_items m where m.id = w.id and m.restaurant_id = rid))
    or exists (select 1 from unnest(sop_ids) w(id) where not exists (select 1 from public.sops s where s.id = w.id and s.restaurant_id = rid))
    or exists (select 1 from unnest(story_ids) w(id) where not exists (select 1 from public.story_topics t where t.id = w.id and t.restaurant_id = rid)) then
    raise exception 'Everything assigned must belong to this restaurant';
  end if;
  for learner in select distinct x from unnest(learner_ids) x loop
    if not exists (select 1 from public.restaurant_members rm where rm.restaurant_id = rid and rm.user_id = learner)
      and not exists (select 1 from public.restaurants r where r.id = rid and r.owner_id = learner) then
      raise exception 'Team member unavailable';
    end if;
    with given as (
      insert into public.assignments (restaurant_id, user_id, menu_item_id, note, due_on, assigned_by)
      select rid, learner, w.id, coalesce(assign_study_many.note, ''), due, auth.uid()
      from (select distinct unnest(mids) as id) w
      where not public.study_passed(learner, w.id, '-infinity')
      on conflict (user_id, menu_item_id) do update set note = excluded.note, due_on = excluded.due_on, assigned_by = excluded.assigned_by
      returning 1)
    select count(*) into dishes from given;
    with wanted as (
      select 'standard'::text as kind, id from (select distinct unnest(sop_ids) as id) s
      union all select 'story', id from (select distinct unnest(story_ids) as id) t
    ), given as (
      insert into public.reading_assignments (restaurant_id, user_id, kind, ref_id, note, due_on, assigned_by)
      select rid, learner, w.kind, w.id, coalesce(assign_study_many.note, ''), due, auth.uid()
      from wanted w
      -- Already read since the page last changed: nothing to ask.
      where not exists (select 1 from public.reading_assignments r, public.reading_page(rid, w.kind, w.id) p
        where r.user_id = learner and r.kind = w.kind and r.ref_id = w.id and r.read_at is not null and r.read_at >= p.updated_at)
      on conflict (user_id, kind, ref_id) do update set note = excluded.note, due_on = excluded.due_on, assigned_by = excluded.assigned_by,
        created_at = now(), read_at = null
      returning 1)
    select count(*) into pages from given;
    user_id := learner; added := dishes + pages;
    return next;
  end loop;
end $$;

create or replace function public.my_readings(rid uuid)
returns table(id uuid, kind text, ref_id uuid, title text, note text, due_on date, created_at timestamptz, read_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_read_restaurant(rid) then return; end if;
  return query select r.id, r.kind, r.ref_id, p.title, r.note, r.due_on, r.created_at, r.read_at
  from public.reading_assignments r cross join lateral public.reading_page(rid, r.kind, r.ref_id) p
  where r.restaurant_id = rid and r.user_id = (select auth.uid())
  order by r.due_on nulls last, r.created_at, r.id;
end $$;

-- Opening a standard or story topic that was assigned marks it read.
create or replace function public.mark_reading_read(rid uuid, page_kind text, page uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.reading_assignments r set read_at = now()
  where r.restaurant_id = rid and r.user_id = (select auth.uid()) and r.kind = page_kind and r.ref_id = page and r.read_at is null;
end $$;

create or replace function public.team_member_readings(rid uuid, learner_id uuid)
returns table(id uuid, kind text, ref_id uuid, title text, note text, due_on date, created_at timestamptz, read_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'team') then raise exception 'You do not have access to the team.'; end if;
  return query select r.id, r.kind, r.ref_id, p.title, r.note, r.due_on, r.created_at, r.read_at
  from public.reading_assignments r cross join lateral public.reading_page(rid, r.kind, r.ref_id) p
  where r.restaurant_id = rid and r.user_id = learner_id
  order by r.due_on nulls last, r.created_at, r.id;
end $$;

create or replace function public.remove_reading(reading_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage((select r.restaurant_id from public.reading_assignments r where r.id = reading_id), 'team') then
    raise exception 'You do not have access to the team.';
  end if;
  delete from public.reading_assignments where id = reading_id;
end $$;

create or replace function public.team_study_overview(rid uuid)
returns table(user_id uuid, name text, role text, total integer, done integer, overdue integer, next_due date)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare today date;
begin
  if not public.can_manage(rid, 'team') then raise exception 'You do not have access to the team.'; end if;
  select (now() at time zone coalesce((select s.time_zone from public.schedule_settings s where s.restaurant_id = rid), 'America/New_York'))::date into today;
  return query
  with items as (
    select a.user_id as uid, a.due_on, att.passed_at
    from public.assignments a
    join public.menu_items m on m.id = a.menu_item_id and m.restaurant_id = rid
    left join lateral (
      select case when t.total > 0 and t.correct::numeric / t.total >= 0.8 then t.created_at end as passed_at
      from public.quiz_attempts t
      where t.user_id = a.user_id and t.menu_item_id = a.menu_item_id and t.menu_updated_at = m.updated_at and t.created_at > a.created_at
      order by t.created_at desc, t.id desc limit 1) att on true
    where a.restaurant_id = rid
    union all
    select r.user_id, r.due_on, r.read_at
    from public.reading_assignments r
    where r.restaurant_id = rid and exists (select 1 from public.reading_page(rid, r.kind, r.ref_id))
  ), recent as (
    select * from items where passed_at is null or passed_at > now() - interval '7 days'
  )
  select rc.uid,
    coalesce(nullif(trim(max(p.display_name)), ''), nullif(trim(max(u.raw_user_meta_data->>'display_name')), ''), max(u.email)::text, rc.uid::text),
    coalesce(max(p.role), ''),
    count(*)::integer, count(rc.passed_at)::integer,
    (count(*) filter (where rc.passed_at is null and rc.due_on < today))::integer,
    min(rc.due_on) filter (where rc.passed_at is null)
  from recent rc
  join auth.users u on u.id = rc.uid
  left join public.member_profiles p on p.restaurant_id = rid and p.user_id = rc.uid
  where exists (select 1 from public.restaurant_members rm where rm.restaurant_id = rid and rm.user_id = rc.uid)
     or exists (select 1 from public.restaurants r where r.id = rid and r.owner_id = rc.uid)
  group by rc.uid
  order by 6 desc, (count(rc.passed_at)::numeric / count(*)), 2;
end $$;

revoke all on function public.reading_page(uuid, text, uuid), public.study_passed(uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.assign_study_many(uuid, uuid[], uuid[], uuid[], uuid[], text, date), public.my_readings(uuid),
  public.mark_reading_read(uuid, text, uuid), public.team_member_readings(uuid, uuid), public.remove_reading(uuid), public.team_study_overview(uuid)
  from public, anon, authenticated;
grant execute on function public.assign_study_many(uuid, uuid[], uuid[], uuid[], uuid[], text, date), public.my_readings(uuid),
  public.mark_reading_read(uuid, text, uuid), public.team_member_readings(uuid, uuid), public.remove_reading(uuid), public.team_study_overview(uuid)
  to authenticated;
commit;
