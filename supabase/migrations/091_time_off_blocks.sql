-- Run once, after 090. Days the team can't ask off (Diego, Dec 2026; mockup docs/mockups/dias-bloqueados.html).
--
--   * Whoever approves time off (Team access or a schedule chip) blocks a range of days and names it,
--     for example "Christmas", 24 to 31 Dec.
--   * Everyone on the team sees the blocked days on the time off calendar and can't pick them.
--   * The database refuses a new request that touches a blocked day, whoever sends it.
--   * Requests sent before the block stay as they are; the manager sees a warning and decides.
-- Additive: one new table, one helper, and a new version of 040's "People ask for time off" policy.
-- To undo: run 040's "People ask for time off" policy again, then drop the table and the function.
begin;

create table public.time_off_blocks (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  starts_on date not null,
  ends_on date not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on <= starts_on + 90)
);
create index time_off_blocks_by_restaurant on public.time_off_blocks (restaurant_id, starts_on);
alter table public.time_off_blocks enable row level security;
create policy "The team reads blocked days" on public.time_off_blocks for select to authenticated
using (public.can_read_restaurant(restaurant_id));
create policy "Schedulers block days" on public.time_off_blocks for insert to authenticated
with check (public.can_schedule_any(restaurant_id) and created_by = (select auth.uid()));
create policy "Schedulers unblock days" on public.time_off_blocks for delete to authenticated
using (public.can_schedule_any(restaurant_id));
revoke all on public.time_off_blocks from public, anon, authenticated;
grant select, insert, delete on public.time_off_blocks to authenticated;

-- True when any day from first to last is blocked. Read without RLS so the policy below stays simple.
create or replace function public.time_off_blocked(rid uuid, first date, last date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.time_off_blocks b
    where b.restaurant_id = rid and b.starts_on <= last and b.ends_on >= first);
$$;
revoke all on function public.time_off_blocked(uuid, date, date) from public, anon;
grant execute on function public.time_off_blocked(uuid, date, date) to authenticated;

-- 040's policy, plus: none of the days is blocked.
drop policy "People ask for time off" on public.time_off_requests;
create policy "People ask for time off" on public.time_off_requests for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and decided_by is null
  and public.is_on_team(restaurant_id, user_id) and starts_on >= current_date - 1
  and not public.time_off_blocked(restaurant_id, starts_on, ends_on));

commit;
