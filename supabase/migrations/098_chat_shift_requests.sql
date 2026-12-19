-- Shift requests in the private chat (Dec 2026, docs/mockups/chat-solicitudes.html). When someone asks a coworker
-- to cover their shift, or to swap, a request card goes into the private chat between the two of them. The card
-- reads the request itself (shift_changes), so it always shows where it stands; the coworker can answer from it.
-- The database posts the card, right as the request is made, so it arrives even if the phone loses signal after.
-- Released shifts (for anyone, no one picked) don't go to a chat. Nothing is deleted or changed.

-- 1. A chat message can be a request card: kind 'request' and the request it shows.
alter table public.chat_messages add column if not exists change_id uuid references public.shift_changes(id) on delete set null;

do $$ declare c record; begin
  for c in select conname from pg_constraint where conrelid = 'public.chat_messages'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table public.chat_messages drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.chat_messages add constraint chat_messages_kind_check check (kind in ('text', 'photo', 'voice', 'request'));
alter table public.chat_messages add constraint chat_messages_content_check check (
  (kind = 'text' and char_length(btrim(body)) > 0 and media_path is null)
  or (kind in ('photo', 'voice') and media_path is not null)
  or (kind = 'request' and media_path is null)
);

-- 2. Only the database posts request cards: people still write text, photos and voice notes as before.
drop policy if exists "Chat members write in their chats" on public.chat_messages;
create policy "Chat members write in their chats" on public.chat_messages for insert to authenticated
with check (
  user_id = (select auth.uid()) and not pinned
  and kind <> 'request' and change_id is null
  and public.chat_can_read(restaurant_id, channel, (select auth.uid()))
  and (not is_notice or public.chat_is_manager(restaurant_id, (select auth.uid())))
  and (channel not like 'dm:%' or split_part(channel, ':', 2) < split_part(channel, ':', 3))
  and (media_path is null or media_path like restaurant_id::text || '/' || channel || '/%')
);

-- 3. A cover or swap asked of one person posts the card in their private chat, from the person asking.
-- body says which kind ('offer' or 'swap'), for the line in the chat list.
create or replace function public.chat_post_shift_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare a text; b text;
begin
  if new.taker_id is null or new.status <> 'asked' or new.kind not in ('offer', 'swap') or new.taker_id = new.requested_by then
    return new;
  end if;
  a := least(new.requested_by::text, new.taker_id::text);
  b := greatest(new.requested_by::text, new.taker_id::text);
  insert into public.chat_messages(restaurant_id, channel, user_id, kind, body, change_id)
  values (new.restaurant_id, 'dm:' || a || ':' || b, new.requested_by, 'request', new.kind, new.id);
  return new;
end $$;
revoke all on function public.chat_post_shift_request() from public, anon, authenticated;
drop trigger if exists chat_shift_request on public.shift_changes;
create trigger chat_shift_request after insert on public.shift_changes for each row execute function public.chat_post_shift_request();

-- 4. The card updates on its own when the request is answered, approved or cancelled (Realtime still applies the
-- select policy on shift_changes from 045: the two people and whoever schedules them).
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shift_changes') then
    alter publication supabase_realtime add table public.shift_changes;
  end if;
end $$;

-- To undo: drop trigger chat_shift_request on public.shift_changes; drop function public.chat_post_shift_request();
-- delete the request cards (delete from public.chat_messages where kind = 'request'), put back the checks and the
-- insert policy from 064, drop column change_id, and drop shift_changes from supabase_realtime.
