-- Run once, after 099. An easier schedule (Gaby, Dec 2026, mockups schedule-1..5):
--
--   1. A published shift that's being changed stays on the person's phone, as they last saw it, until the
--      change is published. Before this it disappeared from their shifts in between.
--      schedule_shifts.was keeps what the team last saw; changing_shifts() hands it to the team.
--   2. Removing a shift the team had seen is written down, so the person can be told and the manager can undo.
--   3. Publishing also tells whoever a shift was taken from, not only whoever has it now.
--   4. How many people each position needs (schedule_settings.staff_needs).
--   5. Saved weeks ("A normal week") to start a week from.
--   6. Open shifts: a shift with nobody on it that people in that position can ask for; a manager decides.
--   7. Who hears about removed and open shifts (schedule_audience, next to push_audience).
--
-- Additive, except: 077's shift trigger and 090's publish_schedule are replaced by the same ones plus the lines
-- above, and the rule for deleting shifts closes a gap (the other side could change a published shift, making it
-- a draft, and then delete it). No shift is changed or deleted by running this.
--
-- To undo: undo/100-undo.sql (kept next to the project). It drops what this adds and puts 077's and 090's functions back.
begin;

-- ── 1. What the team last saw ──
alter table public.schedule_shifts add column if not exists was jsonb;

create or replace function public.schedule_shift_edited()
returns trigger language plpgsql set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    new.changed_by := coalesce(me, new.changed_by);
    new.was := null;
    return new;
  end if;
  if (new.user_id, new.position, new.starts_at, new.ends_at, new.note, new.restaurant_id)
     is distinct from (old.user_id, old.position, old.starts_at, old.ends_at, old.note, old.restaurant_id) then
    new.published := false;
    new.updated_at := now();
    new.changed_by := coalesce(me, new.changed_by);
  end if;
  if me is not null and new is distinct from old and not public.can_schedule(new.restaurant_id, new.position) then
    new.published := false;
    new.updated_at := now();
    new.changed_by := me;
  end if;
  -- Never taken from the request: it's always what was published, or what was already being remembered.
  new.was := case
    when new.published then null
    when old.published then jsonb_build_object('user_id', old.user_id, 'position', old.position, 'starts_at', old.starts_at,
      'ends_at', old.ends_at, 'shift_kind', old.shift_kind, 'on_call', old.on_call, 'on_call_status', old.on_call_status)
    else old.was end;
  return new;
end $$;

-- The shifts being changed, as the team last saw them: your own, and everyone's where the team sees the schedule.
create or replace function public.changing_shifts(rid uuid, from_ts timestamptz, to_ts timestamptz)
returns table(id uuid, user_id uuid, "position" text, starts_at timestamptz, ends_at timestamptz, shift_kind text, on_call boolean, on_call_status text)
language sql stable security definer set search_path = '' as $$
  select s.id, (s.was->>'user_id')::uuid, s.was->>'position', (s.was->>'starts_at')::timestamptz, (s.was->>'ends_at')::timestamptz,
    s.was->>'shift_kind', coalesce((s.was->>'on_call')::boolean, false), s.was->>'on_call_status'
  from public.schedule_shifts s
  where s.restaurant_id = rid and not s.published and s.was is not null
    and public.can_read_restaurant(rid)
    and ((s.was->>'user_id')::uuid = (select auth.uid()) or public.team_sees_schedule(rid))
    and (s.was->>'starts_at')::timestamptz >= from_ts and (s.was->>'starts_at')::timestamptz < to_ts
  order by 4;
