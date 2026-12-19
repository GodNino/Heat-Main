-- Run once, after 095 (096 is Diego's Tonight live summary, pull request #222; this one does not depend on it). Each manager arranges their own Today tab (Gaby, Dec 19; mockup
-- mockups/dashboard-edit.html): Settings → Edit dashboard. The order of the cards and which are hidden are
-- saved for the person, so the layout follows them to any phone or computer.
--
--   * One row per person. card_order lists card keys top to bottom; hidden lists the keys switched off.
--     Unknown keys are ignored by the app, so cards added later simply appear at their usual place.
--   * Only the person can read or change their own row.
-- Additive: one new table. To undo: drop table public.dashboard_layouts (undo/097-undo.sql).
begin;

create table if not exists public.dashboard_layouts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  card_order text[] not null default '{}',
  hidden text[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint dashboard_layouts_size check (cardinality(card_order) <= 40 and cardinality(hidden) <= 40)
);

alter table public.dashboard_layouts enable row level security;

drop policy if exists dashboard_layouts_own on public.dashboard_layouts;
create policy dashboard_layouts_own on public.dashboard_layouts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.dashboard_layouts from anon;
grant select, insert, update, delete on public.dashboard_layouts to authenticated;

commit;
