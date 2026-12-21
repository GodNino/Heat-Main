-- 099: security fixes from the December 2026 review. Nothing here changes what people see; it closes
-- ways around the rules. Each section stands alone.
begin;

-- 1. Request limits can't be beaten by sending many requests at once, and three new kinds:
--    file_text (reading an uploaded file with AI), trial_email (quote emails from a trial restaurant),
--    access_code (tries at a restaurant access code).
alter table public.request_log drop constraint if exists request_log_kind_check;
alter table public.request_log add constraint request_log_kind_check check (kind in
  ('tutor', 'assistant', 'report_email', 'notify', 'invite_email', 'quote_email', 'quiz_ai', 'file_text', 'trial_email', 'access_code'));
create or replace function public.claim_request(kind text, ref text default null)
returns boolean
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare
  me uuid := (select auth.uid());
  visitor boolean := public.is_anonymous();
  per_day integer;
  used integer;
begin
  if me is null then
    raise exception 'Please sign in again.' using errcode = '42501';
  end if;
  per_day := case kind
    when 'tutor' then case when visitor then 40 else 400 end
    when 'assistant' then case when visitor then 15 else 150 end
    when 'report_email' then case when visitor then 0 else 20 end
    when 'notify' then case when visitor then 30 else 300 end
    when 'invite_email' then case when visitor then 0 else 40 end
    when 'quote_email' then case when visitor then 0 else 40 end
    when 'quiz_ai' then case when visitor then 0 else 300 end
    when 'file_text' then case when visitor then 0 else 60 end
    when 'trial_email' then case when visitor then 0 else 5 end
    when 'access_code' then case when visitor then 0 else 10 end
  end;
  if per_day is null then
    raise exception 'Unknown request.' using errcode = '22023';
  end if;
  if per_day = 0 then
    return false;
  end if;
  -- One at a time per person and kind, so parallel requests can't all pass the count below.
  perform pg_advisory_xact_lock(hashtext(me::text || ':' || kind));
  delete from public.request_log l where l.user_id = me and l.created_at < now() - interval '2 days';
  select count(*) into used from public.request_log l
  where l.user_id = me and l.kind = claim_request.kind and l.created_at > now() - interval '24 hours';
  if used >= per_day then
    return false;
  end if;
  if ref is not null and exists (
    select 1 from public.request_log l
    where l.user_id = me and l.kind = claim_request.kind and l.ref = claim_request.ref
      and l.created_at > now() - case kind when 'report_email' then interval '10 minutes' when 'invite_email' then interval '2 minutes' when 'quote_email' then interval '2 minutes' when 'file_text' then interval '10 minutes' else interval '1 minute' end
  ) then
    return false;
  end if;
  insert into public.request_log(user_id, kind, ref) values (me, kind, left(ref, 200));
  return true;
end $$;
revoke all on function public.claim_request(text, text) from public, anon;
grant execute on function public.claim_request(text, text) to authenticated;

-- 2. A demo copy can't become a brand, join one, or count as the full account that opens new locations.
create or replace function public.create_organization(org_name text, rid uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if (select auth.uid()) is null or public.is_anonymous() then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(org_name, ''))) = 0 then
    raise exception 'Give the brand a name.' using errcode = '23514';
  end if;
  perform 1 from public.restaurants r
  where r.id = rid and r.owner_id = (select auth.uid()) and r.organization_id is null and not r.is_demo and r.demo_expires_at is null
  for update;
  if not found then
    raise exception 'Only the owner of a restaurant that is not in a brand yet can start one from it.' using errcode = '42501';
  end if;
  insert into public.organizations(owner_id, name) values ((select auth.uid()), btrim(org_name)) returning id into new_id;
  update public.restaurants set organization_id = new_id where id = rid;
  return new_id;
end $$;

create or replace function public.add_restaurant_to_organization(oid uuid, rid uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.organizations o where o.id = oid and o.owner_id = (select auth.uid())) then
    raise exception 'Only the owner of the brand can add locations to it.' using errcode = '42501';
  end if;
  update public.restaurants set organization_id = oid
  where id = rid and owner_id = (select auth.uid()) and organization_id is null and not is_demo and demo_expires_at is null;
  if not found then
    raise exception 'That restaurant is not yours to add, or it already belongs to a brand.' using errcode = '42501';
  end if;
end $$;

create or replace function public.create_location(oid uuid, location_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not exists (select 1 from public.organizations o where o.id = oid and o.owner_id = (select auth.uid())) then
    raise exception 'Only the owner of the brand can open a new location.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(location_name, ''))) = 0 then
    raise exception 'Give the location a name.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.restaurants r
                 where r.organization_id = oid and r.trial_ends_at is null and r.demo_expires_at is null and not r.is_demo) then
    raise exception 'Opening more locations needs a full account. Contact HEAT to upgrade from the trial.' using errcode = '42501';
  end if;
  insert into public.restaurants(owner_id, name, organization_id)
  values ((select auth.uid()), btrim(location_name), oid)
  returning id into new_id;
  return new_id;
