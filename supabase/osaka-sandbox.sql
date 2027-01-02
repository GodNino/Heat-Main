-- A second "Osaka - Miami" for the restaurant's managers to try HEAT for real, without touching the first one.
-- Run once in the Supabase SQL editor, after writing the owner's email below. Remove it all with
-- osaka-sandbox-cleanup.sql.
--
-- It is a normal restaurant, not a demo copy: inviting people, emails, chat, files and AI all work, and nothing
-- expires by itself. The owner below invites the managers from Team and gives each one what they can change.
--
--   * Copied from Osaka - Miami: dishes, sections, categories, card fields, quizzes, words, standards, story,
--     side work jobs, floor map and schedule settings. Photos keep their names inside the new restaurant's own
--     folder; the files themselves are copied apart (see docs/osaka-sandbox.md).
--   * Made up: 20 people who can't sign in or receive mail (@sandbox.heat.invalid), their schedule (two weeks
--     back, five ahead), the last two weeks of reports, quizzes and side work, and the sections, side work and
--     pre-shift of the next six dinners. Lunches and later nights are left for the managers to do.
--   * Not copied: real people, chats, files, notes, reports, events and requests.
--
-- Osaka - Miami is only read.
begin;

do $$
declare
  owner_email text := 'YOUR-OWNER-EMAIL';
  src uuid; rid uuid := gen_random_uuid(); owner uuid; tz text := 'America/New_York';
  today date; d date; i int; n int; k int; uid uuid;
  ids uuid[] := '{}'; names text[] := '{}'; roles text[] := '{}';
  servers uuid[]; sas uuid[]; plan jsonb; shift uuid; note_id uuid; job record; item record; helper int;
  total int; good int; questions jsonb;
  notes text[] := array['Push the specials early. Check every table for allergies before you ring.',
    'Busy second seating. Water and oshibori down in the first two minutes.',
    'New faces on the floor tonight: help them with table numbers.',
    'Read the allergen chips before you answer a guest. If you are not sure, ask the kitchen.'];
  -- Position of the first and last of each group matters below: servers 2-8 (2 and 3 work days), S.A.s 9-12 (9 works days).
  people jsonb := '[["Paula Medina","Manager"],["Nina Salas","Server"],["Bruno Reyes","Server"],["Carla Vidal","Server"],
    ["Hugo Lara","Server"],["Jimena Solis","Server"],["Oscar Pinto","Server"],["Noel Bravo","Server"],
    ["Marta Leon","Server assistant"],["Ivan Cruz","Server assistant"],["Rita Campos","Server assistant"],["Pablo Nieto","Server assistant"],
    ["Clara Ibarra","Bartender"],["Sergio Mora","Bartender"],["Alma Rios","Host"],["Luis Serra","Host"],["Teo Vargas","Runner"],
    ["Kenta Abe","Sushi Chef"],["Rosa Luna","Line Cook"],["Julio Arce","Prep Cook"]]';
