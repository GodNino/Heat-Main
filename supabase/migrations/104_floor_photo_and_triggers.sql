-- Run once, after 103. Two small security fixes from the pre-launch review (Dec 2026).
--
-- 1. Floor plan photos (061). Inside the policies' subquery, "name" meant the RESTAURANT's name, not the file's, so
--    the check never looked at whose folder the photo goes in. Someone with only Pre-shift access couldn't add the
--    photo, and a restaurant named after its own id could have added one to another restaurant. Nobody can rename a
--    restaurant today, so it was not reachable. The policies now say storage.objects.name.
-- 2. Two trigger functions could be called from the API without signing in. Triggers still run; the API can't call them.
--
-- No data is read or changed. To undo: revert the commit, re-run 061's policies and grant execute back.
begin;

drop policy if exists "Floor map managers upload the plan photo" on storage.objects;
create policy "Floor map managers upload the plan photo" on storage.objects for insert to authenticated
with check (bucket_id = 'menu-photos' and (storage.foldername(objects.name))[2] = 'floor' and exists (
  select 1 from public.restaurants r
  where r.id::text = (storage.foldername(objects.name))[1] and public.can_manage(r.id, 'preshift')
));

drop policy if exists "Floor map managers delete the plan photo" on storage.objects;
create policy "Floor map managers delete the plan photo" on storage.objects for delete to authenticated
using (bucket_id = 'menu-photos' and (storage.foldername(objects.name))[2] = 'floor' and exists (
  select 1 from public.restaurants r
  where r.id::text = (storage.foldername(objects.name))[1] and public.can_manage(r.id, 'preshift')
));

revoke execute on function public.schedule_training_people_changed() from public, anon, authenticated;
revoke execute on function public.shift_changes_follow_shift() from public, anon, authenticated;

commit;