$$;
revoke all on function public.changing_shifts(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.changing_shifts(uuid, timestamptz, timestamptz) to authenticated;

-- ── 2. Removed shifts ──
-- A shift the team has seen can only be deleted by whoever publishes that side, even while it's being changed.
drop policy if exists "Schedulers remove shifts" on public.schedule_shifts;
create policy "Schedulers remove shifts" on public.schedule_shifts for delete to authenticated
using (public.can_schedule(restaurant_id, position) or (public.can_schedule_any(restaurant_id) and not published and was is null));

create table public.schedule_removals (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  shift_id uuid not null,
  -- As the person last saw it.
  user_id uuid not null references auth.users(id) on delete cascade,
  position text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- The whole row, for undo. Not readable from the app (see the grant below).
  shift jsonb not null,
  removed_by uuid references auth.users(id) on delete set null,
  removed_at timestamptz not null default now()
);
create index schedule_removals_by_person on public.schedule_removals (user_id, starts_at);
create index schedule_removals_by_shift on public.schedule_removals (shift_id);
alter table public.schedule_removals enable row level security;
create policy "People and schedulers read removed shifts" on public.schedule_removals for select to authenticated
using (public.can_read_restaurant(restaurant_id) and (user_id = (select auth.uid()) or public.can_schedule_any(restaurant_id)));
revoke all on public.schedule_removals from public, anon, authenticated;
grant select (id, restaurant_id, shift_id, user_id, position, starts_at, ends_at, removed_by, removed_at) on public.schedule_removals to authenticated;

create or replace function public.schedule_shift_removed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare seen jsonb := coalesce(old.was, to_jsonb(old));
begin
  if (not old.published and old.was is null) or (select auth.uid()) is null or (seen->>'ends_at')::timestamptz <= now() then return null; end if;
  -- A restaurant or an account being deleted takes its shifts along: nothing to tell anyone.
  if not exists (select 1 from public.restaurants r where r.id = old.restaurant_id)
     or not public.is_on_team(old.restaurant_id, (seen->>'user_id')::uuid) then return null; end if;
  insert into public.schedule_removals(restaurant_id, shift_id, user_id, position, starts_at, ends_at, shift, removed_by)
  values (old.restaurant_id, old.id, (seen->>'user_id')::uuid, seen->>'position', (seen->>'starts_at')::timestamptz,
    (seen->>'ends_at')::timestamptz, to_jsonb(old), (select auth.uid()));
  return null;
end $$;
revoke all on function public.schedule_shift_removed() from public, anon, authenticated;
create trigger schedule_shift_removed after delete on public.schedule_shifts
for each row execute function public.schedule_shift_removed();

-- Undo: the shift comes back as it was, published if it was published.
create or replace function public.restore_shift(removal uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.schedule_removals; s public.schedule_shifts;
begin
  select * into r from public.schedule_removals where id = removal for update;
  if r.id is null then raise exception 'That shift is already back.' using errcode = '22023'; end if;
  s := jsonb_populate_record(null::public.schedule_shifts, r.shift);
  if not public.can_schedule(r.restaurant_id, s.position) or not public.can_schedule(r.restaurant_id, r.position) then
    raise exception 'You need Team access, or the schedule chip for this side, to bring it back.' using errcode = '42501';
  end if;
  if not public.is_on_team(r.restaurant_id, r.user_id) or not public.is_on_team(r.restaurant_id, s.user_id) then
    raise exception 'That person isn''t on the team any more.' using errcode = '22023';
  end if;
  insert into public.schedule_shifts(id, restaurant_id, user_id, position, starts_at, ends_at, note, published, created_by, shift_kind, on_call, on_call_status)
  values (s.id, s.restaurant_id, r.user_id, r.position, r.starts_at, r.ends_at, s.note, true, s.created_by, s.shift_kind, s.on_call, s.on_call_status);
  -- It was in the middle of a change: put the change back too, still a draft.
  if not s.published then
    update public.schedule_shifts set user_id = s.user_id, position = s.position, starts_at = s.starts_at, ends_at = s.ends_at, published = false
    where id = s.id;
  end if;
  delete from public.schedule_removals where id = r.id;
end $$;
revoke all on function public.restore_shift(uuid) from public, anon;
grant execute on function public.restore_shift(uuid) to authenticated;

-- ── 3. Publishing: 090's, plus whoever a shift was taken from ──
create or replace function public.publish_schedule(rid uuid, from_ts timestamptz, to_ts timestamptz, side text default 'all')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  touched uuid[];
  before uuid[];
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
  select coalesce(array_agg(distinct (s.was->>'user_id')::uuid), '{}') into before from public.schedule_shifts s
  where s.restaurant_id = rid and not s.published and s.was is not null and s.starts_at >= from_ts and s.starts_at < to_ts
    and public.can_schedule(rid, s.position)
    and (side = 'all' or public.is_kitchen_position(rid, s.position) = (side = 'boh'))
    and public.is_on_team(rid, (s.was->>'user_id')::uuid);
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
  touched := array(select distinct unnest(touched || before || invited));
  insert into public.schedule_publications(restaurant_id, starts_at, ends_at, shift_count, user_ids)
  values (rid, from_ts, to_ts, shifts + trainings, touched) returning id into saved;
  return jsonb_build_object('id', saved, 'shifts', shifts, 'trainings', trainings, 'people', cardinality(touched));
end $$;

-- ── 4. How many people each position needs ──
-- {"5": {"Server": [2, 4]}}: on Fridays, 2 servers in the daytime service and 4 at dinner.
alter table public.schedule_settings add column if not exists staff_needs jsonb
  check (staff_needs is null or jsonb_typeof(staff_needs) = 'object');

-- ── 5. Saved weeks ──
create table public.schedule_saved_weeks (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- [{"user_id", "position", "weekday", "start": "17:00", "minutes": 360, "shift_kind", "on_call"}]
  shifts jsonb not null check (jsonb_typeof(shifts) = 'array' and jsonb_array_length(shifts) between 1 and 600),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index schedule_saved_weeks_name on public.schedule_saved_weeks (restaurant_id, lower(btrim(name)));
alter table public.schedule_saved_weeks enable row level security;
create policy "Schedulers read saved weeks" on public.schedule_saved_weeks for select to authenticated using (public.can_schedule_any(restaurant_id));
create policy "Schedulers save weeks" on public.schedule_saved_weeks for insert to authenticated
with check (public.can_schedule_any(restaurant_id) and created_by = (select auth.uid()));
create policy "Schedulers delete saved weeks" on public.schedule_saved_weeks for delete to authenticated using (public.can_schedule_any(restaurant_id));
revoke all on public.schedule_saved_weeks from public, anon, authenticated;
grant select, insert, delete on public.schedule_saved_weeks to authenticated;

-- ── 6. Open shifts ──
create table public.open_shifts (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  position text not null check (char_length(btrim(position)) between 1 and 40),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'filled')),
  filled_by uuid references auth.users(id) on delete set null,
  decided_by uuid references auth.users(id) on delete set null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '16 hours')
);
create index open_shifts_by_restaurant on public.open_shifts (restaurant_id, starts_at);
create table public.open_shift_asks (
  open_shift_id uuid not null references public.open_shifts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'asked' check (status in ('asked', 'denied')),
  asked_at timestamptz not null default now(),
  primary key (open_shift_id, user_id)
);
alter table public.open_shifts enable row level security;
alter table public.open_shift_asks enable row level security;
-- Read through open_shift_list; the app only adds and deletes open shifts directly.
create policy "Schedulers read open shifts" on public.open_shifts for select to authenticated using (public.can_schedule_any(restaurant_id));
create policy "Schedulers post open shifts" on public.open_shifts for insert to authenticated
with check (public.can_schedule(restaurant_id, position) and status = 'open' and filled_by is null and decided_by is null and created_by = (select auth.uid()));
create policy "Schedulers take back open shifts" on public.open_shifts for delete to authenticated
using (public.can_schedule(restaurant_id, position) and status = 'open');
revoke all on public.open_shifts, public.open_shift_asks from public, anon, authenticated;
grant select, insert, delete on public.open_shifts to authenticated;

