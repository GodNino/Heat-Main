-- 084: Shift report attachments (Dec 2026).
-- A report can carry up to 5 photos or PDFs (for example, a photo of a dripping AC and the repair quote).
-- They live in a private bucket, "report-files", at <restaurant id>/<report id>/<file>.
-- No new table: the folder is the list. Whoever can read shift reports (Pre-shift or Team access)
-- can see them; whoever can edit a report (the same people) can add or remove them.
-- Kept for as long as the report: the app removes a report's files when the report is deleted.
-- To undo, run undo/084-undo.sql (kept next to the repo).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-files', 'report-files', false, 10485760,
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

-- Is this file in the folder of a report the person can read (and edit: the same people)?
create or replace function public.report_file_ok(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select object_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]+$'
     and exists (
       select 1 from public.shift_reports r
       where r.restaurant_id::text = split_part(object_name, '/', 1)
         and r.id::text = split_part(object_name, '/', 2)
         and (public.can_manage(r.restaurant_id, 'preshift') or public.can_manage(r.restaurant_id, 'team')));
$$;
revoke all on function public.report_file_ok(text) from public, anon;
grant execute on function public.report_file_ok(text) to authenticated;

-- How many files a report already has (adding a sixth is refused).
create or replace function public.report_file_count(object_name text)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from storage.objects o
  where o.bucket_id = 'report-files'
    and o.name like split_part(object_name, '/', 1) || '/' || split_part(object_name, '/', 2) || '/%';
$$;
revoke all on function public.report_file_count(text) from public, anon;
grant execute on function public.report_file_count(text) to authenticated;

drop policy if exists "Report readers see report files" on storage.objects;
create policy "Report readers see report files" on storage.objects for select to authenticated
using (bucket_id = 'report-files' and public.report_file_ok(name));
drop policy if exists "Report writers add report files" on storage.objects;
create policy "Report writers add report files" on storage.objects for insert to authenticated
with check (bucket_id = 'report-files' and public.report_file_ok(name) and public.report_file_count(name) < 5);
drop policy if exists "Report writers remove report files" on storage.objects;
create policy "Report writers remove report files" on storage.objects for delete to authenticated
using (bucket_id = 'report-files' and public.report_file_ok(name));
