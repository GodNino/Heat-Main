# The Osaka sandbox

A second restaurant, "Sandbox - Osaka Miami", where the restaurant's managers can use HEAT for real without touching
Osaka - Miami. It is a normal restaurant: invitations, emails, chat, files and AI all work.

## Set it up

1. In `supabase/osaka-sandbox.sql`, write the owner's email (someone with a HEAT account) and run it once. It only reads
   Osaka - Miami.
2. Copy the photos: write a one-time key in the function below, deploy it in Supabase (Edge Functions) without the JWT
   check, open its address once with `?key=` and that key, and check that `failed` is 0. Then replace its code with `Deno.serve(() => new Response("Closed", {status: 410}));`.
3. As the owner, open Team > Invite and invite each manager by email, with the position Manager. When they have joined,
   open their name and choose what they can change.

## What is real and what is made up

Dishes, photos, allergens, quizzes, words, standards, story, side work jobs and the floor map are Osaka's. The team,
their shifts, results, reports and sales are made up. Anything the managers do there is real for the sandbox: if they
invite someone, that person gets the invitation.

The guided tour opens by itself the first time each person comes in, with something to try on every screen. It changes
when they get access, and Settings > Take the tour opens it again.

Good to know:

- Someone who is also in the real Osaka - Miami has both in the menu, and HEAT opens the one they used last. Tell them
  to check the name at the top before they post: what they do in the other one is real.
- The order of a manager's Dashboard cards belongs to the person, so changing it here changes it in the real one too.

## Remove it

Note the sandbox's id (`select id from restaurants where name = 'Sandbox - Osaka Miami'`), run
`supabase/osaka-sandbox-cleanup.sql`, then delete the folder with that id in Storage: menu-photos, menu-videos and
restaurant-files.

## The photo copier

```ts
// One job: put the photos the Osaka sandbox uses inside the sandbox's own folder, copied from Osaka - Miami's.
// It needs the one-time key, never changes or deletes an original, and copying twice does nothing, so opening it again is
// harmless. Replace it with the closed version once every photo is there.
import { createClient } from "npm:@supabase/supabase-js@2";

const KEY = "WRITE-A-LONG-RANDOM-KEY";

Deno.serve(async (request) => {
  if (new URL(request.url).searchParams.get("key") !== KEY) return new Response("Closed", { status: 403 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const places = await db.from("restaurants").select("id, name").in("name", ["Osaka - Miami", "Sandbox - Osaka Miami"]);
  const from = places.data?.filter((r) => r.name === "Osaka - Miami") ?? [];
  const to = places.data?.filter((r) => r.name === "Sandbox - Osaka Miami") ?? [];
  if (from.length !== 1 || to.length !== 1) return Response.json({ error: "The sandbox isn't there yet." }, { status: 409 });
  const [source, target] = [from[0].id as string, to[0].id as string];
  const paths = new Set<string>();
  for (const table of ["menu_items", "glossary_terms", "sops", "story_topics"]) {
    const rows = await db.from(table).select("photo_path").eq("restaurant_id", target).like("photo_path", `${target}/%`);
    if (rows.error) return Response.json({ error: `Could not read ${table}.` }, { status: 500 });
    for (const row of rows.data) paths.add(row.photo_path as string);
  }
  const waiting = [...paths], failed: string[] = [];
  let copied = 0, already = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let path = waiting.pop(); path; path = waiting.pop()) {
      const done = await db.storage.from("menu-photos").copy(source + path.slice(36), path);
      if (!done.error) copied++;
      else if (/exist|duplicate/i.test(done.error.message)) already++;
      else failed.push(done.error.message);
    }
  }));
  return Response.json({ photos: paths.size, copied, already, failed: failed.length, why: [...new Set(failed)].slice(0, 3) });
});
```
