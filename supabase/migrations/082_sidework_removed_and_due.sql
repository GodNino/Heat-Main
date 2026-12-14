-- 082: two side work changes Gaby asked for on 2026-12-14.
-- 1. A manager can remove a job someone already started or finished. The row is kept for the record, marked
--    removed_at / removed_by, and drops out of everyone's lists; History shows "Removed by <name>".
--    A job nobody started is still deleted outright, as before (there's nothing to keep).
-- 2. A Before service job can have its own "Due by" time (5:00, 5:30, 5:45…) set in Setup. Empty keeps the old
--    rule: half an hour before the doors open.
-- Only adds empty columns; changes no rows. Safe to run twice. Undo: undo/082-undo.sql next to heat-main.
begin;

alter table public.checklist_assignments
  add column if not exists removed_at timestamptz,
  add column if not exists removed_by uuid references auth.users(id) on delete set null;

alter table public.checklist_jobs
  add column if not exists due_by time;

-- A removed job can't be ticked or finished any more.
create or replace function public.checklist_not_removed() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.removed_at is not null and new.removed_at is not null
     and (new.steps_done is distinct from old.steps_done or new.done_at is distinct from old.done_at) then
    raise exception 'A manager removed this job.';
  end if;
  return new;
end $$;
drop trigger if exists checklist_not_removed on public.checklist_assignments;
create trigger checklist_not_removed before update on public.checklist_assignments
  for each row execute function public.checklist_not_removed();

commit;
