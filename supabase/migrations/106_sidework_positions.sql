-- Run once, after 104 (105 can run before or after). Side work for any front-of-house position (Dec 2026).
--
-- 1. A saved job can be for several positions: checklist_jobs.positions, a list like {server,sa,host}. Empty means what
--    it always meant: the job's role (servers or S.A.s), or both when it's a During reminder. No existing job changes.
-- 2. The During reminders that lived in the running side work list (050) become saved jobs like the rest, for servers
--    and S.A.s as today, so each one opens the same form. Only each restaurant's longest list, the one HEAT uses.
--    The lists themselves are kept as they are.
--
-- Undo: undo/106_undo.sql next to heat-main.
begin;

alter table public.checklist_jobs
  add column if not exists positions text[] not null default '{}' check (cardinality(positions) <= 40);

with main as (
  select distinct on (restaurant_id) restaurant_id, tasks, created_by
  from public.running_sidework_lists
  order by restaurant_id, cardinality(tasks) desc, name
), tasks as (
  -- Each task once, in the list's order.
  select m.restaurant_id, m.created_by, min(btrim(t.task)) as task, min(t.place) as place
  from main m cross join lateral unnest(m.tasks) with ordinality as t(task, place)
  where btrim(t.task) <> ''
  group by m.restaurant_id, m.created_by, lower(btrim(t.task))
), wanted as (
  -- A Before or After job may already have the name: the reminder keeps its own, so neither is lost.
  select k.*, left(k.task, 70) || case when exists (
      select 1 from public.checklist_jobs j
      where j.restaurant_id = k.restaurant_id and not j.archived and lower(btrim(j.name)) = lower(left(k.task, 70)) and j.phase is distinct from 'during'
    ) then ' (during)' else '' end as name
  from tasks k
)
insert into public.checklist_jobs (restaurant_id, name, steps, phase, role, who, days, positions, sort_order, created_by)
select w.restaurant_id, w.name, array[w.name], 'during', 'server', 'one', '{}', '{server,sa}',
  coalesce((select max(j.sort_order) from public.checklist_jobs j where j.restaurant_id = w.restaurant_id), 0) + w.place, w.created_by
from wanted w
on conflict do nothing;

commit;
