-- Run once, after 075. Events (068), two small changes:
--   * Drafts are for managers. The team reads an event only once it is confirmed or cancelled; anyone
--     with Pre-shift access (who writes the BEOs) still reads every event, drafts included.
--   * Each event remembers when it was last sent to the team and which version went out
--     (sent_at, sent_version), so the screen can say "Sent to the team 4:12 pm · version 2" and
--     notice when the BEO changed after it was sent. Neither column starts a new version.
-- No event, payment or confirmation is changed by running this.
begin;

drop policy if exists "Team reads events" on public.events;
create policy "Team reads events" on public.events for select to authenticated
using (public.can_read_restaurant(restaurant_id) and (status <> 'draft' or public.can_manage(restaurant_id, 'preshift')));

alter table public.events add column if not exists sent_at timestamptz;
alter table public.events add column if not exists sent_version integer;

commit;