begin
  select id into src from public.restaurants where name = 'Osaka - Miami' and demo_expires_at is null and not is_demo;
  if src is null then raise exception 'There is no restaurant called Osaka - Miami.'; end if;
  select id into owner from auth.users where lower(email) = lower(owner_email);
  if owner is null then raise exception 'Write the owner''s email: nobody has that account.'; end if;
  if exists (select 1 from public.restaurants where name = 'Sandbox - Osaka Miami') then
    raise exception 'The sandbox is already there. Run osaka-sandbox-cleanup.sql first to start again.';
  end if;
  today := (now() at time zone tz)::date;
  insert into public.restaurants(id, owner_id, name) values (rid, owner, 'Sandbox - Osaka Miami');
  -- The quiz builder and a few checks ask who is doing this: for this script, the new restaurant's owner.
  perform set_config('request.jwt.claim.sub', owner::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', owner, 'role', 'authenticated')::text, true);

  -- What Osaka has written down. A copied row keeps everything except its restaurant, its id and who made it.
  insert into public.menu_sections select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid))).* from public.menu_sections x where restaurant_id = src;
  insert into public.menu_categories select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid()))).* from public.menu_categories x where restaurant_id = src;
  insert into public.card_fields select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid))).* from public.card_fields x where restaurant_id = src;
  insert into public.menu_items select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', md5(rid::text || x.id)::uuid,
      'photo_path', rid::text || substr(x.photo_path, 37), 'video_path', null, 'video_seconds', null, 'video_by', null,
      'details', case when x.details ? 'reviewed_by' then x.details || '{"reviewed_by":"Kitchen"}' else x.details end))).*
    from public.menu_items x where restaurant_id = src and archived_at is null;
  insert into public.menu_quiz_edits(menu_item_id, questions) select md5(rid::text || q.menu_item_id)::uuid, q.questions
    from public.menu_quiz_edits q join public.menu_items m on m.id = q.menu_item_id where m.restaurant_id = src and m.archived_at is null;
  insert into public.glossary_terms select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid(), 'created_by', owner,
      'photo_path', case when coalesce(x.photo_path, '') = '' then x.photo_path else rid::text || substr(x.photo_path, 37) end))).* from public.glossary_terms x where restaurant_id = src;
  insert into public.sops select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid(), 'created_by', owner,
      'photo_path', case when coalesce(x.photo_path, '') = '' then x.photo_path else rid::text || substr(x.photo_path, 37) end))).* from public.sops x where restaurant_id = src;
  insert into public.story_topics select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid(), 'created_by', owner,
      'photo_path', case when coalesce(x.photo_path, '') = '' then x.photo_path else rid::text || substr(x.photo_path, 37) end))).* from public.story_topics x where restaurant_id = src;
  insert into public.checklist_jobs select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid(), 'created_by', owner))).* from public.checklist_jobs x where restaurant_id = src and not archived;
  insert into public.running_sidework_lists select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'id', gen_random_uuid(), 'created_by', owner))).* from public.running_sidework_lists x where restaurant_id = src;
  -- Without the tracing photo behind the map: that file belongs to the real restaurant.
  insert into public.floor_maps select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'updated_by', owner, 'layout', x.layout - 'background'))).* from public.floor_maps x where restaurant_id = src;
  insert into public.schedule_settings select (jsonb_populate_record(x, jsonb_build_object('restaurant_id', rid, 'updated_by', owner))).* from public.schedule_settings x where restaurant_id = src;

  -- The team: accounts with no password and no mailbox. Nobody here can change anything, so no report is emailed to them.
  for i in 1..20 loop
    uid := gen_random_uuid(); ids := ids || uid; names := names || (people->(i-1)->>0); roles := roles || (people->(i-1)->>1);
    insert into auth.users(instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated',
      lower(replace(names[i], ' ', '.')) || '@sandbox.heat.invalid', '{"provider":"email","providers":["email"]}',
      jsonb_build_object('display_name', names[i], 'sandbox', true), now(), now(), '', '', '', '');
    insert into public.restaurant_members(restaurant_id, user_id) values (rid, uid);
    insert into public.member_profiles(restaurant_id, user_id, display_name, role) values (rid, uid, names[i], roles[i])
      on conflict (restaurant_id, user_id) do update set display_name = excluded.display_name, role = excluded.role;
    -- Everyone finished training a while ago, except the last S.A., who started this week.
    insert into public.member_training(restaurant_id, user_id, starts_on, live_on)
    values (rid, uid, case when i = 12 then today - 3 else today - 120 end, case when i = 12 then today + 11 else today - 106 end)
      on conflict (restaurant_id, user_id) do update set starts_on = excluded.starts_on, live_on = excluded.live_on;
  end loop;

  -- The schedule: five days a week each, published. Two servers and one S.A. work the day, the rest the night.
  insert into public.schedule_shifts(restaurant_id, user_id, position, starts_at, ends_at, published, created_by)
  select rid, ids[g], roles[g],
    (day::date + case when g in (2, 3, 9) then time '11:00' when g = 1 then time '14:30' when g >= 18 then time '14:00' else time '16:30' end) at time zone tz,
    (day::date + case when g in (2, 3, 9) then time '17:00' when g >= 18 then time '22:30' else time '23:30' end) at time zone tz, true, owner
  from generate_series(today - 14, today + 35, interval '1 day') day cross join generate_series(1, 20) g
  where (extract(dow from day)::int + g) % 7 > 1 or (g = 1 and day::date = today);

  for d in select generate_series(today - 14, today + 6, interval '1 day')::date loop
    select array_agg(s.user_id order by array_position(ids, s.user_id)) filter (where s.position = 'Server'),
           array_agg(s.user_id order by array_position(ids, s.user_id)) filter (where s.position = 'Server assistant')
      into servers, sas from public.schedule_shifts s
      where s.restaurant_id = rid and (s.starts_at at time zone tz)::date = d and (s.starts_at at time zone tz)::time >= '16:00';
    n := least(coalesce(cardinality(servers), 0), 5);

    -- Dinner's sections: the map's tables in number order, shared out among tonight's servers. The bar and the
    -- host stand aren't tables, and the last four stay free, so there is room to give someone new a section.
    if n > 0 then
      select jsonb_agg(jsonb_build_object('section', part::text, 'where', wh, 'tables', tabs, 'task', '',
          'server_id', servers[part], 'server_name', names[array_position(ids, servers[part])],
          'sa', case when coalesce(cardinality(sas), 0) = 0 then '[]'::jsonb else jsonb_build_array(jsonb_build_object(
            'id', sas[1 + (part - 1) % cardinality(sas)], 'name', names[array_position(ids, sas[1 + (part - 1) % cardinality(sas)])])) end) order by part)
        into plan
      from (select part, jsonb_agg(id order by place) tabs, left(string_agg(coalesce(nullif(label, ''), id), ', ' order by place), 200) wh
            from (select t->>'id' id, t->>'label' label, row_number() over w place, ntile(n) over w part
                  from public.floor_maps m, jsonb_array_elements(m.layout->'tables') t where m.restaurant_id = rid
                    and coalesce(t->>'shape', '') not in ('bar', 'host') and t->>'id' not in (
                      select f->>'id' from public.floor_maps g, jsonb_array_elements(g.layout->'tables') f
                      where g.restaurant_id = rid and f->>'group' is null and coalesce(f->>'shape', '') not in ('bar', 'host')
                      order by length(f->>'id') desc, f->>'id' desc limit 4)
                  window w as (order by (t->>'group') is not null, length(t->>'id'), t->>'id')) x group by part) y;
      if plan is not null then
        insert into public.floor_plans(restaurant_id, service_date, service, rows, updated_by, posted_at)
        values (rid, d, 'Dinner', plan, owner, least(now(), (d + time '15:30') at time zone tz));
      end if;
    end if;

    -- Dinner's side work: each job to the next server or S.A., "everyone" jobs to all of them.
    insert into public.checklist_shifts(restaurant_id, shift_date, label, status, posted_at, created_by)
    values (rid, d, 'Dinner', 'posted', least(now(), (d + time '15:30') at time zone tz), owner) returning id into shift;
    insert into public.checklist_floor(shift_id, restaurant_id, user_id) select shift, rid, unnest(coalesce(servers, '{}') || coalesce(sas, '{}'));
    k := 0;
    for job in select * from public.checklist_jobs j where j.restaurant_id = rid and j.phase is not null
        and (cardinality(j.days) = 0 or extract(dow from d)::int = any(j.days)) order by j.phase, j.sort_order loop
      for helper in 1..case when job.who = 'all' then cardinality(case when job.role = 'sa' then sas else servers end) else 1 end loop
        k := k + 1;
        uid := case when job.role = 'sa' and coalesce(cardinality(sas), 0) > 0 then sas[1 + k % cardinality(sas)]
                    when coalesce(cardinality(servers), 0) > 0 then servers[1 + k % cardinality(servers)] end;
        insert into public.checklist_assignments(shift_id, restaurant_id, job_id, title, steps, user_id, phase, sort_order, done_at)
        values (shift, rid, job.id, job.name, job.steps, uid, job.phase, k,
          case when d < today then (d + time '23:00') at time zone tz end);
      end loop;
    end loop;

    -- Pre-shift: a note and three dishes to push. It has no list of readers, so whoever is invited later sees it too.
    insert into public.shift_notes(restaurant_id, service_date, note, posted_by) values (rid, d, notes[1 + (d - date '2026-01-01') % 4], owner) returning id into note_id;
    insert into public.shift_focus_items(shift_note_id, menu_item_id, sort_order)
    select note_id, id, row_number() over (order by pick) from (
      select m.id, md5(d::text || m.id) pick from public.menu_items m where m.restaurant_id = rid and m.content_type = 'food' order by 2 limit 3) q;
    -- Every past dinner has its report. Today's is for the managers to write.
    if d < today then
      insert into public.shift_reports(restaurant_id, service_date, label, mood, covers, sales, issues, low_stock, shoutouts, next_shift, notes, submitted_by, submitted_at)
      values (rid, d, 'Dinner', (array['ok','great','ok','rough'])[1 + (d - date '2026-01-01') % 4],
        130 + 12 * extract(dow from d)::int + (d - date '2026-01-01') % 9, (130 + 12 * extract(dow from d)::int) * 92,
        case (d - date '2026-01-01') % 4 when 3 then '[{"kind":"complaint","note":"Table 23 waited 30 minutes for the robata. Dessert on us."}]'::jsonb
          when 1 then '[{"kind":"equipment","note":"The ice machine stopped at 8 pm. Service is booked."}]'::jsonb else '[]'::jsonb end,
        case when (d - date '2026-01-01') % 3 = 0 then 'Uni, yuzu' else '' end,
        case when (d - date '2026-01-01') % 2 = 0 then 'Carla ran the twelve-top alone.' else 'Ivan kept the patio moving.' end,
        '', 'Sample report: these numbers are made up.', ids[1], (d + time '23:45') at time zone tz);
    end if;
  end loop;

  -- Waiting for a manager: one person wants two days off, another wants to give up a shift.
  insert into public.time_off_requests(restaurant_id, user_id, starts_on, ends_on, note) values (rid, ids[5], today + 16, today + 17, 'My sister''s wedding');
  insert into public.shift_changes(restaurant_id, kind, shift_id, requested_by, note)
  select rid, 'release', s.id, s.user_id, 'I have an exam that day' from public.schedule_shifts s
  where s.restaurant_id = rid and s.user_id = ids[6] and s.starts_at > now() + interval '4 days' order by s.starts_at limit 1;

  -- Training: most of the floor has taken quizzes on real cards this month; the new S.A. hasn't started.
  for i in 2..20 loop
    continue when i = 12;
    for item in select m.id, m.updated_at, row_number() over (order by md5(m.id::text || i)) nth from public.menu_items m
        where m.restaurant_id = rid and m.content_type = 'food' order by 3 limit 3 + i % 6 loop
      questions := public.build_menu_quiz(item.id)->'questions';
      total := least(coalesce(jsonb_array_length(questions), 0), 30);
      continue when total = 0;
      good := greatest(0, total - (i + item.nth::int) % 4);
      insert into public.quiz_attempts(user_id, menu_item_id, menu_updated_at, answers, correct, total, questions, created_at)
      select ids[i], item.id, item.updated_at,
        array(select case when q < good then (questions->q->>'correct')::int
          else ((questions->q->>'correct')::int + 1) % greatest(jsonb_array_length(questions->q->'options'), 2) end from generate_series(0, total - 1) q),
        good, total, questions, now() - make_interval(days => (i + item.nth::int * 2) % 13, hours => 5);
    end loop;
  end loop;

  raise notice 'Sandbox ready: %', rid;
end $$;

commit;
