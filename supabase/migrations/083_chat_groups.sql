-- Run once, after 082. Chat groups that managers control (Gaby, 2026-12-16).
--   * Every group chat is now a row in chat_groups. A manager (the owner, or anyone with a manager access) can
--     make one, rename it, add or remove people, and delete it. Employees chat in the groups they're in.
--   * Every restaurant starts with three: Managers, FOH and BOH. They keep their old messages and can be edited
--     or deleted like any other group. New hires still join them on their own by position (a front-of-house
--     hire joins FOH, a kitchen hire BOH, a manager access joins Managers); a manager can take anyone out.
--     Groups a manager makes have only the people picked.
--   * Managers can open every group, even one they're not in.
--   * Servers, S.A. & runners and Bar stop being chats. Their messages are no longer shown and are unpinned, so
--     the daily cleanup deletes them within 30 days (until then, undo/083-undo.sql brings the chats back).
--   * Files (074) shared with Bar / BOH / FOH keep going by position, as before: editing a chat group never
--     changes who sees a file.
-- Undo: undo/083-undo.sql next to heat-main. Safe to run twice.
begin;

-- ── Who is on which side of the house, by position (the rules chats used until now). Files use it. ──
create or replace function public.team_side(rid uuid, side text, uid uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare job text; kitchen boolean;
begin
  if uid is null or rid is null or not public.chat_is_member(rid, uid) then return false; end if;
  if side = 'managers' then return public.chat_is_manager(rid, uid); end if;
  if side not in ('foh', 'boh', 'servers', 'sa', 'bar') then return false; end if;
  if public.chat_is_manager(rid, uid) then return true; end if;
  job := public.person_area(rid, uid);
  kitchen := public.is_kitchen_position(rid, job);
  return case side
    when 'foh' then not kitchen
    when 'boh' then kitchen
    when 'servers' then not kitchen and public.chat_side_role(rid, job) = 'server'
    when 'sa' then not kitchen and public.chat_side_role(rid, job) = 'sa'
    when 'bar' then not kitchen and lower(job) ~ 'bar'
    else false end;
end $$;

create or replace function public.files_reach(rid uuid, share text[])
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or not public.chat_is_member(rid, me) then return false; end if;
  if public.chat_is_manager(rid, me) then return true; end if;
  return ('all' = any(coalesce(share, '{}')))
      or ('bar' = any(coalesce(share, '{}')) and public.team_side(rid, 'bar', me))
      or ('boh' = any(coalesce(share, '{}')) and public.team_side(rid, 'boh', me))
      or ('foh' = any(coalesce(share, '{}')) and public.team_side(rid, 'foh', me));
end $$;

-- ── The groups ──
create table if not exists public.chat_groups (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  -- 'managers', 'foh', 'boh' for the three every restaurant starts with (their old messages), else 'g:<id>'.
  channel text not null check (channel ~ '^(managers|foh|boh|g:[0-9a-f-]{36})$'),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- New hires on this side join on their own (the three starting groups only).
  auto_side text check (auto_side in ('managers', 'foh', 'boh')),
  members uuid[] not null default '{}',
  -- People a manager took out of an auto_side group.
  removed uuid[] not null default '{}',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, channel)
);

