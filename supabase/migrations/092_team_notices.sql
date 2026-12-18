-- Run once, after 091. An important notice on everyone's dashboard (Diego, Dec 2026; mockup docs/mockups/aviso-importante.html).
--
--   * The owner, or any manager (anyone with a manager access, the same people who send chat notices), posts a notice: a title, a message and, if it has one, a day and time
--     (for example "Christmas party", Dec 1, 1 PM). Up to 3 at a time. It goes to the whole team.
--   * It shows at the top of every dashboard until the day after its date (or 7 days, without one).
--   * Each person taps Got it and it leaves their dashboard. The manager sees how many have seen it.
--   * Posting can also reach phones (push_audience: team_notice).
-- Additive: two new tables, a helper, and a new version of 077's push_audience (one more event).
-- To undo: drop the two tables and the helper, then run 077's push_audience again.
begin;

create table public.team_notices (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null default '' check (char_length(body) <= 600),
  event_at timestamptz,
  -- When it leaves the dashboards. The app sets it: the start of the day after event_at, or 7 days on.
  expires_at timestamptz not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at > created_at and expires_at <= created_at + interval '400 days')
);
create index team_notices_by_restaurant on public.team_notices (restaurant_id, expires_at);
alter table public.team_notices enable row level security;
create policy "The team reads notices" on public.team_notices for select to authenticated
using (public.can_read_restaurant(restaurant_id));
create policy "Managers post notices" on public.team_notices for insert to authenticated
with check (public.chat_is_manager(restaurant_id, (select auth.uid())) and created_by = (select auth.uid()));
create policy "Managers change notices" on public.team_notices for update to authenticated
using (public.chat_is_manager(restaurant_id, (select auth.uid()))) with check (public.chat_is_manager(restaurant_id, (select auth.uid())));
create policy "Managers remove notices" on public.team_notices for delete to authenticated
using (public.chat_is_manager(restaurant_id, (select auth.uid())));
revoke all on public.team_notices from public, anon, authenticated;
grant select, insert, delete on public.team_notices to authenticated;
grant update (title, body, event_at, expires_at, updated_at) on public.team_notices to authenticated;

-- Up to 3 showing at a time, so the dashboard stays readable.
create or replace function public.team_notice_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.team_notices n where n.restaurant_id = new.restaurant_id and n.expires_at > now()) >= 3 then
    raise exception 'There are already 3 notices up. Remove one first.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger team_notice_limit before insert on public.team_notices for each row execute function public.team_notice_limit();

-- Who tapped Got it.
create table public.team_notice_seen (
  notice_id uuid not null references public.team_notices(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (notice_id, user_id)
);
-- Read without RLS, so the two tables' policies stay simple.
create or replace function public.team_notice_restaurant(nid uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select n.restaurant_id from public.team_notices n where n.id = nid;
$$;
revoke all on function public.team_notice_restaurant(uuid), public.team_notice_limit() from public, anon;
grant execute on function public.team_notice_restaurant(uuid) to authenticated;
alter table public.team_notice_seen enable row level security;
create policy "People mark a notice seen" on public.team_notice_seen for insert to authenticated
with check (user_id = (select auth.uid()) and public.can_read_restaurant(public.team_notice_restaurant(notice_id)));
create policy "People and managers read who saw" on public.team_notice_seen for select to authenticated
using (user_id = (select auth.uid()) or public.chat_is_manager(public.team_notice_restaurant(notice_id), (select auth.uid())));
revoke all on public.team_notice_seen from public, anon, authenticated;
grant select, insert on public.team_notice_seen to authenticated;

-- ── Phone notifications: 077's push_audience, plus team_notice ──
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
  elsif event = 'team_notice' then
    -- An important notice on everyone's dashboard (092): any manager tells the whole team.
    select n.restaurant_id into rid from public.team_notices n where n.id = ref and n.expires_at > now();
    if rid is null or not public.chat_is_manager(rid, me) then raise exception 'Not a notice you can announce' using errcode = '42501'; end if;
    select coalesce(array_agg(distinct t.uid), '{}') into people from (
      select r.owner_id as uid from public.restaurants r where r.id = rid
      union select m.user_id from public.restaurant_members m where m.restaurant_id = rid
    ) t;
  else
    raise exception 'Unknown event' using errcode = '22023';
  end if;
  return query select (select r.name from public.restaurants r where r.id = rid), coalesce(array_remove(people, me), '{}');
end $$;

revoke all on function public.push_audience(text, uuid, uuid) from public, anon;
grant execute on function public.push_audience(text, uuid, uuid) to authenticated;

commit;
