"use client";
// Events › Quote (088; mockup docs/mockups/eventos-presupuesto.html). A manager writes the quote for one private
// event and downloads it as a PDF or emails it to the client with the PDF attached. Everything is per event:
// each price line is per guest (its quantity follows the event's guests) or per item; the service charge and the
// sales tax are percentages typed here (0 leaves them off); the note and the terms change from event to event.
// A new quote starts with the client from the event's contact line and the terms of the restaurant's last quote.
import { useCallback, useEffect, useMemo, useState } from "react";
import { DayPill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { ArrowLeft, Paperclip, Plus, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isEmail, money, pct, quoteEmail, quotePrint, quoteTotals, readQuote, startQuote, validLabel, type Quote, type QuoteEvent } from "@/lib/event-quote";
import { quoteSheet, slug } from "@/lib/sheets";
import { DownloadSheet, saveSheet } from "./sheet-download";
import { Field, Notice, ScreenHeader } from "./ui";

type Line = {what: string; per: "guest" | "item"; qty: string; price: string};
type Form = Omit<Quote, "lines" | "service_pct" | "tax_pct" | "valid_until"> & {lines: Line[]; service_pct: string; tax_pct: string; valid_until: string};
type Send = {id: string; to_email: string; total: number; sent_at: string};

const numberText = (n: number) => n ? String(n) : "";
const toForm = (q: Quote): Form => ({...q, valid_until: q.valid_until ?? "", service_pct: numberText(q.service_pct), tax_pct: numberText(q.tax_pct),
  lines: q.lines.map(l => ({what: l.what, per: l.per, qty: numberText(l.qty), price: numberText(l.price)}))});
const fromForm = (f: Form): Quote => readQuote({...f, valid_until: f.valid_until || null, service_pct: Number(f.service_pct || 0), tax_pct: Number(f.tax_pct || 0),
  lines: f.lines.map(l => ({what: l.what, per: l.per, qty: Number(l.qty || 0), price: Number(l.price || 0)}))});
// Only digits and one dot, two decimals at most.
const decimal = (s: string) => { const clean = s.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"); const [a, b] = clean.split("."); return b == null ? a.slice(0, 7) : `${a.slice(0, 7)}.${b.slice(0, 2)}`; };
const sentLabel = (at: string) => new Date(at).toLocaleString("en-US", {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});

export function EventQuote({event, restaurantId, restaurantName, contact, pay, onBack}: {
  event: QuoteEvent & {id: string}; restaurantId: string; restaurantName: string; contact: string;
  pay: {minimum_spend: number | null; deposit: number | null} | null; onBack: () => void;
}) {
  const [form, setForm] = useState<Form | null>(null);
  const [saved, setSaved] = useState("");
  const [sends, setSends] = useState<Send[]>([]);
  const [sending, setSending] = useState(false);
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    const [row, last, sent] = await Promise.all([
      supabase.from("event_quotes").select("*").eq("event_id", event.id).maybeSingle(),
      supabase.from("event_quotes").select("terms").eq("restaurant_id", restaurantId).neq("terms", "").order("updated_at", {ascending: false}).limit(1).maybeSingle(),
      supabase.from("event_quote_sends").select("id, to_email, total, sent_at").eq("event_id", event.id).order("sent_at", {ascending: false}).limit(10),
    ]);
    if (row.error) {
      setError(/relation|does not exist|schema cache/i.test(row.error.message) ? "Quotes aren't set up yet. Run migration 088." : "Couldn't load the quote. Check your connection and try again.");
      return;
    }
    const quote = row.data ? readQuote(row.data) : startQuote(contact, (last.data?.terms as string | undefined) ?? "");
    const f = toForm(quote);
    setForm(f);
    setSaved(row.data ? JSON.stringify(fromForm(f)) : "");
    setSends((sent.data ?? []) as Send[]);
  }, [event.id, restaurantId, contact]);
  useEffect(() => { void load(); }, [load]);

  const quote = useMemo(() => form ? fromForm(form) : null, [form]);
  const totals = useMemo(() => quote ? quoteTotals(quote, event.guests) : null, [quote, event.guests]);
  const paper = useMemo(() => quote ? quotePrint(event, quote, pay, restaurantName) : null, [quote, event, pay, restaurantName]);
  const dirty = quote != null && JSON.stringify(quote) !== saved;

  const set = (patch: Partial<Form>) => setForm(f => f && {...f, ...patch});
  const setLine = (i: number, patch: Partial<Line>) => setForm(f => f && {...f, lines: f.lines.map((l, j) => j === i ? {...l, ...patch} : l)});

  async function save(quiet = false) {
    if (!supabase || !quote) return false;
    setBusy(true); setError("");
    const result = await supabase.from("event_quotes").upsert({event_id: event.id, restaurant_id: restaurantId, ...quote, updated_at: new Date().toISOString(),
      updated_by: (await supabase.auth.getUser()).data.user?.id ?? null});
    setBusy(false);
    if (result.error) { setError("The quote wasn't saved. Check your connection and try again."); return false; }
    setSaved(JSON.stringify(quote));
    if (!quiet) setMessage("Quote saved.");
    return true;
  }

  const build = async () => {
    if (quote && dirty) await save(true);
    return quoteSheet(paper!, {restaurant: restaurantName});
  };

  function openSend() {
    if (!quote) return;
    setError("");
    setSubject(quoteEmail({restaurant: restaurantName, event: event.name, day: paper?.day ?? "", manager: "", quote, total: totals?.total ?? 0, validUntil: ""}).subject);
    setSending(true);
  }

  async function send() {
    if (!supabase || !quote || !paper) return;
    if (!isEmail(quote.client_email)) { setError("Add the client's email, then send it."); return; }
    if (!(await save(true))) return;
    setBusy(true);
    const session = await supabase.auth.getSession();
    const result = await fetch("/api/event-quote", {
      method: "POST",
      headers: {"Content-Type": "application/json", Authorization: `Bearer ${session.data.session?.access_token ?? ""}`},
      body: JSON.stringify({event: event.id, subject}),
    }).then(r => r.json()).catch(() => null) as {sent?: boolean; configured?: boolean; error?: string; send?: Send | null} | null;
    setBusy(false);
    if (result?.sent) {
      setSending(false);
      if (result.send) setSends(s => [result.send!, ...s]);
      setMessage(`Quote sent to ${quote.client_email}.`);
      return;
    }
    if (result?.configured === false) {
      // No email service yet: the PDF downloads and the manager's own email app opens, ready to attach it.
      saveSheet(quoteSheet(paper, {restaurant: restaurantName}));
      const body = quoteEmail({restaurant: restaurantName, event: event.name, day: paper.day, manager: "", quote, total: totals?.total ?? 0, validUntil: validLabel(quote.valid_until)}).text;
      window.location.href = `mailto:${encodeURIComponent(quote.client_email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      setSending(false);
      setMessage("The PDF downloaded. Attach it in the email that opened.");
      return;
    }
    setError(result?.error ?? "It wasn't sent. Check your connection and try again.");
  }

  const header = <ScreenHeader eyebrow={`Quote · ${event.name}`} title="Event quote"
    info="Write the prices for this event, then download the PDF or email it to the client. Only managers see this."
    action={form ? <div className="ev-actions ev-tools">
      <button type="button" className="btn secondary" disabled={busy || !dirty} onClick={() => void save()}>{dirty ? "Save" : "Saved"}</button>
      <DownloadSheet variant="button" buttonLabel="Download PDF" busyLabel="Preparing the PDF" label="Download the quote as a PDF" build={build} />
      <button type="button" className="btn" disabled={busy} onClick={openSend}>Send by email</button>
    </div> : undefined} />;

  return <section className="mx-auto max-w-5xl ev evq">
    <button type="button" className="btn secondary ev-start" onClick={onBack}><ArrowLeft size={16} />Event</button>
    {header}
    <Notice text={error} error />
    <Notice text={message} />
    {!form || !totals || !paper ? (!error && <p className="muted">Loading the quote…</p>) : <div className="evq-grid">
      <div className="ev-stack">
        <section className="panel ev-card">
          <p className="ev-label">Client</p>
          <div className="evq-two">
            <Field label="Name"><input id="evq-name" maxLength={120} value={form.client_name} onChange={e => set({client_name: e.target.value})} placeholder="Laura Klein" /></Field>
            <Field label="Email"><input id="evq-email" type="email" inputMode="email" maxLength={254} value={form.client_email} onChange={e => set({client_email: e.target.value.trim()})} placeholder="laura@company.com" /></Field>
            <Field label="Company"><input id="evq-company" maxLength={120} value={form.company} onChange={e => set({company: e.target.value})} placeholder="Optional" /></Field>
            <Field label="Valid until"><DayPill id="evq-valid" label="Valid until" value={form.valid_until} blank="No end date" choices={daysAhead(form.valid_until, 180)} onChange={valid_until => set({valid_until})} /></Field>
          </div>
        </section>

        <section className="panel ev-card">
          <div className="ev-label-row"><p className="ev-label">Prices</p><small>{`${event.guests} guests`}</small></div>
          <div className="evq-lines">
            {form.lines.map((l, i) => <div key={i} className="evq-line">
              <div className="evq-line-top">
                <input aria-label="What" maxLength={160} value={l.what} onChange={e => setLine(i, {what: e.target.value})} placeholder="Tasting menu, wine pairing, cake…" />
                <button type="button" className="evq-x" aria-label={`Remove ${l.what || "this line"}`} onClick={() => setForm(f => f && {...f, lines: f.lines.filter((_, j) => j !== i)})}><X size={14} /></button>
              </div>
              <div className="evq-line-bottom">
                <div className="ev-chips" role="group" aria-label="Price is">
                  <button type="button" className="ev-chip" aria-pressed={l.per === "guest"} onClick={() => setLine(i, {per: "guest"})}>Per guest</button>
                  <button type="button" className="ev-chip" aria-pressed={l.per === "item"} onClick={() => setLine(i, {per: "item"})}>Per item</button>
                </div>
                <label className="evq-small"><span>Qty</span>
                  {l.per === "guest"
                    ? <input aria-label="Quantity, follows the guests" value={String(event.guests)} readOnly />
                    : <input aria-label="Quantity" inputMode="numeric" value={l.qty} onChange={e => setLine(i, {qty: e.target.value.replace(/\D/g, "").slice(0, 5)})} placeholder="1" />}
                </label>
                <label className="evq-small"><span>{l.per === "guest" ? "Per guest $" : "Each $"}</span>
                  <input aria-label="Price" inputMode="decimal" value={l.price} onChange={e => setLine(i, {price: decimal(e.target.value)})} placeholder="0" />
                </label>
                <b className="evq-amount">{money(totals.amounts[i] ?? 0)}</b>
              </div>
            </div>)}
            {form.lines.length < 40 && <button type="button" className="btn secondary ev-start" onClick={() => setForm(f => f && {...f, lines: [...f.lines, {what: "", per: "item", qty: "1", price: ""}]})}><Plus size={14} />Add a line</button>}
          </div>
          <div className="evq-two">
            <Field label="Service charge %"><input id="evq-service" inputMode="decimal" value={form.service_pct} onChange={e => set({service_pct: decimal(e.target.value)})} placeholder="0" /></Field>
            <Field label="Sales tax %"><input id="evq-tax" inputMode="decimal" value={form.tax_pct} onChange={e => set({tax_pct: decimal(e.target.value)})} placeholder="0" /></Field>
          </div>
          <div className="ev-rows evq-totals">
            <div className="ev-row"><span>Subtotal</span><b>{money(totals.subtotal)}</b></div>
            {quote!.service_pct > 0 && <div className="ev-row"><span>{`Service charge ${pct(quote!.service_pct)}`}</span><b>{money(totals.service)}</b></div>}
            {quote!.tax_pct > 0 && <div className="ev-row"><span>{`Sales tax ${pct(quote!.tax_pct)}`}</span><b>{money(totals.tax)}</b></div>}
            <div className="ev-row evq-total"><span>Total</span><b>{money(totals.total)}</b></div>
            {paper.extras.map(x => <div key={x.label} className="ev-row"><span>{x.label}</span><b>{x.amount}</b></div>)}
          </div>
          {paper.extras.length > 0 && <small className="muted">Deposit and minimum spend come from the event's payment. Change them in Edit.</small>}
        </section>

        <section className="panel ev-card">
          <p className="ev-label">Message and terms</p>
          <Field label="Message to the client"><textarea id="evq-note" rows={3} maxLength={2000} value={form.note} onChange={e => set({note: e.target.value})} placeholder="Thank you for choosing us for your dinner." /></Field>
          <Field label="Terms for this event"><textarea id="evq-terms" rows={5} maxLength={4000} value={form.terms} onChange={e => set({terms: e.target.value})} placeholder={"Deposit confirms the date and is not refundable.\nFinal guest count 72 hours before."} /></Field>
        </section>

        {sends.length > 0 && <section className="panel ev-card">
          <p className="ev-label">Sent</p>
          <div className="ev-rows">{sends.map(s => <div key={s.id} className="ev-row"><span>{s.to_email}<small>{sentLabel(s.sent_at)}</small></span><b>{money(Number(s.total))}</b></div>)}</div>
        </section>}
      </div>

      <div className="evq-paper-col">
        <p className="ev-label">What the client gets</p>
        <article className="evq-paper" aria-label="Quote preview" data-no-translate>
          <div className="evq-paper-top"><b>{restaurantName}</b><span>{`Event quote · ${paper.day}`}</span></div>
          <h3>{paper.name}</h3>
          <p className="evq-paper-meta">{[paper.time, `${paper.guests} guests`, paper.room].filter(Boolean).join(" · ")}</p>
          {(paper.client || paper.company) && <p className="evq-paper-meta">{`For ${[paper.client, paper.company].filter(Boolean).join(", ")}`}</p>}
          {(paper.phone || paper.email) && <p className="evq-paper-meta">{[paper.phone, paper.email].filter(Boolean).join(" · ")}</p>}
          {paper.note.trim() && <p className="evq-paper-note">{paper.note.trim()}</p>}
          <table>
            <thead><tr><th>What</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Amount</th></tr></thead>
            <tbody>{paper.lines.map((l, i) => <tr key={i}><td>{l.what}</td><td className="r">{l.qty}</td><td className="r">{l.price}</td><td className="r">{l.amount}</td></tr>)}</tbody>
          </table>
          <div className="evq-paper-sums">
            {paper.sums.map(s => <div key={s.label}><span>{s.label}</span><span>{s.amount}</span></div>)}
            <div className="evq-paper-total"><span>Total</span><span>{paper.total}</span></div>
            {paper.extras.map(s => <div key={s.label}><span>{s.label}</span><span>{s.amount}</span></div>)}
          </div>
          {paper.validUntil && <p className="evq-paper-meta">{`Valid until ${paper.validUntil}`}</p>}
          {paper.terms.trim() && <p className="evq-paper-terms">{paper.terms.trim()}</p>}
        </article>
      </div>
    </div>}

    {sending && quote && paper && <>
      <div className="evq-back" onClick={() => setSending(false)} />
      <div className="evq-modal" role="dialog" aria-modal="true" aria-labelledby="evq-send-title">
        <h2 id="evq-send-title">Send the quote</h2>
        <Field label="To"><input id="evq-to" type="email" inputMode="email" maxLength={254} value={form!.client_email} onChange={e => set({client_email: e.target.value.trim()})} placeholder="client@company.com" /></Field>
        <Field label="Subject"><input id="evq-subject" maxLength={160} value={subject} onChange={e => setSubject(e.target.value)} /></Field>
        <div className="evq-email">
          <p><b>{`From ${restaurantName} vía HEAT`}</b></p>
          <p className="muted">Replies go to your email.</p>
          {quote.note.trim() && <p>{quote.note.trim()}</p>}
          <p>{`Total ${paper.total}`}</p>
        </div>
        <div className="evq-attach"><Paperclip size={14} aria-hidden="true" /><span>{`quote-${slug(paper.name)}-${paper.startsAt.slice(0, 10)}.pdf`}</span></div>
        <div className="ev-actions evq-modal-row">
          <button type="button" className="btn secondary" onClick={() => setSending(false)}>Cancel</button>
          <button type="button" className="btn" disabled={busy || !isEmail(quote.client_email)} onClick={() => void send()}>{busy ? "Sending…" : "Send"}</button>
        </div>
      </div>
    </>}
  </section>;
}
