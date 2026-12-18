-- Run once, after 089. A training for the whole team (or a group) on the schedule (Diego, Dec 2026).
--
--   * Whoever builds the schedule adds it from Build the week: what it is, the day, start and end, where,
--     a note, and who goes (everyone, front of house, the kitchen, some positions or some people).
--   * It is a draft until the next Publish, like a shift. Publishing tells everyone invited.
--   * The hours are paid: they count toward each person's week and overtime. Where the training falls
--     inside one of their own shifts, that hour is counted once.
--   * Nobody has to confirm. Everyone invited sees it in My shifts.
-- Additive: two new tables, plus new versions of publish_schedule (077) and scheduled_hours (047).
-- To undo: drop the two tables and run 077's publish_schedule and 047's scheduled_hours again.
begin;

create table public.schedule_trainings (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  place text not null default '' check (char_length(place) <= 60),
  note text not null default '' check (char_length(note) <= 300),
  -- Who it was meant for, so the sheet opens the same way: everyone, foh, boh, positions or people.
  audience text not null default 'everyone' check (audience in ('everyone', 'foh', 'boh', 'positions', 'people')),
  positions text[] not null default '{}',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  published boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours')
);
create index schedule_trainings_by_restaurant on public.schedule_trainings (restaurant_id, starts_at);

create table public.schedule_training_people (
  training_id uuid not null references public.schedule_trainings(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (training_id, user_id)
);
create index schedule_training_people_by_person on public.schedule_training_people (user_id);

-- Read without going through RLS, so the two tables' policies don't call each other forever.
create or replace function public.training_restaurant(tid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select t.restaurant_id from public.schedule_trainings t where t.id = tid;
$$;
create or replace function public.invited_to_training(tid uuid, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.schedule_training_people p where p.training_id = tid and p.user_id = uid);
$$;
create or replace function public.training_published(tid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select t.published from public.schedule_trainings t where t.id = tid), false);
$$;
revoke all on function public.training_restaurant(uuid), public.invited_to_training(uuid, uuid), public.training_published(uuid) from public, anon;
grant execute on function public.training_restaurant(uuid), public.invited_to_training(uuid, uuid), public.training_published(uuid) to authenticated;

alter table public.schedule_trainings enable row level security;
-- Schedulers see every training; the team sees published ones they're in (or all, when the team sees everyone's shifts).
create policy "Team sees published trainings" on public.schedule_trainings for select to authenticated
using (
  public.can_schedule_any(restaurant_id)
  or (published and public.can_read_restaurant(restaurant_id)
      and (public.invited_to_training(id, (select auth.uid())) or public.team_sees_schedule(restaurant_id)))
);
create policy "Schedulers add trainings" on public.schedule_trainings for insert to authenticated
with check (public.can_schedule_any(restaurant_id) and not published);
create policy "Schedulers change trainings" on public.schedule_trainings for update to authenticated
using (public.can_schedule_any(restaurant_id)) with check (public.can_schedule_any(restaurant_id));
create policy "Schedulers remove trainings" on public.schedule_trainings for delete to authenticated
using (public.can_schedule_any(restaurant_id));
revoke all on public.schedule_trainings from public, anon, authenticated;
grant select, insert, update, delete on public.schedule_trainings to authenticated;

alter table public.schedule_training_people enable row level security;
create policy "Team sees who goes" on public.schedule_training_people for select to authenticated
using (
  public.can_schedule_any(public.training_restaurant(training_id))
  or (public.training_published(training_id) and public.can_read_restaurant(public.training_restaurant(training_id))
      and (user_id = (select auth.uid()) or public.team_sees_schedule(public.training_restaurant(training_id))))
);
create policy "Schedulers invite" on public.schedule_training_people for insert to authenticated
with check (public.can_schedule_any(public.training_restaurant(training_id)) and public.is_on_team(public.training_restaurant(training_id), user_id));
create policy "Schedulers uninvite" on public.schedule_training_people for delete to authenticated
using (public.can_schedule_any(public.training_restaurant(training_id)));
revoke all on public.schedule_training_people from public, anon, authenticated;
grant select, insert, delete on public.schedule_training_people to authenticated;

-- A change to a published training makes it a draft again, until the next publish (like a shift).
create or replace function public.schedule_training_edited()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.title, new.place, new.note, new.starts_at, new.ends_at, new.restaurant_id)
     is distinct from (old.title, old.place, old.note, old.starts_at, old.ends_at, old.restaurant_id) then
    new.published := false;
    new.updated_at := now();
  end if;
  return new;
end $$;
create trigger schedule_training_edited before update on public.schedule_trainings
for each row execute function public.schedule_training_edited();

