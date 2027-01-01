# The Osaka sandbox

A second restaurant, "Osaka - Miami (Sandbox)", where the restaurant's managers can use HEAT for real without touching
Osaka - Miami. It is a normal restaurant: invitations, emails, chat, files and AI all work.

## Set it up

1. In `supabase/osaka-sandbox.sql`, write the owner's email (someone with a HEAT account) and run it once. It only reads
   Osaka - Miami.
2. Copy the photos: deploy the function below in Supabase (Edge Functions), open its address once and check that
   `failed` is 0. Then replace its code with `Deno.serve(() => new Response("Closed", {status: 410}));`.
3. As the owner, open Team > Invite and invite each manager. When they have joined, open their name and choose what they
   can change.

## What is real and what is made up

Dishes, photos, allergens, quizzes, words, standards, story, side work jobs and the floor map are Osaka's. The team,
their shifts, results, reports and sales are made up. Anything the managers do there is real for the sandbox: if they
invite someone, that person gets the invitation.

## Remove it

Run `supabase/osaka-sandbox-cleanup.sql`, then delete the sandbox's folder in Storage > menu-photos.

## The photo copier

```ts
// One job: put the photos the Osaka sandbox uses inside the sandbox's own folder, copied from Osaka - Miami's.
// It takes no input, never changes or deletes an original, and copying twice does nothing, so opening it again is
// harmless. Replace it with the closed version once every photo is there.
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const places = await db.from("restaurants").select("id, name").in("name", ["Osaka - Miami", "Osaka - Miami (Sandbox)"]);
  const from = places.data?.filter((r) => r.name === "Osaka - Miami") ?? [];
  const to = places.data?.filter((r) => r.name === "Osaka - Miami (Sandbox)") ?? [];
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
