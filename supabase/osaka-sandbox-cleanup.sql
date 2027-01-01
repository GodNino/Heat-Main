-- Removes the sandbox that osaka-sandbox.sql made: the restaurant with everything in it, and its made-up people.
-- Real people who joined it keep their HEAT account and lose only this restaurant. Osaka - Miami is not touched.
-- Its photos stay in storage, in the folder with the sandbox's id: delete that folder in Storage > menu-photos.
-- Safe to run when there is nothing to remove.
begin;

delete from public.restaurants where name = 'Osaka - Miami (Sandbox)';
delete from auth.users where email like '%@sandbox.heat.invalid';

commit;
