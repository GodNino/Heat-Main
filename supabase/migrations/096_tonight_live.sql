-- Tonight, live (Dec 2026, docs/mockups/secciones-resumen.html): a manager's Sections screen updates on its own
-- when someone ticks a side work job on their phone or another manager changes a section. Realtime only sends a
-- row to people the table's select policy already lets read it (033 for side work, 050 for the floor plan).
-- Nothing is deleted or changed. Without this the screen still refreshes itself once a minute.
-- To undo: alter publication supabase_realtime drop table public.checklist_assignments, public.floor_plans;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'checklist_assignments') then
      alter publication supabase_realtime add table public.checklist_assignments;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'floor_plans') then
      alter publication supabase_realtime add table public.floor_plans;
    end if;
  end if;
end $$;
