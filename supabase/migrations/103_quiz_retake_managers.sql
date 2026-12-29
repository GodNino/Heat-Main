-- Run once, after 102. Quiz retake requests: any manager who can edit the menu, not only the owner (Diego, Dec 2026).
--
-- Before this, "Requests for another try" (app/quiz.tsx › RetakeRequests) and its count on the dashboard called two
-- functions that checked restaurants.owner_id. A manager with library access — who can already edit dishes and the
-- quiz — got "Manager access required" and an error on the screen. These two functions now use can_manage(rid,
-- 'library'), the same check the rest of the menu and quiz tools use. Nothing else changes: an employee still can't
-- read or approve, and the body is otherwise identical to 006.
--
-- Additive: replaces two functions in place. No data is read or written by running this.
-- To undo: revert the commit, then re-run 006's definitions of these two functions.
begin;

-- Who has asked to retake a quiz, for everyone on this restaurant's menu. Managers with library access.
create or replace function public.quiz_retake_requests(rid uuid)
returns table(user_id uuid, menu_item_id uuid, learner text, item_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage(rid, 'library') then raise exception 'Manager access required'; end if;
  return query
    select p.user_id, p.menu_item_id, coalesce(u.email::text, p.user_id::text), m.name
    from public.quiz_permissions p
    join public.menu_items m on m.id = p.menu_item_id
    join auth.users u on u.id = p.user_id
    where m.restaurant_id = rid and p.requested;
end $$;

-- Approve one retake: give the learner one more try and clear the request. Managers with library access.
create or replace function public.approve_quiz_retake(mid uuid, learner_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.menu_items m where m.id = mid and public.can_manage(m.restaurant_id, 'library')) then
    raise exception 'Manager access required';
  end if;
  perform public.quiz_lock(mid, learner_id);
  update public.quiz_permissions set extra = extra + 1, requested = false
    where menu_item_id = mid and user_id = learner_id and requested;
  if not found then raise exception 'This request has already been handled'; end if;
end $$;

commit;
