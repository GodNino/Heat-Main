// The quote a manager sends a client for a private event (088; mockup docs/mockups/eventos-presupuesto.html).
// Pure, so the screen, the PDF, the email route and the tests all count the same way.
// Everything is per event: each price line is per guest (its quantity follows the event's guests) or per item
// (the manager types the quantity); the service charge is a percentage of the subtotal; the sales tax is a
// percentage of the subtotal plus the service charge. Either percentage can be 0.
import { readContact } from "./event-contact.ts";

export type QuoteLine = {what: string; per: "guest" | "item"; qty: number; price: number};
export type Quote = {
  client_name: string; client_email: string; company: string; valid_until: string | null;
  lines: QuoteLine[]; service_pct: number; tax_pct: number; note: string; terms: string;
};

const num = (v: unknown, max: number) => { const n = Number(v); return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : 0; };
const text = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);

// Whatever the database or the screen holds, made safe to count and print.
export function readQuote(row: Partial<Record<keyof Quote, unknown>> | null | undefined): Quote {
  const lines = Array.isArray(row?.lines) ? row!.lines as unknown[] : [];
  return {
    client_name: text(row?.client_name, 120), client_email: text(row?.client_email, 254), company: text(row?.company, 120),
    valid_until: typeof row?.valid_until === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.valid_until) ? row.valid_until : null,
    lines: lines.slice(0, 40).map(l => {
      const o = (l ?? {}) as Record<string, unknown>;
      return {what: text(o.what, 160), per: o.per === "guest" ? "guest" : "item", qty: Math.round(num(o.qty, 100000)), price: Math.round(num(o.price, 1000000) * 100) / 100};
    }),
    service_pct: num(row?.service_pct, 100), tax_pct: num(row?.tax_pct, 100), note: text(row?.note, 2000), terms: text(row?.terms, 4000),
  };
}

// How many of a line: a per-guest line always follows the event's guests.
export const qtyOf = (line: QuoteLine, guests: number) => line.per === "guest" ? Math.max(0, Math.round(guests)) : line.qty;
const cents = (n: number) => Math.round(n * 100) / 100;

export function quoteTotals(q: Quote, guests: number) {
  const amounts = q.lines.map(l => cents(qtyOf(l, guests) * l.price));
  const subtotal = cents(amounts.reduce((t, a) => t + a, 0));
  const service = cents(subtotal * q.service_pct / 100);
  const tax = cents((subtotal + service) * q.tax_pct / 100);
  return {amounts, subtotal, service, tax, total: cents(subtotal + service + tax)};
}

export const money = (n: number) => `$${n.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
// "7" or "8.25", never "7.00".
export const pct = (n: number) => `${Number(n.toFixed(2))}%`;
export const isEmail = (s: string) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(s.trim());

// A new quote for an event: the client from the event's contact line ("Laura Klein · (305) 555-0142"), one line
// per guest for the menu, and the terms the restaurant used last time (or none).
export function startQuote(contact: string, lastTerms = ""): Quote {
  const name = contact.split(/[·|,]/)[0]?.trim() ?? "";
  const email = contact.match(/[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+/)?.[0] ?? "";
  return {client_name: name.includes("@") ? "" : name.slice(0, 120), client_email: email, company: "", valid_until: null,
    lines: [{what: "Menu", per: "guest", qty: 0, price: 0}], service_pct: 0, tax_pct: 0, note: "", terms: lastTerms};
}

const escape = (s: string) => s.replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]!));
const headerSafe = (s: string) => s.replace(/[\r\n"<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

export type QuoteEmailInput = {restaurant: string; event: string; day: string; manager: string; quote: Quote; total: number; validUntil: string};

// The email the client gets, with the PDF attached. Everything a manager typed is escaped.
export function quoteEmail(m: QuoteEmailInput) {
  const first = m.quote.client_name.trim().split(/\s+/)[0] ?? "";
  const subject = headerSafe(`Your event quote from ${m.restaurant}${m.day ? ` · ${m.day}` : ""}`);
  const note = m.quote.note.trim();
  const para = (s: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.5">${escape(s).replace(/\n/g, "<br>")}</p>`;
  const html = `<!doctype html><html lang="en"><body style="margin:0;background:#F5F7FA;font-family:Helvetica,Arial,sans-serif;color:#101828">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #DFE5EE">
<tr><td style="padding:20px;border-bottom:1px solid #DFE5EE;font-size:20px;font-weight:700">${escape(m.restaurant)}</td></tr>
<tr><td style="padding:24px 20px">
${para(first ? `Hi ${first},` : "Hi,")}
${note ? para(note) : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #DFE5EE;border-bottom:1px solid #DFE5EE;margin:6px 0 16px">
<tr><td style="padding:10px 0;color:#5D6B82;font-size:14px">Event</td><td style="padding:10px 0;text-align:right;font-size:14px;font-weight:700">${escape(m.event)}</td></tr>
${m.day ? `<tr><td style="padding:10px 0;color:#5D6B82;font-size:14px;border-top:1px solid #DFE5EE">Date</td><td style="padding:10px 0;text-align:right;font-size:14px;font-weight:700;border-top:1px solid #DFE5EE">${escape(m.day)}</td></tr>` : ""}
<tr><td style="padding:10px 0;color:#5D6B82;font-size:14px;border-top:1px solid #DFE5EE">Total</td><td style="padding:10px 0;text-align:right;font-size:16px;font-weight:700;border-top:1px solid #DFE5EE">${money(m.total)}</td></tr>
${m.validUntil ? `<tr><td style="padding:10px 0;color:#5D6B82;font-size:14px;border-top:1px solid #DFE5EE">Valid until</td><td style="padding:10px 0;text-align:right;font-size:14px;font-weight:700;border-top:1px solid #DFE5EE">${escape(m.validUntil)}</td></tr>` : ""}
</table>
${para("The full quote is attached as a PDF. Reply to this email with any questions or changes.")}
${para(`${m.manager} · ${m.restaurant}`)}
</td></tr>
<tr><td style="padding:14px 20px;background:#F5F7FA;font-size:12px;color:#5D6B82">Sent with HEAT for ${escape(m.restaurant)}.</td></tr>
</table></td></tr></table></body></html>`;
  const text = [first ? `Hi ${first},` : "Hi,", "", ...(note ? [note, ""] : []), `Event: ${m.event}`, ...(m.day ? [`Date: ${m.day}`] : []), `Total: ${money(m.total)}`,
    ...(m.validUntil ? [`Valid until: ${m.validUntil}`] : []), "", "The full quote is attached as a PDF. Reply to this email with any questions or changes.", "", `${m.manager} · ${m.restaurant}`].join("\n");
  return {subject, html, text};
}

