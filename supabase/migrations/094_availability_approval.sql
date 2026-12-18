-- Availability needs a manager's yes (Diego, Dec 18, 2026).
-- What someone marks as "not available" waits for whoever schedules their side. Until then they can still be
-- put on the schedule, and the warnings while building the schedule only count availability that was accepted.
--   * approved: false while it waits. What was already saved before this update counts as accepted, and what a
--     scheduler marks for someone (or for themselves) is accepted straight away.
--   * decide_availability(row, approve): yes accepts it; no takes it away, so the person shows as available.
-- To undo: drop the function and the trigger, then the three columns.
begin;

alter table public.schedule_unavailability
  add column approved boolean not null default false,
  add column decided_by uuid references auth.users(id) on delete set null,
  add column decided_at timestamptz,
  add column created_at timestamptz not null default now();
update public.schedule_unavailability set approved = true;

-- Who saves it decides where it starts: a scheduler for that person's side is accepted, anyone else waits.
create or replace function public.availability_starts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.approved := public.can_schedule(new.restaurant_id, public.person_area(new.restaurant_id, new.user_id));
  new.decided_by := case when new.approved then (select auth.uid()) end;
  new.decided_at := case when new.approved then now() end;
  return new;
end $$;
revoke all on function public.availability_starts() from public, anon, authenticated;
drop trigger if exists availability_starts on public.schedule_unavailability;
create trigger availability_starts before insert on public.schedule_unavailability
  for each row execute function public.availability_starts();

create or replace function public.decide_availability(row_id uuid, approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare rid uuid; who uuid;
begin
  select a.restaurant_id, a.user_id into rid, who from public.schedule_unavailability a where a.id = row_id;
  if rid is null or not public.can_schedule(rid, public.person_area(rid, who)) then
    raise exception 'You need Team access, or the schedule chip for their side, to decide this.' using errcode = '42501';
  end if;
  if approve then
    update public.schedule_unavailability set approved = true, decided_by = (select auth.uid()), decided_at = now()
    where id = row_id and not approved;
  else
    delete from public.schedule_unavailability where id = row_id and not approved;
  end if;
  if not found then raise exception 'That was already decided.' using errcode = '22023'; end if;
end $$;
revoke all on function public.decide_availability(uuid, boolean) from public, anon;
grant execute on function public.decide_availability(uuid, boolean) to authenticated;

commit;
