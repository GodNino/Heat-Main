// Restaurants that left (101), once a day from Vercel Cron (vercel.json): 90 days after HEAT marks one closed,
// or 60 days after a free trial ended with nobody signing in, its files and then all its records are deleted.
//
// Nothing is deleted until DATA_CLEANUP=on is set in Vercel: until then the answer only lists what is due, so
// it can be checked first. Runs with the server's own key, so only Vercel Cron may call it (CRON_SECRET), the
// same as /api/chat-cleanup. At most 3 restaurants a day, so a mistake can be noticed and stopped.
import { createClient } from "@supabase/supabase-js";

const PER_DAY = 3;

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.CRON_SECRET;
  if (!url || !serviceKey || !secret) return Response.json({configured: false});
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({error: "Not allowed."}, {status: 401});

  const db = createClient(url, serviceKey, {auth: {persistSession: false, autoRefreshToken: false}});
  const due = await db.rpc("restaurants_to_erase");
  if (due.error) return Response.json({error: due.error.message}, {status: 500});
  const list = (due.data ?? []) as {id: string; name: string; reason: string; since: string}[];
  if (process.env.DATA_CLEANUP !== "on") return Response.json({on: false, due: list});

  const erased: string[] = [];
  for (const restaurant of list.slice(0, PER_DAY)) {
    // Files first. A few rounds of 500; a restaurant with more finishes the next day.
    for (let round = 0; round < 6; round++) {
      const found = await db.rpc("restaurant_storage", {rid: restaurant.id, max_rows: 500});
      if (found.error) return Response.json({error: found.error.message, erased}, {status: 500});
      const files = (found.data ?? []) as {bucket_id: string; name: string}[];
      if (!files.length) break;
      for (const bucket of new Set(files.map(f => f.bucket_id))) {
        const gone = await db.storage.from(bucket).remove(files.filter(f => f.bucket_id === bucket).map(f => f.name));
        if (gone.error) return Response.json({error: gone.error.message, erased}, {status: 500});
      }
    }
    // The database refuses while a file is left, and unless the restaurant is still due.
    const gone = await db.rpc("erase_restaurant", {rid: restaurant.id});
    if (gone.error) { console.error("data-cleanup", restaurant.id, gone.error.message); continue; }
    erased.push(restaurant.id);
  }
  return Response.json({on: true, erased, left: list.length - erased.length});
}
