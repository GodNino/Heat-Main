-- Run once, after migration 105 and once its code is live. Every five minutes the database asks HEAT's server to look
-- whether a side work notification is due (app/api/sidework-alerts): the During reminder when the doors open, and a
-- word to the managers two hours before if the side work isn't approved. The server decides; nothing about anyone is
-- sent from here. It's outside migrations because the test database has no clock.
--
-- To stop it: select cron.unschedule('sidework-alerts');
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('sidework-alerts', '*/5 * * * *', $$
  delete from public.sidework_notices where service_date < current_date - 14;
  select net.http_post(
    url := 'https://www.heatplatform.io/api/sidework-alerts',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || (select key from public.server_keys where name = 'sidework-alerts')),
    body := '{}'::jsonb
  );
$$);
