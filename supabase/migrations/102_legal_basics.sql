-- Run once, after 101. What the terms and the privacy policy promise (Diego, Dec 2026):
--
--   1. legal_acceptances: who accepted which version of the terms, and when. Written only by accept_legal().
--   2. delete_my_account(): someone deletes their own account. Their sign-in, chat messages, notes, tutor practice
--      and device alerts go; the restaurant keeps past shifts, quiz results and what they wrote for the team, with
--      the name it had, because it may need them by law. An owner can't delete themselves while they own a
--      restaurant: that would leave a team without one.
--   3. restaurant_export(): the owner reads all of the restaurant's own records, a page at a time, for "Download
--      everything". Never private chats, votes, invite links or phone addresses.
--   4. restaurants.closed_at and what the daily clean-up (/api/data-cleanup) may delete: restaurants HEAT marked
--      closed over 90 days ago, and free trials that ended over 60 days ago with nobody signing in for 30.
--      Only the server's key can call these, and the route deletes nothing until DATA_CLEANUP=on is set in Vercel.
--
-- Additive: new table, column and functions. Running this deletes and changes nothing.
-- To close a restaurant that left:  update public.restaurants set closed_at = now() where id = '...';
-- To undo: drop function public.accept_legal(text), public.delete_my_account(), public.restaurant_export(uuid,text,integer),
--   public.restaurants_to_erase(), public.restaurant_storage(uuid,integer), public.erase_restaurant(uuid);
--   drop table public.legal_acceptances; alter table public.restaurants drop column closed_at;
begin;

-- ── 1. Who accepted the terms ──
create table if not exists public.legal_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null check (char_length(version) between 1 and 40),
  accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.legal_acceptances enable row level security;
revoke all on public.legal_acceptances from anon, authenticated;
grant select on public.legal_acceptances to authenticated;
drop policy if exists "People read what they accepted" on public.legal_acceptances;
create policy "People read what they accepted" on public.legal_acceptances for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.accept_legal(terms_version text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  insert into public.legal_acceptances(user_id, version) values (auth.uid(), terms_version) on conflict do nothing;
end $$;

-- ── 2. Delete my account ──
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null or not exists (select 1 from auth.users u where u.id = me and not coalesce(u.is_anonymous, false)) then
    raise exception 'Please sign in first.';
  end if;
  if exists (select 1 from public.restaurants r where r.owner_id = me)
    or exists (select 1 from public.organizations o where o.owner_id = me) then
    raise exception 'You own a restaurant on HEAT. Write to HEAT to close it first, so your team isn''t left without it.';
  end if;

  delete from public.chat_messages where user_id = me;
  delete from public.chat_reads where user_id = me;
  update public.chat_groups set members = array_remove(members, me), removed = array_remove(removed, me)
    where me = any(members) or me = any(removed);
  delete from public.push_subscriptions where user_id = me;
  delete from public.tutor_practice where user_id = me;
  delete from public.quiz_sessions where user_id = me and not completed;
  delete from public.assignments where user_id = me;
  delete from public.reading_assignments where user_id = me;
  delete from public.schedule_unavailability where user_id = me;
  delete from public.time_off_requests where user_id = me and status = 'pending';
  update public.time_off_requests set note = '' where user_id = me and note <> '';
  update public.shift_changes set status = 'cancelled'
    where (requested_by = me or taker_id = me) and status in ('open', 'asked', 'pending');
  update public.shift_changes set note = '' where requested_by = me and note <> '';
  delete from public.open_shift_asks where user_id = me;
  delete from public.dashboard_layouts where user_id = me;
  delete from public.file_stars where user_id = me;
  delete from public.request_log where user_id = me;
  delete from public.sidework_people where user_id = me;
  delete from public.email_invites where accepted_by = me;
  delete from public.restaurant_members where user_id = me;

  -- The sign-in. The row stays, emptied, because past shifts and the menu's history point to it.
  delete from auth.identities where user_id = me;
  delete from auth.sessions where user_id = me;
  update auth.users set
    email = 'deleted-' || me || '@deleted.invalid', phone = null, encrypted_password = '',
    raw_user_meta_data = '{}'::jsonb, email_change = '', phone_change = '',
    confirmation_token = '', recovery_token = '', email_change_token_new = '', email_change_token_current = '',
    phone_change_token = '', reauthentication_token = '',
    banned_until = now() + interval '100 years', deleted_at = now()
  where id = me;
end $$;

-- ── 3. Download everything ──
-- One part at a time, up to 1,000 rows a page. The person ids become names on the owner's screen (lib/restaurant-export.ts).
create or replace function public.restaurant_export(rid uuid, part text, skip integer default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare source text; answer jsonb;
begin
  if not exists (select 1 from public.restaurants r where r.id = rid and r.owner_id = auth.uid()) then
    raise exception 'Only the owner can download the restaurant''s data.';
  end if;
  source := case
    when part = 'team' then
      'select p.user_id, p.display_name as name, p.role as position, exists(select 1 from public.restaurant_members m where m.restaurant_id = p.restaurant_id and m.user_id = p.user_id) as on_the_team, t.starts_on as training_starts, t.live_on as training_ends
         from public.member_profiles p left join public.member_training t on t.restaurant_id = p.restaurant_id and t.user_id = p.user_id where p.restaurant_id = $1 order by p.display_name, p.user_id'
    when part = 'quiz_results' then
      'select q.user_id, i.name as dish, q.correct, q.total, q.created_at from public.quiz_attempts q join public.menu_items i on i.id = q.menu_item_id
         where i.restaurant_id = $1 and exists (select 1 from public.member_profiles p where p.restaurant_id = $1 and p.user_id = q.user_id) order by q.created_at, q.id'
    when part = 'quiz_questions' then
      'select i.name as dish, q.questions from public.menu_quiz_edits q join public.menu_items i on i.id = q.menu_item_id where i.restaurant_id = $1 order by i.name, i.id'
    when part = 'study_given' then
      'select a.user_id, i.name as dish, a.note, a.due_on, a.assigned_by, a.created_at from public.assignments a join public.menu_items i on i.id = a.menu_item_id where a.restaurant_id = $1 order by a.created_at, a.id'
    when part = 'event_history' then
      'select e.name as event, c.version, c.fields, c.guests_before, c.guests_after, c.changed_by, c.changed_at from public.event_changes c join public.events e on e.id = c.event_id where e.restaurant_id = $1 order by c.changed_at, c.event_id, c.version'
    when part = 'training_people' then
      'select t.title as training, t.starts_at, p.user_id from public.schedule_training_people p join public.schedule_trainings t on t.id = p.training_id where t.restaurant_id = $1 order by t.starts_at, p.training_id, p.user_id'
    when part = 'files' then
      'select f.id, d.name as folder, f.name, f.path, f.mime, f.size_bytes, f.share, f.uploaded_by, f.created_at from public.restaurant_files f left join public.file_folders d on d.id = f.folder_id where f.restaurant_id = $1 order by f.created_at, f.id'
    when part = 'group_chats' then
      'select coalesce(g.name, m.channel) as chat, m.user_id, m.kind, m.body, m.pinned, m.created_at from public.chat_messages m left join public.chat_groups g on g.restaurant_id = m.restaurant_id and g.channel = m.channel
         where m.restaurant_id = $1 and m.channel not like ''dm:%'' order by m.created_at, m.id'
    when part in ('menu_items', 'menu_categories', 'glossary_terms', 'sops', 'story_topics', 'schedule_shifts', 'time_off_requests',
      'schedule_unavailability', 'shift_changes', 'open_shifts', 'schedule_saved_weeks', 'schedule_trainings', 'time_off_blocks',
      'checklist_jobs', 'checklist_shifts', 'checklist_assignments', 'running_sidework_lists', 'floor_plans', 'shift_notes', 'shift_reports',
      'events', 'event_quote_sends', 'team_notices', 'recognition_rounds') then
      format('select t.* from public.%I t where t.restaurant_id = $1 order by t.id', part)
    when part in ('menu_sections', 'card_fields', 'event_payments', 'event_quotes', 'schedule_settings', 'floor_maps') then
      format('select t.* from public.%I t where t.restaurant_id = $1 order by t::text', part)
    else null end;
  if source is null then raise exception 'There is no such part to download.'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x) - ''restaurant_id''), ''[]''::jsonb) from (%s limit 1000 offset $2) x', source)
    into answer using rid, greatest(skip, 0);
  return answer;
