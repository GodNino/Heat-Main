-- Run once, after 077. Services: which meals a restaurant serves (Lunch, Brunch, Dinner), on which days, and
-- when each opens. Set in Schedule > Settings > Services. The dashboard's "Before the shift" card, Tonight,
-- Side work and Sections follow it. It replaces the single "Dinner starts at" hour (063), which stays as it is
-- and keeps being used by any restaurant that hasn't saved its services yet.
--
-- The shape, one entry per service, all three optional:
--   {"Lunch":  {"on": true, "days": [1,2,3,4,5], "opens": "11:30"},
--    "Brunch": {"on": true, "days": [0,6],       "opens": "10:30"},
--    "Dinner": {"on": true, "days": [0,1,2,3,4,5,6], "opens": "17:00"}}
-- (days: 0 = Sunday ... 6 = Saturday). Left empty (null), nothing changes for the restaurant.
--
-- Who can change it is unchanged: the same people who can change the schedule settings (044).
-- Nothing is dropped and no existing row changes.
begin;

alter table public.schedule_settings add column if not exists services jsonb
  check (services is null or (jsonb_typeof(services) = 'object' and (services - array['Lunch', 'Brunch', 'Dinner']) = '{}'::jsonb));

commit;