create or replace function public.schedule_training_people_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.schedule_trainings set published = false, updated_at = now()
  where id = coalesce(new.training_id, old.training_id) and published;
  return null;
end $$;
create trigger schedule_training_people_changed after insert or delete on public.schedule_training_people
for each row execute function public.schedule_training_people_changed();

-- ── Publishing: 077's, plus the trainings that start in the window, and everyone invited to them ──
create or replace function public.publish_schedule(rid uuid, from_ts timestamptz, to_ts timestamptz, side text default 'all')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  touched uuid[];
  invited uuid[];
  shifts integer;
  trainings integer;
  saved uuid;
begin
  if not public.can_schedule_any(rid) then
    raise exception 'You need Team access to publish the schedule.' using errcode = '42501';
  end if;
  if to_ts <= from_ts or to_ts - from_ts > interval '15 days' then
    raise exception 'Publish one or two weeks at a time.' using errcode = '22023';
  end if;
  if coalesce(side, '') not in ('all', 'foh', 'boh') then
    raise exception 'Publish FOH, BOH or everyone.' using errcode = '22023';
  end if;
  with done as (
    update public.schedule_shifts set published = true
    where restaurant_id = rid and not published and starts_at >= from_ts and starts_at < to_ts
      and public.can_schedule(rid, position)
      and (side = 'all' or public.is_kitchen_position(rid, position) = (side = 'boh'))
    returning user_id
  )
  select coalesce(array_agg(distinct user_id), '{}'), count(*) into touched, shifts from done;
  with done as (
    update public.schedule_trainings set published = true
    where restaurant_id = rid and not published and starts_at >= from_ts and starts_at < to_ts
    returning id
  ), people as (
    select distinct p.user_id from public.schedule_training_people p join done d on d.id = p.training_id
  )
  select (select count(*) from done), coalesce((select array_agg(user_id) from people), '{}') into trainings, invited;
  touched := array(select distinct unnest(touched || invited));
  insert into public.schedule_publications(restaurant_id, starts_at, ends_at, shift_count, user_ids)
  values (rid, from_ts, to_ts, shifts + trainings, touched) returning id into saved;
  return jsonb_build_object('id', saved, 'shifts', shifts, 'trainings', trainings, 'people', cardinality(touched));
end $$;

-- ── Hours: 047's, plus the trainings this person is in. Time already inside one of their own shifts
-- counts once. Shift changes and overtime warnings see training hours through this. ──
create or replace function public.scheduled_hours(rid uuid, uid uuid, at timestamptz, leaving uuid[], whole_week boolean)
returns numeric language plpgsql stable security definer set search_path = '' as $$
declare tz text; ws integer; local_day date; first_day date; span integer; from_ts timestamptz; to_ts timestamptz; total numeric; extra numeric;
begin
  select coalesce(s.time_zone, 'America/New_York'), coalesce(s.week_start, 1) into tz, ws
  from (select 1) one left join public.schedule_settings s on s.restaurant_id = rid;
  begin
    local_day := (at at time zone tz)::date;
  exception when others then
    tz := 'America/New_York';
    local_day := (at at time zone tz)::date;
  end;
  if whole_week then
    first_day := local_day - ((extract(dow from local_day)::integer - ws + 7) % 7);
    span := 7;
  else
    first_day := local_day;
    span := 1;
  end if;
  from_ts := first_day::timestamp at time zone tz;
  to_ts := (first_day + span)::timestamp at time zone tz;
  select coalesce(sum(extract(epoch from (s.ends_at - s.starts_at)) / 3600), 0) into total
  from public.schedule_shifts s
  where s.restaurant_id = rid and s.user_id = uid and s.starts_at >= from_ts and s.starts_at < to_ts
    and not (s.id = any(coalesce(leaving, '{}')));
  select coalesce(sum(greatest(0,
           extract(epoch from (t.ends_at - t.starts_at))
           - coalesce((select sum(extract(epoch from (least(t.ends_at, s.ends_at) - greatest(t.starts_at, s.starts_at))))
                       from public.schedule_shifts s
                       where s.restaurant_id = rid and s.user_id = uid and s.starts_at < t.ends_at and s.ends_at > t.starts_at
                         and not (s.id = any(coalesce(leaving, '{}')))), 0)
         )) / 3600, 0) into extra
  from public.schedule_trainings t
  join public.schedule_training_people p on p.training_id = t.id and p.user_id = uid
  where t.restaurant_id = rid and t.starts_at >= from_ts and t.starts_at < to_ts;
  return round(total + extra, 2);
end $$;

commit;
