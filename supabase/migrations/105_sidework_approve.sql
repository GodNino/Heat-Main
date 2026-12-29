-- Run once, after 104. Side work that HEAT prepares and the manager approves (Dec 2026).
--
-- 1. The shift report no longer counts "During service" as work left undone: it's a reminder for the whole shift and
--    has no check. Jobs a manager removed (082) stop counting too. Same function as 038, two conditions added.
-- 2. Two notifications that go out on their own: at the time the doors open, each person's During reminder; two hours
--    before, a word to the managers if the side work isn't approved yet. This makes the two tables they need; the
--    clock that asks HEAT's server to look (app/api/sidework-alerts) is schedule-sidework-alerts.sql, run after.
--    * sidework_notices: what already went out, so nothing is sent twice. Kept 14 days.
--    * server_keys: a random key this script makes, so only this database can ask. Nobody has to copy it anywhere.
--    Neither table can be read from the app.
--
-- No existing data is changed. To undo: unschedule the clock first, then drop table public.sidework_notices,
-- public.server_keys; and run shift_report_draft from 038 again.
begin;

create or replace function public.shift_report_draft(rid uuid, day date default current_date)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'preshift') then
    raise exception 'You need pre-shift access to write the shift report.' using errcode = '42501';
  end if;
  if day is null or day not between current_date - 1 and current_date + 1 then
    raise exception 'A shift report is for today''s service.' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'eighty_six', coalesce((
      select jsonb_agg(jsonb_build_object('name', m.name, 'status', e.status, 'detail', e.detail) order by e.status, m.name)
      from public.shift_notes n
      join public.shift_board_entries e on e.shift_note_id = n.id
      join public.menu_items m on m.id = e.menu_item_id
      where n.restaurant_id = rid and n.service_date = day and e.status in ('86', 'low')
    ), '[]'::jsonb),
    'checklists', (
      select jsonb_build_object(
        'total', count(a.id),
        'done', count(a.id) filter (where a.done_at is not null),
        'missing', coalesce(jsonb_agg(a.title order by a.sort_order, a.title) filter (where a.done_at is null), '[]'::jsonb))
      from public.checklist_shifts s
      join public.checklist_assignments a on a.shift_id = s.id
      where s.restaurant_id = rid and s.shift_date = day and s.status <> 'draft'
        and a.removed_at is null and a.phase is distinct from 'during'
    ),
    'on_floor', coalesce((
      select jsonb_agg(distinct names.name)
      from public.checklist_shifts s
      join public.checklist_floor f on f.shift_id = s.id
      join public.checklist_names(rid) names on names.user_id = f.user_id
      where s.restaurant_id = rid and s.shift_date = day and s.status <> 'draft'
    ), '[]'::jsonb),
    'quizzes', (
      select count(*) from public.quiz_attempts a join public.menu_items m on m.id = a.menu_item_id
      where m.restaurant_id = rid and a.total > 0 and a.created_at > now() - interval '18 hours'
    )
  );
end $$;

create table public.sidework_notices (
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  service_date date not null,
  service text not null check (char_length(service) between 1 and 40),
  kind text not null check (kind in ('doors', 'approve')),
  sent_at timestamptz not null default now(),
  primary key (restaurant_id, service_date, service, kind)
);
alter table public.sidework_notices enable row level security;
revoke all on public.sidework_notices from public, anon, authenticated;

create table public.server_keys (
  name text primary key,
  key text not null check (char_length(key) >= 32)
);
alter table public.server_keys enable row level security;
revoke all on public.server_keys from public, anon, authenticated;
insert into public.server_keys (name, key) values ('sidework-alerts', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

-- HEAT's server reads both with its own role (the test database doesn't have it).
do $do$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, delete on public.sidework_notices to service_role;
    grant select on public.server_keys to service_role;
  end if;
end $do$;

commit;
