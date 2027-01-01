-- Removes the sandbox that osaka-sandbox.sql made: the restaurant with everything in it, and its made-up people.
-- Real people who joined it keep their HEAT account and lose only this restaurant. Osaka - Miami is not touched.
-- Its files stay in storage, in the folders with the sandbox's id: note the id first (docs/osaka-sandbox.md).
-- Safe to run when there is nothing to remove.
begin;

delete from public.restaurants where name = 'Sandbox - Osaka Miami';
delete from auth.users where email like '%@sandbox.heat.invalid';

commit;
