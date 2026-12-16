-- 085: deleting a direct message conversation deletes it only for the person who deletes it (Gaby, Dec 16).
-- Before, "Delete conversation" erased every message for both people. Now each person keeps a "cleared at" time
-- with their read marks; their chat list and their copy of the conversation only show messages after it. The other
-- person keeps everything. If either one writes again, the conversation comes back with only the new messages.
-- Messages still go after 30 days for everyone (064). Single-message delete and group chats don't change.
-- To undo: drop the cleared_at column and re-run chat_overview from 083.

alter table public.chat_reads add column if not exists cleared_at timestamptz;

-- The chats someone is in (083), minus direct messages they deleted for themselves; counts and the last message
-- only look after the time they deleted it.
create or replace function public.chat_overview(rid uuid)
returns table(channel text, last_at timestamptz, last_user uuid, last_kind text, last_body text, unread integer)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if not public.chat_is_member(rid, me) then raise exception 'You do not have access to this restaurant.' using errcode = '42501'; end if;
  return query
  with chats as (
    select g.channel as ch, null::timestamptz as cleared from public.chat_groups g where g.restaurant_id = rid and public.chat_can_read(rid, g.channel, me)
    union
    select distinct c.channel, r.cleared_at from public.chat_messages c
    left join public.chat_reads r on r.restaurant_id = rid and r.user_id = me and r.channel = c.channel
    where c.restaurant_id = rid and c.channel like 'dm:%' and c.channel like '%' || me::text || '%'
      and c.created_at > now() - interval '30 days' and public.chat_can_read(rid, c.channel, me)
      and c.created_at > coalesce(r.cleared_at, '-infinity')
  )
  select ch.ch,
    l.created_at, l.user_id, l.kind, left(l.body, 140),
    (select count(*)::integer from public.chat_messages u
      where u.restaurant_id = rid and u.channel = ch.ch and u.user_id <> me and u.created_at > now() - interval '30 days'
        and u.created_at > coalesce(ch.cleared, '-infinity')
        and u.created_at > coalesce((select r.last_read_at from public.chat_reads r where r.restaurant_id = rid and r.user_id = me and r.channel = ch.ch), '-infinity'))
  from chats ch
  left join lateral (select * from public.chat_messages m where m.restaurant_id = rid and m.channel = ch.ch
    and (m.pinned or m.created_at > now() - interval '30 days') and m.created_at > coalesce(ch.cleared, '-infinity')
    order by m.created_at desc limit 1) l on true;
end $$;