end $$;

-- ── 4. Restaurants that left ──
alter table public.restaurants add column if not exists closed_at timestamptz;

create or replace function public.restaurants_to_erase()
returns table(id uuid, name text, reason text, since timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
  select r.id, r.name, 'closed'::text, r.closed_at from public.restaurants r
  where not r.is_demo and r.closed_at < now() - interval '90 days'
  union all
  select r.id, r.name, 'trial'::text, r.trial_ends_at from public.restaurants r
  where not r.is_demo and r.closed_at is null and r.trial_ends_at < now() - interval '60 days'
    and not exists (
      select 1 from auth.users u
      where (u.id = r.owner_id or exists (select 1 from public.restaurant_members m where m.restaurant_id = r.id and m.user_id = u.id))
        and greatest(u.last_sign_in_at, (select max(coalesce(s.updated_at, s.created_at)) from auth.sessions s where s.user_id = u.id)) > now() - interval '30 days');
end $$;

-- Every file a restaurant has, in any bucket, so the clean-up can remove them before the restaurant.
create or replace function public.restaurant_storage(rid uuid, max_rows integer default 500)
returns table(bucket_id text, name text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o where o.name like rid::text || '/%' order by o.bucket_id, o.name limit max_rows
$$;

-- Only one that is due right now, and only once its files are gone. Its menu, team, schedule and chats go with it.
create or replace function public.erase_restaurant(rid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.restaurants_to_erase() d where d.id = rid) then raise exception 'That restaurant isn''t due to be erased.'; end if;
  if exists (select 1 from public.restaurant_storage(rid, 1)) then raise exception 'Its files have to go first.'; end if;
  delete from public.restaurants r where r.id = rid;
end $$;

revoke all on function public.accept_legal(text), public.delete_my_account(), public.restaurant_export(uuid,text,integer),
  public.restaurants_to_erase(), public.restaurant_storage(uuid,integer), public.erase_restaurant(uuid) from public, anon, authenticated;
grant execute on function public.accept_legal(text), public.delete_my_account(), public.restaurant_export(uuid,text,integer) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.restaurants_to_erase(), public.restaurant_storage(uuid,integer), public.erase_restaurant(uuid) to service_role;
  end if;
end $$;

commit;