// What the printed quote needs, from the event, the quote and the payment. The screen and the email route both
// use this, so the PDF a manager downloads and the one the client gets are the same. Times are shown in
// `timeZone` (the restaurant's, on the server); in the browser it is left out and the phone's own zone is used.
export type QuoteEvent = {name: string; contact?: string; starts_at: string; ends_at: string; guests: number; room: string; service_style: string;
  menu: {course: string; items: {name: string}[]}[]};
export type QuotePayment = {minimum_spend: number | null; deposit: number | null} | null;

export function quoteDay(at: string, timeZone?: string) {
  return new Date(at).toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric", timeZone});
}
const quoteHour = (at: string, timeZone?: string) => new Date(at).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit", timeZone});
export const validLabel = (date: string | null) => date ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", {month: "long", day: "numeric", year: "numeric", timeZone: "UTC"}) : "";

export function quotePrint(event: QuoteEvent, q: Quote, pay: QuotePayment, restaurant: string, timeZone?: string) {
  const t = quoteTotals(q, event.guests);
  const sums = [{label: "Subtotal", amount: money(t.subtotal)}];
  if (q.service_pct > 0) sums.push({label: `Service charge ${pct(q.service_pct)}`, amount: money(t.service)});
  if (q.tax_pct > 0) sums.push({label: `Sales tax ${pct(q.tax_pct)}`, amount: money(t.tax)});
  const extras: {label: string; amount: string}[] = [];
  if (pay?.deposit != null && pay.deposit > 0) extras.push({label: "Deposit to confirm", amount: money(Number(pay.deposit))});
  if (pay?.minimum_spend != null && pay.minimum_spend > 0) extras.push({label: "Minimum spend", amount: money(Number(pay.minimum_spend))});
  return {
    // The local date, so a 7 PM event in Miami is not filed under the next day.
    name: event.name, startsAt: new Date(event.starts_at).toLocaleDateString("en-CA", {timeZone}), day: quoteDay(event.starts_at, timeZone),
    time: `${quoteHour(event.starts_at, timeZone)} – ${quoteHour(event.ends_at, timeZone)}`, guests: event.guests, room: event.room,
    serviceStyle: event.service_style, menu: event.menu.map(c => ({course: c.course, dishes: c.items.map(d => d.name.trim()).filter(Boolean)})),
    client: q.client_name.trim(), phone: readContact(event.contact ?? "").phone, email: q.client_email.trim(), company: q.company.trim(), validUntil: validLabel(q.valid_until), note: q.note,
    lines: q.lines.map((l, i) => ({what: l.what.trim() || "Item", qty: qtyOf(l, event.guests), price: money(l.price), amount: money(t.amounts[i])}))
      .filter((_, i) => q.lines[i].what.trim() || q.lines[i].price),
    sums, total: money(t.total), extras, terms: q.terms, signer: restaurant,
  };
}