-- "I want it" (and changing your mind). Same rules as taking a released shift: your position, free then, no overtime.
create or replace function public.ask_open_shift(open_shift uuid, want boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); o public.open_shifts; tz text;
begin
  select * into o from public.open_shifts where id = open_shift for update;
  if o.id is null or not public.is_on_team(o.restaurant_id, me) then raise exception 'This shift isn''t open any more.' using errcode = '22023'; end if;
  if not want then
    delete from public.open_shift_asks where open_shift_id = o.id and user_id = me and status = 'asked';
    return;
  end if;
  if o.status <> 'open' then raise exception 'Someone else has this shift already.' using errcode = '22023'; end if;
  if o.starts_at <= now() then raise exception 'This shift has already started.' using errcode = '22023'; end if;
  if not public.same_area(o.position, public.person_area(o.restaurant_id, me)) then
    raise exception 'This shift is for a %. Ask your manager if you want to cover it.', btrim(o.position) using errcode = '42501';
  end if;
  if public.busy_then(o.restaurant_id, me, o.starts_at, o.ends_at, '{}') then raise exception 'You already work at that time.' using errcode = '22023'; end if;
  select coalesce((select s.time_zone from public.schedule_settings s where s.restaurant_id = o.restaurant_id), 'America/New_York') into tz;
  if exists (select 1 from public.time_off_requests t where t.restaurant_id = o.restaurant_id and t.user_id = me and t.status = 'approved'
             and (o.starts_at at time zone tz)::date between t.starts_on and t.ends_on) then
    raise exception 'You have time off that day.' using errcode = '22023';
  end if;
  if public.would_overtime(o.restaurant_id, me, o.starts_at, o.ends_at, '{}') then
    raise exception 'This shift would put you in overtime. Talk to your manager.' using errcode = '22023';
  end if;
  insert into public.open_shift_asks(open_shift_id, user_id) values (o.id, me) on conflict do nothing;