end $$;

-- 3. join_demo is no longer used (037 copies the demo for each visitor); nobody may call it.
revoke all on function public.join_demo() from public, anon, authenticated;
delete from public.restaurant_members m using public.restaurants r
where r.id = m.restaurant_id and r.is_demo and m.user_id <> r.owner_id;

-- 4. A name only for someone on that restaurant's team, never any user's email by id.
create or replace function public.poster_name(rid uuid, uid uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select case when public.can_read_restaurant(rid) and public.is_on_team(rid, uid) then
    coalesce(
      nullif(btrim(p.display_name), ''),
      nullif(btrim(u.raw_user_meta_data->>'display_name'), ''),
      u.email::text)
  end
  from auth.users u
  left join public.member_profiles p on p.restaurant_id = rid and p.user_id = u.id
  where u.id = uid;
$$;

-- 5. Access codes: not for demo visitors, and at most 10 tries a day. A code that doesn't work now returns
--    null (the app says so) instead of an error, because an error would undo the counted try.
create or replace function public.create_restaurant_with_code(access_code text, restaurant_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare wanted text := lower(btrim(coalesce(access_code, '')));
declare found public.access_codes%rowtype;
declare new_id uuid;
begin
  if (select auth.uid()) is null or public.is_anonymous() then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(restaurant_name, ''))) = 0 then
    raise exception 'Give the restaurant a name.' using errcode = '23514';
  end if;
  if not public.claim_request('access_code') then
    raise exception 'Too many tries today. Try again tomorrow or ask HEAT for help.' using errcode = '42501';
  end if;

  -- A wrong, used or expired code returns nothing instead of an error, so the try above stays counted.
  select * into found from public.access_codes a
  where lower(btrim(a.code)) = wanted for update;
  if found.code is null or found.used_at is not null or (found.expires_at is not null and found.expires_at < now()) then
    return null;
  end if;

  insert into public.restaurants(owner_id, name)
  values ((select auth.uid()), btrim(restaurant_name))
  returning id into new_id;

  update public.access_codes
  set used_at = now(), used_by = (select auth.uid()), restaurant_id = new_id
  where public.access_codes.code = found.code;

  return new_id;
end $$;

-- 6. A pre-shift's dishes to push follow the same recipients as the note itself.
drop policy if exists "Members read shift focus" on public.shift_focus_items;
create policy "Members read shift focus" on public.shift_focus_items for select to authenticated
  using (public.can_read_shift_note(shift_note_id));

-- 7. The time on a chat message or a tutor practice is the server's, not the phone's.
create or replace function public.stamp_created_now()
returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is not null then
    new.created_at := now();
  end if;
  return new;
end $$;
drop trigger if exists chat_messages_stamp on public.chat_messages;
create trigger chat_messages_stamp before insert on public.chat_messages
  for each row execute function public.stamp_created_now();
drop trigger if exists tutor_practice_stamp on public.tutor_practice;
create trigger tutor_practice_stamp before insert on public.tutor_practice
  for each row execute function public.stamp_created_now();

-- 8. Phone notifications only go to the real push services.
alter table public.push_subscriptions drop constraint if exists push_subscriptions_known_service;
alter table public.push_subscriptions add constraint push_subscriptions_known_service check (endpoint ~
  '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/');

-- 9. No negative or absurd quantities and prices in an event's menu or quote.
create or replace function public.check_event_amounts()
returns trigger
language plpgsql set search_path = '' as $$
declare bad boolean;
begin
  if tg_table_name = 'events' then
    select exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(new.menu) = 'array' then new.menu else '[]'::jsonb end) c,
                    jsonb_array_elements(case when jsonb_typeof(c->'items') = 'array' then c->'items' else '[]'::jsonb end) i
      where jsonb_typeof(i->'qty') = 'number' and ((i->>'qty')::numeric < 0 or (i->>'qty')::numeric > 100000)
    ) into bad;
  else
    select exists (
      select 1 from jsonb_array_elements(case when jsonb_typeof(new.lines) = 'array' then new.lines else '[]'::jsonb end) l
      where (jsonb_typeof(l->'qty') = 'number' and ((l->>'qty')::numeric < 0 or (l->>'qty')::numeric > 100000))
         or (jsonb_typeof(l->'price') = 'number' and ((l->>'price')::numeric < 0 or (l->>'price')::numeric > 1000000))
    ) into bad;
  end if;
  if bad then
    raise exception 'Quantities and prices can''t be negative or that large.' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists events_amounts on public.events;
create trigger events_amounts before insert or update of menu on public.events
  for each row execute function public.check_event_amounts();
drop trigger if exists event_quotes_amounts on public.event_quotes;
create trigger event_quotes_amounts before insert or update of lines on public.event_quotes
  for each row execute function public.check_event_amounts();

-- 10. Signed-out visitors keep no grant on side work people (they never had a policy to read it).
revoke all on public.sidework_people from anon;

commit;
