// Emails a private event's quote to the client, with the PDF attached (088; mockup docs/mockups/eventos-presupuesto.html).
// It acts as the manager: their sign-in token goes to Supabase, so the database decides whether they can read this
// quote (managers with Pre-shift). The PDF is built here from what is saved, so the client gets exactly the saved
// quote. Same sender as invitations ("Osaka Miami vía HEAT"); replies go to the manager. Until RESEND_API_KEY is set,
// this answers {configured: false} and the screen offers the PDF and the manager's own email app instead.
import { createClient } from "@supabase/supabase-js";
import { inviteSender } from "@/lib/invite-email";
import { claimRequest } from "@/lib/request-limit";
import { isEmail, quoteEmail, quotePrint, quoteTotals, readQuote, validLabel, type QuoteEvent } from "@/lib/event-quote";
import { quoteSheet } from "@/lib/sheets";

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

export async function POST(request: Request) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return Response.json({sent: false, configured: false});

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const {event: eventId, subject: askedSubject} = await request.json().catch(() => ({})) as {event?: string; subject?: string};
  if (!url || !key || !token || !eventId) return Response.json({error: "Missing event or sign-in."}, {status: 400});

  const db = createClient(url, key, {
    auth: {persistSession: false, autoRefreshToken: false},
    global: {headers: {Authorization: `Bearer ${token}`}},
  });
  const me = (await db.auth.getUser(token)).data.user;
  if (!me) return Response.json({error: "Please sign in again."}, {status: 401});

  const [found, ev] = await Promise.all([
    db.from("event_quotes").select("*").eq("event_id", eventId).maybeSingle(),
    db.from("events").select("restaurant_id, name, contact, starts_at, ends_at, guests, room, service_style, menu").eq("id", eventId).maybeSingle(),
  ]);
  if (found.error || !found.data || !ev.data) return Response.json({error: "Save the quote first, then send it."}, {status: 403});
  const quote = readQuote(found.data);
  const event = ev.data as QuoteEvent & {restaurant_id: string};
  const to = quote.client_email.trim();
  if (!isEmail(to)) return Response.json({error: "Add the client's email, then send it."}, {status: 400});
  // Never from a demo kitchen; not twice in two minutes; a daily limit (088). A trial restaurant sends at
  // most a few a day (099), so a free account can't be used to send mail from our domain.
  const place = await db.from("restaurants").select("name, trial_ends_at, demo_expires_at, is_demo").eq("id", event.restaurant_id).maybeSingle();
  const account = place.data as {name?: string; trial_ends_at?: string | null; demo_expires_at?: string | null; is_demo?: boolean} | null;
  if (!account || account.demo_expires_at || account.is_demo) {
    return Response.json({sent: false, configured: true, error: "The demo kitchen can't send emails. Start your own restaurant to send quotes."}, {status: 403});
  }
  if (!(await claimRequest(db, "quote_email", eventId))) {
    return Response.json({sent: false, configured: true, error: "It was just sent. Wait a couple of minutes before sending it again."}, {status: 429});
  }
  if (account.trial_ends_at && !(await claimRequest(db, "trial_email", eventId))) {
    return Response.json({sent: false, configured: true, error: "A trial restaurant can send 5 quotes a day. Try again tomorrow."}, {status: 429});
  }

  const [profile, payment, settings] = await Promise.all([
    db.from("member_profiles").select("display_name").eq("restaurant_id", event.restaurant_id).eq("user_id", me.id).maybeSingle(),
    db.from("event_payments").select("minimum_spend, deposit").eq("event_id", eventId).maybeSingle(),
    db.from("schedule_settings").select("time_zone").eq("restaurant_id", event.restaurant_id).maybeSingle(),
  ]);
  const restaurant = account.name ?? "Your restaurant";
  const manager = ((profile.data?.display_name as string | undefined) || me.email?.split("@")[0] || "Your event manager").slice(0, 60);
  const timeZone = (settings.data?.time_zone as string | undefined) || "America/New_York";
  const input = quotePrint(event, quote, payment.data as {minimum_spend: number | null; deposit: number | null} | null, restaurant, timeZone);
  const pdf = quoteSheet(input, {restaurant});
  const total = quoteTotals(quote, event.guests).total;
  const mail = quoteEmail({restaurant, event: event.name, day: input.day, manager, quote, total, validUntil: validLabel(quote.valid_until)});
  const subject = (askedSubject ?? "").replace(/[\r\n]/g, " ").trim().slice(0, 160) || mail.subject;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json"},
    body: JSON.stringify({
      from: inviteSender(restaurant, "en", process.env.INVITES_FROM ?? "invites@heatplatform.io"),
      to: [to],
      reply_to: me.email ? [me.email] : undefined,
      subject,
      html: mail.html,
      text: mail.text,
      attachments: [{filename: pdf.filename, content: toBase64(pdf.bytes)}],
    }),
  });
  if (!response.ok) return Response.json({sent: false, configured: true, error: "The email service didn't accept it. Try again in a minute, or download the PDF instead."}, {status: 502});
  const sent = await db.from("event_quote_sends").insert({event_id: eventId, restaurant_id: event.restaurant_id, to_email: to, total}).select("id, to_email, total, sent_at").maybeSingle();
  return Response.json({sent: true, configured: true, send: sent.data ?? null});
}
