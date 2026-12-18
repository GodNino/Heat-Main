-- 089: new hires in training (Diego, Dec 2026; mockup docs/mockups/training-nuevo-hire.html).
--   * member_training: when someone's training starts and the day they go live. Everyone in the restaurant can read
--     it, so the Schedule and Team can show who is in training; managers with Team access set, change or end it.
--   * Someone who joins a restaurant from now on starts in training for two weeks, from the restaurant's today.
--     People already on the team are not touched. A manager can end it early ("Live now") or change the days.
-- Additive only. To undo: drop the trigger, its function and the table.
begin;

create table if not exists public.member_training (
  restaurant_id uuid not null,
  user_id uuid not null,
  starts_on date not null,
  live_on date not null,
  updated_by uuid references auth.users(id) default auth.uid(),
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, user_id),
  foreign key (restaurant_id, user_id) references public.restaurant_members(restaurant_id, user_id) on delete cascade,
  check (live_on > starts_on and live_on <= starts_on + 120)
);
alter table public.member_training enable row level security;
drop policy if exists "Team reads training" on public.member_training;
create policy "Team reads training" on public.member_training for select to authenticated
using (public.can_read_restaurant(restaurant_id));
drop policy if exists "Managers add training" on public.member_training;
create policy "Managers add training" on public.member_training for insert to authenticated
with check (public.can_manage(restaurant_id, 'team') and public.is_on_team(restaurant_id, user_id));
drop policy if exists "Managers change training" on public.member_training;
create policy "Managers change training" on public.member_training for update to authenticated
using (public.can_manage(restaurant_id, 'team')) with check (public.can_manage(restaurant_id, 'team'));
drop policy if exists "Managers end training" on public.member_training;
create policy "Managers end training" on public.member_training for delete to authenticated
using (public.can_manage(restaurant_id, 'team'));
revoke all on public.member_training from public, anon, authenticated;
grant select, insert, update, delete on public.member_training to authenticated;

-- Someone new on the team: two weeks of training from today where the restaurant is.
create or replace function public.start_member_training() returns trigger
language plpgsql security definer set search_path = '' as $$
declare today date := public.restaurant_today(new.restaurant_id);
begin
  insert into public.member_training (restaurant_id, user_id, starts_on, live_on, updated_by)
  values (new.restaurant_id, new.user_id, today, today + 14, null)
  on conflict (restaurant_id, user_id) do nothing;
  return new;
end $$;
revoke all on function public.start_member_training() from public, anon, authenticated;
drop trigger if exists start_member_training on public.restaurant_members;
create trigger start_member_training after insert on public.restaurant_members
for each row execute function public.start_member_training();

commit;
