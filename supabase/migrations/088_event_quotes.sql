-- 088: event quotes (Diego, Dec 2026; mockup docs/mockups/eventos-presupuesto.html).
--   * event_quotes: one quote per event, managers only (the same people who see the event's payment). Everything
--     is per event: the client's name and email, the price lines (each per guest or per item), the service charge
--     and sales tax percentages, the note and the terms.
--   * event_quote_sends: who the quote was emailed to, when, by whom and for what total. Written by the app's
--     email route acting as the manager, so the same rules apply.
--   * claim_request learns 'quote_email': never from the demo, 40 a day, the same event not again within 2 minutes.
-- Additive only: nothing existing is dropped. claim_request is redefined with one more kind.
-- To undo: drop the two tables, then run the claim_request section of 071 again.
begin;

create table if not exists public.event_quotes (
  event_id uuid primary key references public.events(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  client_name text not null default '' check (char_length(client_name) <= 120),
  client_email text not null default '' check (char_length(client_email) <= 254),
  company text not null default '' check (char_length(company) <= 120),
  valid_until date,
  -- [{what, per: "guest" | "item", qty, price}], at most 40 lines.
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) <= 40),
  service_pct numeric(5,2) not null default 0 check (service_pct between 0 and 100),
  tax_pct numeric(5,2) not null default 0 check (tax_pct between 0 and 100),
  note text not null default '' check (char_length(note) <= 2000),
  terms text not null default '' check (char_length(terms) <= 4000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.event_quotes enable row level security;
drop policy if exists "Managers read event quotes" on public.event_quotes;
create policy "Managers read event quotes" on public.event_quotes for select to authenticated
using (public.can_manage(restaurant_id, 'preshift'));
drop policy if exists "Managers add event quotes" on public.event_quotes;
create policy "Managers add event quotes" on public.event_quotes for insert to authenticated
with check (public.can_manage(restaurant_id, 'preshift') and exists (select 1 from public.events e where e.id = event_id and e.restaurant_id = event_quotes.restaurant_id));
drop policy if exists "Managers edit event quotes" on public.event_quotes;
create policy "Managers edit event quotes" on public.event_quotes for update to authenticated
using (public.can_manage(restaurant_id, 'preshift')) with check (public.can_manage(restaurant_id, 'preshift') and exists (select 1 from public.events e where e.id = event_id and e.restaurant_id = event_quotes.restaurant_id));
revoke all on public.event_quotes from public, anon, authenticated;
grant select, insert, update on public.event_quotes to authenticated;

create table if not exists public.event_quote_sends (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  to_email text not null check (char_length(to_email) between 3 and 254),
  total numeric(12,2) not null default 0,
  sent_by uuid not null default auth.uid() references auth.users(id),
  sent_at timestamptz not null default now()
);
create index if not exists event_quote_sends_event on public.event_quote_sends (event_id, sent_at desc);
alter table public.event_quote_sends enable row level security;
drop policy if exists "Managers read quote sends" on public.event_quote_sends;
create policy "Managers read quote sends" on public.event_quote_sends for select to authenticated
using (public.can_manage(restaurant_id, 'preshift'));
drop policy if exists "Managers log quote sends" on public.event_quote_sends;
create policy "Managers log quote sends" on public.event_quote_sends for insert to authenticated
with check (public.can_manage(restaurant_id, 'preshift') and sent_by = (select auth.uid())
  and exists (select 1 from public.events e where e.id = event_id and e.restaurant_id = event_quote_sends.restaurant_id));
revoke all on public.event_quote_sends from public, anon, authenticated;
grant select, insert on public.event_quote_sends to authenticated;

-- 071, plus the quote email.
alter table public.request_log drop constraint if exists request_log_kind_check;
alter table public.request_log add constraint request_log_kind_check check (kind in ('tutor', 'assistant', 'report_email', 'notify', 'invite_email', 'quote_email'));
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
  end;
  if per_day is null then
    raise exception 'Unknown request.' using errcode = '22023';
  end if;
  if per_day = 0 then
    return false;
  end if;
  delete from public.request_log l where l.user_id = me and l.created_at < now() - interval '2 days';
  select count(*) into used from public.request_log l
  where l.user_id = me and l.kind = claim_request.kind and l.created_at > now() - interval '24 hours';
  if used >= per_day then
    return false;
  end if;
  if ref is not null and exists (
    select 1 from public.request_log l
    where l.user_id = me and l.kind = claim_request.kind and l.ref = claim_request.ref
      and l.created_at > now() - case kind when 'report_email' then interval '10 minutes' when 'invite_email' then interval '2 minutes' when 'quote_email' then interval '2 minutes' else interval '1 minute' end
  ) then
    return false;
  end if;
  insert into public.request_log(user_id, kind, ref) values (me, kind, left(ref, 200));
  return true;
end $$;
revoke all on function public.claim_request(text, text) from public, anon;
grant execute on function public.claim_request(text, text) to authenticated;

commit;
