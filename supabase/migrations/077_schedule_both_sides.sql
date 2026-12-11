-- Run once, after 076. The schedule, both sides (decided Dec 2026, mockup schedule-sides.html):
--   * Front of house and kitchen can change each other's shifts. Each side still publishes only its own:
--     a change from the other side stays a draft until that side's scheduler (or Team access) publishes it.
--     The other side's published shifts can be changed, not deleted; their drafts can be deleted.
--   * Each shift remembers who last changed it (changed_by), so the screen can say "Changed by Ana".
--   * publish_schedule takes the side on screen ('foh', 'boh' or 'all'), so Team access publishing from
--     the FOH tab doesn't publish the kitchen's half-done week. Called without it, it publishes 'all' as before.
--   * A new phone notification, schedule_side_changed, for "Tell the kitchen" / "Tell the floor".
-- Time off and shift swaps don't change. No shift is changed by running this.
begin;

alter table public.schedule_shifts add column if not exists changed_by uuid;

-- 040's trigger, plus who changed it, plus: a change from someone who doesn't schedule this side is
-- always a draft (they can't publish it, or keep it published by changing only the tag or on-call).
create or replace function public.schedule_shift_edited()
returns trigger language plpgsql set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    new.changed_by := coalesce(me, new.changed_by);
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
  return new;
end $$;
drop trigger if exists schedule_shift_edited on public.schedule_shifts;
create trigger schedule_shift_edited before insert or update on public.schedule_shifts
for each row execute function public.schedule_shift_edited();

-- ── Shifts: any scheduler changes either side; deleting the other side's shift only while it's a draft ──
drop policy if exists "Schedulers add shifts" on public.schedule_shifts;
create policy "Schedulers add shifts" on public.schedule_shifts for insert to authenticated
with check (public.can_schedule_any(restaurant_id) and public.is_on_team(restaurant_id, user_id) and not published);
drop policy if exists "Schedulers change shifts" on public.schedule_shifts;
create policy "Schedulers change shifts" on public.schedule_shifts for update to authenticated
using (public.can_schedule_any(restaurant_id))
with check (public.can_schedule_any(restaurant_id) and public.is_on_team(restaurant_id, user_id)
  and (not published or public.can_schedule(restaurant_id, position)));
drop policy if exists "Schedulers remove shifts" on public.schedule_shifts;
create policy "Schedulers remove shifts" on public.schedule_shifts for delete to authenticated
using (public.can_schedule(restaurant_id, position) or (public.can_schedule_any(restaurant_id) and not published));
drop policy if exists "Team sees the published schedule" on public.schedule_shifts;
create policy "Team sees the published schedule" on public.schedule_shifts for select to authenticated
using (
  public.can_schedule_any(restaurant_id)
  or (published and public.can_read_restaurant(restaurant_id)
      and (user_id = (select auth.uid()) or public.team_sees_schedule(restaurant_id)))
);

-- ── Publishing: 048's, plus the side on screen ──
drop function if exists public.publish_schedule(uuid, timestamptz, timestamptz);
create or replace function public.publish_schedule(rid uuid, from_ts timestamptz, to_ts timestamptz, side text default 'all')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  touched uuid[];
  shifts integer;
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
  insert into public.schedule_publications(restaurant_id, starts_at, ends_at, shift_count, user_ids)
  values (rid, from_ts, to_ts, shifts, touched) returning id into saved;
  return jsonb_build_object('id', saved, 'shifts', shifts, 'people', cardinality(touched));
end $$;

-- ── Phone notifications: 064's push_audience, plus schedule_side_changed ──
create or replace function public.push_audience(event text, ref uuid, target uuid default null)
returns table(restaurant_name text, user_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  rid uuid;
  people uuid[];
  c public.shift_changes;
  job text;
  msg public.chat_messages;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if event = 'preshift_posted' then
    select n.restaurant_id into rid from public.shift_notes n where n.id = ref;
    if rid is null or not public.can_manage(rid, 'preshift') then raise exception 'Not your board' using errcode = '42501'; end if;
    select coalesce(array_agg(r.user_id), '{}') into people from public.shift_note_recipients r where r.shift_note_id = ref;
    if cardinality(people) = 0 then
      select coalesce(array_agg(m.user_id), '{}') into people from public.restaurant_members m where m.restaurant_id = rid;
    end if;
  elsif event = 'study_assigned' then
    rid := ref;
    if not public.can_manage(rid, 'team') then raise exception 'Not your team' using errcode = '42501'; end if;
    if not exists (select 1 from public.restaurant_members m where m.restaurant_id = rid and m.user_id = target) then
      raise exception 'Team member unavailable' using errcode = '42501';
    end if;
    people := array[target];
  elsif event = 'urgent_report' then
    select s.restaurant_id into rid from public.shift_reports s where s.id = ref and s.urgent and (s.submitted_by = me or s.updated_by = me);
    if rid is null then raise exception 'Not an urgent report of yours' using errcode = '42501'; end if;
    select array_agg(distinct who) into people from (
      select r.owner_id as who from public.restaurants r where r.id = rid
      union all select o.owner_id from public.restaurants r join public.organizations o on o.id = r.organization_id where r.id = rid
      union all select m.user_id from public.restaurant_members m where m.restaurant_id = rid and m.access && array['preshift', 'team']::text[]
    ) found;
  elsif event = 'retake_requested' then
    select m.restaurant_id into rid from public.quiz_permissions p join public.menu_items m on m.id = p.menu_item_id
    where p.menu_item_id = ref and p.user_id = me and p.requested;
    if rid is null then raise exception 'No request to announce' using errcode = '42501'; end if;
    select array_agg(distinct who) into people from (
      select r.owner_id as who from public.restaurants r where r.id = rid
      union all select o.owner_id from public.restaurants r join public.organizations o on o.id = r.organization_id where r.id = rid
    ) found;
  elsif event = 'schedule_published' then
    select p.restaurant_id, p.user_ids into rid, people from public.schedule_publications p where p.id = ref and p.published_by = me;
    if rid is null then raise exception 'Not a schedule you published' using errcode = '42501'; end if;
  elsif event = 'schedule_side_changed' then
    -- 077: a draft I made on the other side's schedule ("Tell the kitchen" / "Tell the floor"). The owner,
    -- Team access and whoever schedules that side are told, once, that there's something to publish.
    select s.restaurant_id, s.position into rid, job from public.schedule_shifts s
    where s.id = ref and s.changed_by = me and not s.published;
    if rid is null or not public.can_schedule_any(rid) then raise exception 'Not a change of yours to announce' using errcode = '42501'; end if;
    select array_agg(distinct who) into people from (
      select r.owner_id as who from public.restaurants r where r.id = rid
      union all select m.user_id from public.restaurant_members m where m.restaurant_id = rid
        and ('team' = any(m.access)
             or (case when public.is_kitchen_position(rid, job) then 'schedule_boh' else 'schedule_foh' end) = any(m.access))
    ) found;
  elsif event = 'time_off_requested' then
    select t.restaurant_id into rid from public.time_off_requests t where t.id = ref and t.user_id = me and t.status = 'pending';
    if rid is null then raise exception 'No request to announce' using errcode = '42501'; end if;
    -- The owner, Team access, and whoever schedules this person's side.
    select array_agg(distinct who) into people from (
      select r.owner_id as who from public.restaurants r where r.id = rid
      union all select m.user_id from public.restaurant_members m where m.restaurant_id = rid
        and ('team' = any(m.access)
             or (case when public.is_kitchen_position(rid, public.person_area(rid, me)) then 'schedule_boh' else 'schedule_foh' end) = any(m.access))
    ) found;
  elsif event = 'time_off_decided' then
    select t.restaurant_id, array[t.user_id] into rid, people from public.time_off_requests t where t.id = ref and t.decided_by = me;
    if rid is null then raise exception 'Not a request you decided' using errcode = '42501'; end if;
  elsif event in ('shift_released', 'shift_offered', 'shift_change_pending', 'shift_change_declined', 'shift_change_decided') then
    select * into c from public.shift_changes where id = ref;
    if c.id is null then raise exception 'No shift change to announce' using errcode = '42501'; end if;
    rid := c.restaurant_id;
    if event = 'shift_released' and c.requested_by = me and c.status = 'open' then
      -- Everyone in the shift's position who'd stay under overtime with it.
      select coalesce(array_agg(t.user_id), '{}') into people from public.schedule_team(rid) t
      join public.schedule_shifts s on s.id = c.shift_id
      where public.same_area(t.role, s.position) and t.user_id <> c.requested_by
        and not public.would_overtime(rid, t.user_id, s.starts_at, s.ends_at, '{}');
    elsif event = 'shift_offered' and c.requested_by = me and c.status = 'asked' then
      people := array[c.taker_id];
    elsif event = 'shift_change_pending' and c.taker_id = me and c.status = 'pending' then
      -- The owner, Team access, whoever schedules the shift's side, and the person who asked.
      select array_agg(distinct who) into people from (
        select r.owner_id as who from public.restaurants r where r.id = rid
        union all select m.user_id from public.restaurant_members m where m.restaurant_id = rid
          and ('team' = any(m.access)
               or (case when public.is_kitchen_position(rid, (select s.position from public.schedule_shifts s where s.id = c.shift_id)) then 'schedule_boh' else 'schedule_foh' end) = any(m.access))
        union all select c.requested_by
      ) found;
    elsif event = 'shift_change_declined' and c.taker_id = me and c.status = 'declined' then
      people := array[c.requested_by];
    elsif event = 'shift_change_decided' and c.decided_by = me and c.status in ('approved', 'denied') then
      people := array_remove(array[c.requested_by, c.taker_id], null);
    else
      raise exception 'Not a shift change you can announce' using errcode = '42501';
    end if;
  elsif event = 'sections_posted' then
    -- Tonight's sections were sent from Side work > Tonight > Sections: everyone named in them hears it.
    select f.restaurant_id into rid from public.floor_plans f where f.id = ref and f.posted_at is not null;
    if rid is null or not public.can_manage(rid, 'preshift') then raise exception 'Not your sections' using errcode = '42501'; end if;
    select coalesce(array_agg(distinct u), '{}') into people from (
      select (r->>'server_id')::uuid as u from public.floor_plans f, jsonb_array_elements(f.rows) r
      where f.id = ref and coalesce(r->>'server_id', '') ~ '^[0-9a-f-]{36}$'
      union all
      select (h->>'id')::uuid from public.floor_plans f, jsonb_array_elements(f.rows) r, jsonb_array_elements(coalesce(r->'sa', '[]'::jsonb)) h
      where f.id = ref and coalesce(h->>'id', '') ~ '^[0-9a-f-]{36}$'
    ) named
    where u in (select m.user_id from public.restaurant_members m where m.restaurant_id = rid);
  elsif event = 'sidework_posted' then
    -- Tonight's side work was sent from Side work > Tonight: everyone given a job hears it.
    select s.restaurant_id into rid from public.checklist_shifts s where s.id = ref and s.status <> 'draft';
    if rid is null or not public.can_manage(rid, 'preshift') then raise exception 'Not your side work' using errcode = '42501'; end if;
    select coalesce(array_agg(distinct a.user_id), '{}') into people from public.checklist_assignments a
    where a.shift_id = ref and a.user_id is not null
      and a.user_id in (select m.user_id from public.restaurant_members m where m.restaurant_id = rid);
  elsif event = 'chat_message' then
    -- Team chat (064): a direct message reaches the other person; a notice reaches everyone in that chat.
    -- Ordinary chat messages don't notify (they show as unread).
    select * into msg from public.chat_messages where id = ref and user_id = me;
    if msg.id is null then raise exception 'Not a message of yours' using errcode = '42501'; end if;
    rid := msg.restaurant_id;
    if msg.channel like 'dm:%' then
      people := array_remove(array[split_part(msg.channel, ':', 2)::uuid, split_part(msg.channel, ':', 3)::uuid], me);
    elsif msg.is_notice then
      select coalesce(array_agg(distinct t.uid), '{}') into people from (
        select r.owner_id as uid from public.restaurants r where r.id = rid
        union select m.user_id from public.restaurant_members m where m.restaurant_id = rid
      ) t where public.chat_can_read(rid, msg.channel, t.uid);
    else
      raise exception 'Only notices and direct messages notify' using errcode = '22023';
    end if;
  else
    raise exception 'Unknown event' using errcode = '22023';
  end if;
  return query select (select r.name from public.restaurants r where r.id = rid), coalesce(array_remove(people, me), '{}');
end $$;


revoke all on function public.publish_schedule(uuid, timestamptz, timestamptz, text), public.push_audience(text, uuid, uuid) from public, anon;
grant execute on function public.publish_schedule(uuid, timestamptz, timestamptz, text), public.push_audience(text, uuid, uuid) to authenticated;

commit;
