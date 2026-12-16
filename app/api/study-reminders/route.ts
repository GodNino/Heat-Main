// Assigned study, the day before it's due (Dec 2026): once a day from Vercel Cron (vercel.json), everyone with a
// dish due tomorrow (in the restaurant's own time zone) and not passed yet gets one notification naming those dishes.
// A pass counts only if it came after the dish was assigned, on the dish's current quiz, at 80% or better.
//
// Runs with the server's own Supabase key, so only Vercel Cron may call it: Vercel sends
// "Authorization: Bearer <CRON_SECRET>". Needs CRON_SECRET, SUPABASE_SERVICE_ROLE_KEY and the VAPID keys in
// Vercel; until then it answers {configured: false} and nothing is sent.
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";
import { studyDueMessage } from "@/lib/push-messages";
import { dayIn, isDone, type Assignment, type Attempt } from "@/lib/study-due";

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const secret = process.env.CRON_SECRET;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!url || !serviceKey || !secret || !publicKey || !privateKey) return Response.json({configured: false});
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({error: "Not allowed."}, {status: 401});

  const db = createClient(url, serviceKey, {auth: {persistSession: false, autoRefreshToken: false}});
  // Tomorrow is a day or two from today in UTC, whatever the time zone: look at that window, then per restaurant.
  const from = dayIn("UTC", 0), to = dayIn("UTC", 2);
  const due = await db.from("assignments").select("id, restaurant_id, user_id, menu_item_id, due_on, created_at").gte("due_on", from).lte("due_on", to).limit(5000);
  if (due.error) return Response.json({error: due.error.message}, {status: 500});
  const rows = (due.data ?? []) as Assignment[];
  if (!rows.length) return Response.json({people: 0, sent: 0});

  const rids = [...new Set(rows.map(r => r.restaurant_id))];
  const [zones, places, members, items] = await Promise.all([
    db.from("schedule_settings").select("restaurant_id, time_zone").in("restaurant_id", rids),
    db.from("restaurants").select("id, name, owner_id").in("id", rids),
    db.from("restaurant_members").select("restaurant_id, user_id").in("restaurant_id", rids),
    db.from("menu_items").select("id, name, updated_at").in("id", [...new Set(rows.map(r => r.menu_item_id))]),
  ]);
  if (zones.error || places.error || members.error || items.error) return Response.json({error: (zones.error ?? places.error ?? members.error ?? items.error)!.message}, {status: 500});
  const zoneOf = (rid: string) => (zones.data ?? []).find(z => z.restaurant_id === rid)?.time_zone || "America/New_York";
  const onTeam = (rid: string, uid: string) => (members.data ?? []).some(m => m.restaurant_id === rid && m.user_id === uid) || (places.data ?? []).some(p => p.id === rid && p.owner_id === uid);
  const tomorrow = rows.filter(r => r.due_on === dayIn(zoneOf(r.restaurant_id), 1) && onTeam(r.restaurant_id, r.user_id));
  if (!tomorrow.length) return Response.json({people: 0, sent: 0});

  const attempts = await db.from("quiz_attempts").select("user_id, menu_item_id, correct, total, menu_updated_at, created_at")
    .in("user_id", [...new Set(tomorrow.map(r => r.user_id))]).in("menu_item_id", [...new Set(tomorrow.map(r => r.menu_item_id))]);
  if (attempts.error) return Response.json({error: attempts.error.message}, {status: 500});
  const itemOf = (id: string) => (items.data ?? []).find(i => i.id === id);
  const open = tomorrow.filter(r => !isDone(r, (attempts.data ?? []) as Attempt[], itemOf(r.menu_item_id)?.updated_at));

  // One notification per person and restaurant, naming the dishes.
  const groups = new Map<string, Assignment[]>();
  for (const r of open) { const k = `${r.restaurant_id}:${r.user_id}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  if (!groups.size) return Response.json({people: 0, sent: 0});
  const devices = await db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth, lang").in("user_id", [...new Set(open.map(r => r.user_id))]);
  if (devices.error) return Response.json({error: devices.error.message}, {status: 500});

  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:hello@heatplatform.io", publicKey, privateKey);
  const gone: string[] = [];
  let sent = 0;
  await Promise.all([...groups.values()].flatMap(list => {
    const place = (places.data ?? []).find(p => p.id === list[0].restaurant_id)?.name ?? "HEAT";
    const dishes = list.map(r => itemOf(r.menu_item_id)?.name ?? "").filter(Boolean);
    return (devices.data ?? []).filter(d => d.user_id === list[0].user_id).map(async device => {
      try {
        await webpush.sendNotification({endpoint: device.endpoint, keys: {p256dh: device.p256dh, auth: device.auth}}, JSON.stringify(studyDueMessage(device.lang, place, dishes)), {TTL: 12 * 3600});
        sent++;
      } catch (error) {
        const status = (error as {statusCode?: number}).statusCode;
        if (status === 404 || status === 410) gone.push(device.id);
      }
    });
  }));
  if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
  return Response.json({people: groups.size, sent});
}