end $$;

-- The manager's answer. Yes puts the shift on the schedule, published; no only closes that person's request.
create or replace function public.decide_open_shift(open_shift uuid, person uuid, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.open_shifts;
begin
  select * into o from public.open_shifts where id = open_shift for update;
  if o.id is null or not public.can_schedule(o.restaurant_id, o.position) then
    raise exception 'You need Team access, or the schedule chip for this side, to decide this.' using errcode = '42501';
  end if;
  if o.status <> 'open' then raise exception 'This shift is already taken.' using errcode = '22023'; end if;
  if not exists (select 1 from public.open_shift_asks a where a.open_shift_id = o.id and a.user_id = person and a.status = 'asked') then
    raise exception 'They aren''t asking for this shift any more.' using errcode = '22023';
  end if;
  if not approve then
    update public.open_shift_asks set status = 'denied' where open_shift_id = o.id and user_id = person;
    return;
  end if;
  if o.starts_at <= now() then raise exception 'This shift has already started.' using errcode = '22023'; end if;
  if not public.is_on_team(o.restaurant_id, person) then raise exception 'That person isn''t on the team any more.' using errcode = '22023'; end if;
  if public.busy_then(o.restaurant_id, person, o.starts_at, o.ends_at, '{}') then
    raise exception 'That would double-book %.', public.poster_name(o.restaurant_id, person) using errcode = '22023';
  end if;
  insert into public.schedule_shifts(restaurant_id, user_id, position, starts_at, ends_at, published)
  values (o.restaurant_id, person, o.position, o.starts_at, o.ends_at, true);
  update public.open_shifts set status = 'filled', filled_by = person, decided_by = (select auth.uid()) where id = o.id;
end $$;

-- Open shifts still ahead. A scheduler sees them all with who asked; everyone else sees the ones for their
-- position and only their own answer.
create or replace function public.open_shift_list(rid uuid)
returns table(id uuid, "position" text, starts_at timestamptz, ends_at timestamptz, mine text, asks jsonb)
language sql stable security definer set search_path = '' as $$
  select o.id, o.position, o.starts_at, o.ends_at,
    (select a.status from public.open_shift_asks a where a.open_shift_id = o.id and a.user_id = (select auth.uid())),
    case when public.can_schedule(rid, o.position) then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', public.poster_name(rid, a.user_id),
        'hours', public.hours_after(rid, a.user_id, o.starts_at, o.ends_at, '{}'),
        'overtime', public.would_overtime(rid, a.user_id, o.starts_at, o.ends_at, '{}')) order by a.asked_at)
      from public.open_shift_asks a where a.open_shift_id = o.id and a.status = 'asked'), '[]'::jsonb) else '[]'::jsonb end
  from public.open_shifts o
  where o.restaurant_id = rid and o.status = 'open' and o.starts_at > now() and public.can_read_restaurant(rid)
    and (public.can_schedule_any(rid) or public.same_area(o.position, public.person_area(rid, (select auth.uid()))))
  order by o.starts_at;
