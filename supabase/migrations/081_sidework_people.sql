-- 081: Side work for someone who usually doesn't get it (a host, a bartender…). Approved in mockups/sidework-anyone.html.
-- Team › the person › Side work: No, Until a date, or Always. While it's on, they show in Tonight's "Give to…" list
-- with the servers, S.A.s and runners on the nights they work. "Until a date" ends on its own after that day.
-- A row here means "on"; until_day null means "always". No row means "no".
-- Nothing else changes: Sections still uses Servers and S.A.s (Schedule settings).
-- Safe to run twice. Undo: undo/081-undo.sql next to heat-main.
begin;

create table if not exists public.sidework_people (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  until_day date,
  set_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (restaurant_id, user_id)
);
alter table public.sidework_people enable row level security;

-- Managers who run side work (Tonight) or the team (Team) read it. Changes go only through the function below.
drop policy if exists "Managers read side work people" on public.sidework_people;
create policy "Managers read side work people" on public.sidework_people for select to authenticated
  using (public.can_manage(restaurant_id, 'preshift') or public.can_manage(restaurant_id, 'team'));
revoke insert, update, delete on public.sidework_people from anon, authenticated;
grant select on public.sidework_people to authenticated;

-- Turn it on (until a day, or always when until_day is null) or off, for one person on the team.
create or replace function public.set_member_sidework(rid uuid, learner_id uuid, turn_on boolean, until_day date default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.can_manage(rid, 'team') or public.can_manage(rid, 'preshift')) then
    raise exception 'You do not have access to the team.';
  end if;
  if not exists (select 1 from public.restaurant_members rm where rm.restaurant_id = rid and rm.user_id = learner_id)
     and not exists (select 1 from public.restaurants r where r.id = rid and r.owner_id = learner_id) then
    raise exception 'Team member unavailable';
  end if;
  if not turn_on then
    delete from public.sidework_people where restaurant_id = rid and user_id = learner_id;
    return;
  end if;
  insert into public.sidework_people (restaurant_id, user_id, until_day, set_by, updated_at)
  values (rid, learner_id, set_member_sidework.until_day, auth.uid(), now())
  on conflict (restaurant_id, user_id) do update
    set until_day = excluded.until_day, set_by = excluded.set_by, updated_at = excluded.updated_at;
end $$;
revoke all on function public.set_member_sidework(uuid, uuid, boolean, date) from public, anon;
grant execute on function public.set_member_sidework(uuid, uuid, boolean, date) to authenticated;

commit;