create or replace function public.chat_in_group(g public.chat_groups, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select uid = any(g.members)
      or (g.auto_side is not null and not (uid = any(g.removed)) and public.team_side(g.restaurant_id, g.auto_side, uid));
$$;

-- Who reads a chat: the two people of a direct message; in a group, its people, and every manager.
create or replace function public.chat_can_read(rid uuid, channel text, uid uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare g public.chat_groups;
begin
  if uid is null or rid is null or not public.chat_is_member(rid, uid) then return false; end if;
  if channel ~ '^dm:[0-9a-f-]{36}:[0-9a-f-]{36}$' then
    return (split_part(channel, ':', 2)::uuid = uid or split_part(channel, ':', 3)::uuid = uid)
      and public.chat_is_member(rid, split_part(channel, ':', 2)::uuid) and public.chat_is_member(rid, split_part(channel, ':', 3)::uuid);
  end if;
  select * into g from public.chat_groups c where c.restaurant_id = rid and c.channel = chat_can_read.channel;
  if g.id is null then return false; end if;
  return public.chat_is_manager(rid, uid) or public.chat_in_group(g, uid);
end $$;

alter table public.chat_groups enable row level security;
drop policy if exists "People see the groups they can read" on public.chat_groups;
create policy "People see the groups they can read" on public.chat_groups for select to authenticated
using (public.chat_can_read(restaurant_id, channel, (select auth.uid())));
revoke all on public.chat_groups from public, anon, authenticated;
grant select on public.chat_groups to authenticated;

-- Every restaurant starts with Managers, FOH and BOH; a new restaurant gets them too.
insert into public.chat_groups (restaurant_id, channel, name, auto_side)
select r.id, s.channel, s.name, s.channel from public.restaurants r
cross join (values ('managers', 'Managers'), ('foh', 'FOH'), ('boh', 'BOH')) s(channel, name)
on conflict (restaurant_id, channel) do nothing;

create or replace function public.chat_starting_groups() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.chat_groups (restaurant_id, channel, name, auto_side)
  values (new.id, 'managers', 'Managers', 'managers'), (new.id, 'foh', 'FOH', 'foh'), (new.id, 'boh', 'BOH', 'boh')
  on conflict (restaurant_id, channel) do nothing;
  return new;
end $$;
drop trigger if exists chat_starting_groups on public.restaurants;
create trigger chat_starting_groups after insert on public.restaurants for each row execute function public.chat_starting_groups();

-- Messages may now be in a manager-made group ('g:<id>'). The old names stay allowed so old rows still fit.
do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.chat_messages'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%channel%dm:%' loop
    execute format('alter table public.chat_messages drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.chat_messages add constraint chat_messages_channel_check
  check (channel ~ '^(foh|boh|servers|sa|bar|managers|g:[0-9a-f-]{36}|dm:[0-9a-f-]{36}:[0-9a-f-]{36})$');

-- Servers, S.A. & runners and Bar are no longer chats: nobody can read them (no group row), and unpinned they
-- go in the daily cleanup within 30 days.
update public.chat_messages set pinned = false where channel in ('servers', 'sa', 'bar') and pinned;

-- Photos and voice notes of the new groups.
create or replace function public.chat_media_ok(object_name text, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select object_name ~ '^[0-9a-f-]{36}/(foh|boh|managers|g:[0-9a-f-]{36}|dm:[0-9a-f-]{36}:[0-9a-f-]{36})/[^/]+$'
     and public.chat_can_read(split_part(object_name, '/', 1)::uuid, split_part(object_name, '/', 2), uid);
$$;

-- The chats someone is in: the groups they can read and their direct messages.
create or replace function public.chat_overview(rid uuid)
returns table(channel text, last_at timestamptz, last_user uuid, last_kind text, last_body text, unread integer)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not public.chat_is_member(rid, me) then raise exception 'You do not have access to this restaurant.' using errcode = '42501'; end if;
  return query
  with chats as (
    select g.channel as ch from public.chat_groups g where g.restaurant_id = rid and public.chat_can_read(rid, g.channel, me)
    union
    select distinct c.channel from public.chat_messages c
    where c.restaurant_id = rid and c.channel like 'dm:%' and c.channel like '%' || me::text || '%'
      and c.created_at > now() - interval '30 days' and public.chat_can_read(rid, c.channel, me)
  )
  select ch.ch,
    l.created_at, l.user_id, l.kind, left(l.body, 140),
    (select count(*)::integer from public.chat_messages u
      where u.restaurant_id = rid and u.channel = ch.ch and u.user_id <> me and u.created_at > now() - interval '30 days'
        and u.created_at > coalesce((select r.last_read_at from public.chat_reads r where r.restaurant_id = rid and r.user_id = me and r.channel = ch.ch), '-infinity'))
  from chats ch
  left join lateral (select * from public.chat_messages m where m.restaurant_id = rid and m.channel = ch.ch
    and (m.pinned or m.created_at > now() - interval '30 days') order by m.created_at desc limit 1) l on true;
end $$;

-- ── What managers do with groups ──
create or replace function public.chat_group_manager(rid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.chat_is_manager(rid, (select auth.uid())) and not public.is_anonymous();
$$;

-- The whole team, and whether each person is in the group (for the group editor). No group: nobody yet.
create or replace function public.chat_group_people(rid uuid, gid uuid default null)
returns table(user_id uuid, in_group boolean, is_manager boolean, kitchen boolean)
language plpgsql stable security definer set search_path = '' as $$
declare g public.chat_groups;
begin
  if not public.chat_group_manager(rid) then raise exception 'Only a manager can change groups.' using errcode = '42501'; end if;
  if gid is not null then
    select * into g from public.chat_groups c where c.id = gid and c.restaurant_id = rid;
    if g.id is null then raise exception 'That group is gone.' using errcode = 'P0002'; end if;
  end if;
  return query
  select t.uid, coalesce(g.id is not null and public.chat_in_group(g, t.uid), false), public.chat_is_manager(rid, t.uid),
         public.is_kitchen_position(rid, public.person_area(rid, t.uid))
  from (select r.owner_id as uid from public.restaurants r where r.id = rid
        union select m.user_id from public.restaurant_members m where m.restaurant_id = rid) t
  where t.uid is not null;
end $$;

-- Makes a group (gid null) or saves one: its name and exactly who's in it. Returns the group's chat.
create or replace function public.chat_group_save(rid uuid, gid uuid, group_name text, people uuid[])
returns text language plpgsql security definer set search_path = '' as $$
declare
  g public.chat_groups;
  clean text := btrim(coalesce(group_name, ''));
  team uuid[];
  wanted uuid[];
  new_id uuid := gen_random_uuid();
begin
  if not public.chat_group_manager(rid) then raise exception 'Only a manager can change groups.' using errcode = '42501'; end if;
  if char_length(clean) = 0 then raise exception 'Give the group a name.' using errcode = '22023'; end if;
  if char_length(clean) > 40 then raise exception 'Keep the name under 40 letters.' using errcode = '22023'; end if;
  if exists (select 1 from public.chat_groups c where c.restaurant_id = rid and lower(btrim(c.name)) = lower(clean) and c.id is distinct from gid) then
    raise exception 'There is already a group with that name.' using errcode = '23505';
  end if;
  select coalesce(array_agg(t.uid), '{}') into team from (
    select r.owner_id as uid from public.restaurants r where r.id = rid
    union select m.user_id from public.restaurant_members m where m.restaurant_id = rid) t where t.uid is not null;
  select coalesce(array_agg(distinct p), '{}') into wanted from unnest(coalesce(people, '{}')) p where p = any(team);
  if gid is null then
    insert into public.chat_groups (id, restaurant_id, channel, name, members, created_by)
    values (new_id, rid, 'g:' || new_id::text, clean, wanted, (select auth.uid()))
    returning * into g;
    return g.channel;
  end if;
  select * into g from public.chat_groups c where c.id = gid and c.restaurant_id = rid for update;
  if g.id is null then raise exception 'That group is gone.' using errcode = 'P0002'; end if;
  if g.auto_side is null then
    update public.chat_groups set name = clean, members = wanted, updated_at = now() where id = g.id;
  else
    -- People who'd join on their own are kept in by not being "removed"; anyone else picked is a member.
    update public.chat_groups set name = clean, updated_at = now(),
      members = coalesce((select array_agg(p) from unnest(wanted) p where not public.team_side(rid, g.auto_side, p)), '{}'),
      removed = coalesce((select array_agg(p) from unnest(team) p where public.team_side(rid, g.auto_side, p) and not (p = any(wanted))), '{}')
    where id = g.id;
  end if;
  return g.channel;
end $$;

-- Deletes a group with its messages and read marks, for everyone. Their files go in the daily cleanup.
create or replace function public.chat_group_delete(rid uuid, gid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.chat_groups;
begin
  if not public.chat_group_manager(rid) then raise exception 'Only a manager can delete groups.' using errcode = '42501'; end if;
  select * into g from public.chat_groups c where c.id = gid and c.restaurant_id = rid;
  if g.id is null then return; end if;
  delete from public.chat_messages m where m.restaurant_id = rid and m.channel = g.channel;
  delete from public.chat_reads r where r.restaurant_id = rid and r.channel = g.channel;
  delete from public.chat_groups c where c.id = g.id;
end $$;

revoke all on function public.team_side(uuid, text, uuid), public.chat_in_group(public.chat_groups, uuid), public.chat_starting_groups(),
  public.chat_group_manager(uuid), public.chat_group_people(uuid, uuid), public.chat_group_save(uuid, uuid, text, uuid[]),
  public.chat_group_delete(uuid, uuid) from public, anon;
grant execute on function public.team_side(uuid, text, uuid), public.chat_in_group(public.chat_groups, uuid),
  public.chat_group_manager(uuid), public.chat_group_people(uuid, uuid), public.chat_group_save(uuid, uuid, text, uuid[]),
  public.chat_group_delete(uuid, uuid) to authenticated;
revoke all on function public.chat_starting_groups() from authenticated;

commit;
