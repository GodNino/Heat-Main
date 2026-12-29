// Side work notifications that go out on their own (Dec 2026; the rules are in lib/sidework-alerts.ts):
//   * when the doors open, each person's During service reminder ("Your station: Coffee station");
//   * two hours before the doors, a word to the managers when the side work isn't approved yet.
//
// The database calls this every five minutes (105): it can't wait for a daily cron. Each notification is claimed in
// sidework_notices first, so it goes out once even if two calls overlap. Whoever calls must know the key the database
// made for itself (server_keys) or Vercel's CRON_SECRET. Until 105 is run, or without the keys in Vercel, nothing
// is sent.
import { createClient } from "@supabase/supabase-js";
import { timingSafeEqual } from "node:crypto";
import webpush from "web-push";
import { approveSideworkMessage, shiftReminderMessage } from "@/lib/push-messages";
import { sendPush } from "@/lib/push-send";
import { readServices } from "@/lib/services";
import { alertsDue, shiftWorks, type SideworkAlert } from "@/lib/sidework-alerts";
import { realSteps } from "@/lib/sidework-times";
import { nightRole, type SideRoles } from "@/lib/sidework-plan";

type Settings = SideRoles & {restaurant_id: string; time_zone: string | null};
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!url || !serviceKey || !publicKey || !privateKey) return Response.json({configured: false});
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!given) return Response.json({error: "Not allowed."}, {status: 401});

  const db = createClient(url, serviceKey, {auth: {persistSession: false, autoRefreshToken: false}});
  const secret = process.env.CRON_SECRET;
  if (!secret || !same(given, secret)) {
    const key = await db.from("server_keys").select("key").eq("name", "sidework-alerts").maybeSingle();
    if (!key.data?.key || !same(given, key.data.key as string)) return Response.json({error: "Not allowed."}, {status: 401});
  }

  const at = new Date();
  const saved = await db.from("schedule_settings").select("*").limit(1000);
  if (saved.error) return Response.json({error: saved.error.message}, {status: 500});
  const due = ((saved.data ?? []) as (Settings & {services: unknown})[]).flatMap(row => {
    const settings: Settings = {...row, services: readServices(row.services)};
    const zone = row.time_zone || "America/New_York";
    return alertsDue(settings, zone, at).map(alert => ({alert, settings, zone, rid: row.restaurant_id}));
  });
  if (!due.length) return Response.json({due: 0, sent: 0});

  webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:hello@heatplatform.io", publicKey, privateKey);
  // Only the first call gets the claim: the table allows one row per restaurant, day, service and kind.
  const claim = async (rid: string, alert: SideworkAlert) => !(await db.from("sidework_notices").insert({restaurant_id: rid, service_date: alert.day, service: alert.service, kind: alert.kind})).error;
  const send = async (people: string[], message: (lang: string, user: string) => object, ttl: number) => {
    if (!people.length) return 0;
    const devices = await db.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth, lang").in("user_id", people);
    const gone: string[] = [];
    let sent = 0;
    await Promise.all((devices.data ?? []).map(async device => {
      const result = await sendPush(device, message(device.lang, device.user_id), ttl);
      if (result.ok) sent++; else if (result.gone) gone.push(device.id);
    }));
    if (gone.length) await db.from("push_subscriptions").delete().in("id", gone);
    return sent;
  };

  const results = await Promise.all(due.map(async ({alert, settings, zone, rid}) => {
    const [place, team, shift] = await Promise.all([
      db.from("restaurants").select("name, owner_id").eq("id", rid).maybeSingle(),
      db.from("restaurant_members").select("user_id, access").eq("restaurant_id", rid),
      db.from("checklist_shifts").select("id").eq("restaurant_id", rid).eq("shift_date", alert.day).eq("label", alert.service).neq("status", "draft").maybeSingle(),
    ]);
    if (place.error || team.error || shift.error || !place.data) return 0;
    const members = (team.data ?? []) as {user_id: string; access: string[] | null}[];
    const jobs = shift.data ? await db.from("checklist_assignments").select("user_id, title, steps, phase").eq("shift_id", shift.data.id).not("phase", "is", null).is("removed_at", null) : {data: [], error: null};
    if (jobs.error) return 0;
    const rows = (jobs.data ?? []) as {user_id: string | null; title: string; steps: string[]; phase: string}[];

    if (alert.kind === "doors") {
      const on = new Set([...members.map(m => m.user_id), place.data.owner_id as string]);
      const mine = new Map<string, {title: string; steps: string[]}[]>();
      for (const r of rows) if (r.phase === "during" && r.user_id && on.has(r.user_id)) mine.set(r.user_id, [...(mine.get(r.user_id) ?? []), r]);
      if (!mine.size || !(await claim(rid, alert))) return 0;
      return send([...mine.keys()], (lang, user) => { const list = mine.get(user) ?? [];
        return {...shiftReminderMessage(lang, list.map(j => j.title), list.flatMap(j => realSteps(j.title, j.steps ?? []))), url: `/app?open=sidework_during&r=${rid}`}; }, 2 * 3600);
    }

    // Not approved: only worth saying where side work is set up and servers or S.A.s are on this service.
    if (rows.length) return 0;
    const [setup, shifts] = await Promise.all([
      db.from("checklist_jobs").select("id", {count: "exact", head: true}).eq("restaurant_id", rid).eq("archived", false).not("phase", "is", null),
      db.from("schedule_shifts").select("starts_at, position").eq("restaurant_id", rid).eq("published", true).gte("starts_at", new Date(at.getTime() - 24 * 36e5).toISOString()).lt("starts_at", new Date(at.getTime() + 24 * 36e5).toISOString()),
    ]);
    if (!setup.count || !((shifts.data ?? []) as {starts_at: string; position: string}[]).some(s => nightRole(s.position, settings) && shiftWorks(s.starts_at, zone, alert, settings))) return 0;
    const managers = [...new Set([place.data.owner_id as string, ...members.filter(m => m.access?.includes("preshift")).map(m => m.user_id)])];
    if (!(await claim(rid, alert))) return 0;
    return send(managers, lang => ({...approveSideworkMessage(lang, place.data!.name as string, alert.service), url: `/app?open=sidework_approve&r=${rid}`}), 3600);
  }));
  return Response.json({due: due.length, sent: results.reduce((a, b) => a + b, 0)});
}
