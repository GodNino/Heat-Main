-- Run once, after 094. Publish one team training on its own (Diego, Dec 2026: the managers' assistant
-- creates a training from a card the manager confirms; mockup docs/mockups/asistente-acciones.html).
--
--   * publish_schedule (090) publishes everything in a window, drafts included. This publishes only the one
--     training, and records it like a publish so the people invited get the "schedule published" notification.
--   * Same rule as publishing: only someone who can build the schedule.
-- Additive: one new function. To undo: drop function public.publish_training(uuid).
begin;

create or replace function public.publish_training(tid uuid)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  rid uuid;
  t_start timestamptz;
  t_end timestamptz;
  invited uuid[];
  saved uuid;
begin
  select t.restaurant_id, t.starts_at, t.ends_at into rid, t_start, t_end from public.schedule_trainings t where t.id = tid;
  if rid is null or not public.can_schedule_any(rid) then
    raise exception 'You need schedule access to publish this training.' using errcode = '42501';
  end if;
  update public.schedule_trainings set published = true where id = tid;
  select coalesce(array_agg(p.user_id), '{}') into invited from public.schedule_training_people p where p.training_id = tid;
  insert into public.schedule_publications(restaurant_id, starts_at, ends_at, shift_count, user_ids)
  values (rid, t_start, t_end, 1, invited) returning id into saved;
  return jsonb_build_object('id', saved, 'people', cardinality(invited));
end $$;

revoke all on function public.publish_training(uuid) from public, anon;
grant execute on function public.publish_training(uuid) to authenticated;

commit;
