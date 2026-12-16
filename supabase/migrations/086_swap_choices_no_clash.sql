-- 086: Swap with someone only lists shifts both people can actually work (Gaby, Dec 16).
-- Before, the list held every coworker shift for four weeks, and a clash was only refused after
-- pressing Ask (swap_shift checks it). Now a shift is left out when you already work during it, or
-- when its owner already works during yours. Same columns as 047, so the app needs nothing new.
-- To undo: re-run shift_swap_choices from 047.
create or replace function public.shift_swap_choices(shift uuid)
returns table(shift_id uuid, user_id uuid, name text, role text, shift_position text, starts_at timestamptz, ends_at timestamptz, same_area boolean, hours numeric, overtime boolean)
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid()); s public.schedule_shifts;
begin
  select * into s from public.schedule_shifts x where x.id = shift and x.user_id = me;
  if s.id is null then raise exception 'This isn''t one of your shifts.' using errcode = '42501'; end if;
  return query
  select o.id, o.user_id, t.name, t.role, o.position, o.starts_at, o.ends_at, public.same_area(o.position, s.position),
    public.hours_after(s.restaurant_id, o.user_id, s.starts_at, s.ends_at, array[o.id]),
    public.would_overtime(s.restaurant_id, o.user_id, s.starts_at, s.ends_at, array[o.id])
  from public.schedule_shifts o join public.schedule_team(s.restaurant_id) t on t.user_id = o.user_id
  where o.restaurant_id = s.restaurant_id and o.published and o.user_id <> me
    and public.change_window_open(s.restaurant_id, o.starts_at) and o.starts_at < now() + interval '28 days'
    and not exists (select 1 from public.shift_changes c where (c.shift_id = o.id or c.swap_shift_id = o.id) and c.status in ('open', 'asked', 'pending'))
    and not public.busy_then(s.restaurant_id, me, o.starts_at, o.ends_at, array[s.id])
    and not public.busy_then(s.restaurant_id, o.user_id, s.starts_at, s.ends_at, array[o.id])
  order by 8 desc, o.starts_at, 10 asc;
end $$;