$$;
revoke all on function public.ask_open_shift(uuid, boolean), public.decide_open_shift(uuid, uuid, boolean), public.open_shift_list(uuid) from public, anon;
grant execute on function public.ask_open_shift(uuid, boolean), public.decide_open_shift(uuid, uuid, boolean), public.open_shift_list(uuid) to authenticated;

-- ── 7. Who hears about it ──
-- Like push_audience: only the person who did it can announce it, and only to whom it concerns.
create or replace function public.schedule_audience(event text, ref uuid)
returns table(restaurant_name text, user_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); rid uuid; people uuid[]; o public.open_shifts;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if event = 'shift_removed' then
    select r.restaurant_id, array[r.user_id] into rid, people from public.schedule_removals r where r.id = ref and r.removed_by = me;
    if rid is null or not public.can_schedule_any(rid) then raise exception 'Not a shift you removed' using errcode = '42501'; end if;
  elsif event in ('open_shift_posted', 'open_shift_wanted', 'open_shift_decided') then
    select * into o from public.open_shifts where id = ref;
    rid := o.restaurant_id;
    if event = 'open_shift_posted' and o.created_by = me and o.status = 'open' and public.can_schedule(rid, o.position) then
      select coalesce(array_agg(t.user_id), '{}') into people from public.schedule_team(rid) t
      where public.same_area(t.role, o.position) and not public.busy_then(rid, t.user_id, o.starts_at, o.ends_at, '{}')
        and not public.would_overtime(rid, t.user_id, o.starts_at, o.ends_at, '{}');
    elsif event = 'open_shift_wanted' and exists (select 1 from public.open_shift_asks a where a.open_shift_id = ref and a.user_id = me and a.status = 'asked') then
      select array_agg(distinct who) into people from (
        select r.owner_id as who from public.restaurants r where r.id = rid
        union all select m.user_id from public.restaurant_members m where m.restaurant_id = rid
          and ('team' = any(m.access)
               or (case when public.is_kitchen_position(rid, o.position) then 'schedule_boh' else 'schedule_foh' end) = any(m.access))
      ) found;
    elsif event = 'open_shift_decided' and o.status = 'filled' and o.decided_by = me then
      select coalesce(array_agg(a.user_id), '{}') into people from public.open_shift_asks a where a.open_shift_id = ref and a.status = 'asked';
    else
      raise exception 'Not an open shift you can announce' using errcode = '42501';
    end if;
  else
    raise exception 'Unknown event' using errcode = '42501';
  end if;
  return query select r.name, array_remove(people, me) from public.restaurants r where r.id = rid;
end $$;
revoke all on function public.schedule_audience(text, uuid) from public, anon;
grant execute on function public.schedule_audience(text, uuid) to authenticated;

commit;
