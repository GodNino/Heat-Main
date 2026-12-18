import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteTotals, readQuote, startQuote, quoteEmail, qtyOf, money, pct } from "../lib/event-quote.ts";
import { quoteSheet } from "../lib/sheets.ts";

const text = (bytes: Uint8Array) => { let out = ""; for (const b of bytes) out += String.fromCharCode(b); return out; };

test("per-guest lines follow the guests, per-item lines keep their quantity; service and tax are per quote", () => {
  const q = readQuote({lines: [{what: "Tasting menu", per: "guest", qty: 3, price: 145}, {what: "Sake pairing", per: "item", qty: 10, price: 65}],
    service_pct: 20, tax_pct: 7});
  assert.equal(qtyOf(q.lines[0], 24), 24);
  assert.equal(qtyOf(q.lines[1], 24), 10);
  const t = quoteTotals(q, 24);
  assert.deepEqual(t.amounts, [3480, 650]);
  assert.equal(t.subtotal, 4130);
  assert.equal(t.service, 826);
  assert.equal(t.tax, 346.92); // 7% of 4956
  assert.equal(t.total, 5302.92);
  // No service and no tax: the total is the subtotal.
  assert.equal(quoteTotals({...q, service_pct: 0, tax_pct: 0}, 24).total, 4130);
  assert.equal(money(5302.92), "$5,302.92");
  assert.equal(pct(8.25), "8.25%");
  assert.equal(pct(7), "7%");
});

test("a quote read from anywhere is made safe: bad numbers become 0, percentages stay 0-100", () => {
  const q = readQuote({lines: [{what: "x", per: "nope", qty: -4, price: "abc"}], service_pct: 250, tax_pct: -3, valid_until: "soon"});
  assert.deepEqual(q.lines[0], {what: "x", per: "item", qty: 0, price: 0});
  assert.equal(q.service_pct, 100);
  assert.equal(q.tax_pct, 0);
  assert.equal(q.valid_until, null);
  assert.deepEqual(readQuote(null).lines, []);
});

test("a new quote takes the client from the event's contact and the restaurant's last terms", () => {
  const q = startQuote("Laura Klein · laura@brickell.com · (305) 555-0142", "Deposit is non-refundable.");
  assert.equal(q.client_name, "Laura Klein");
  assert.equal(q.client_email, "laura@brickell.com");
  assert.equal(q.terms, "Deposit is non-refundable.");
  assert.equal(q.lines[0].per, "guest");
});

test("the email escapes what the manager typed", () => {
  const quote = {...startQuote("Laura <b>Klein</b>"), note: "<script>x</script>"};
  const m = quoteEmail({restaurant: "Osaka & Co", event: "Holiday <dinner>", day: "Friday, December 18", manager: "Diego", quote, total: 100, validUntil: ""});
  assert.ok(!m.html.includes("<script>") && m.html.includes("&lt;script&gt;"));
  assert.ok(m.html.includes("Osaka &amp; Co") && m.html.includes("Holiday &lt;dinner&gt;"));
  assert.ok(!/[\r\n]/.test(m.subject));
});

test("the printed quote has the lines, the totals and the terms", () => {
  const sheet = quoteSheet({
    name: "Brickell Partners holiday dinner", startsAt: "2026-12-18T00:00:00Z", day: "Friday, December 18", time: "7:00 PM - 10:00 PM", guests: 24,
    room: "Private room", serviceStyle: "Plated", menu: [{course: "First", dishes: ["Yellowtail Tiradito"]}], client: "Laura Klein", phone: "(305) 555-0142", email: "laura@brickell.com", company: "Brickell Partners",
    validUntil: "December 21, 2026", note: "Thank you for choosing us.", lines: [{what: "Tasting menu", qty: 24, price: "$145.00", amount: "$3,480.00"}],
    sums: [{label: "Subtotal", amount: "$3,480.00"}, {label: "Service charge 20%", amount: "$696.00"}], total: "$4,176.00",
    extras: [{label: "Deposit", amount: "$1,500.00"}], terms: "Deposit is non-refundable.", signer: "Osaka - Miami",
  }, {restaurant: "Osaka - Miami"});
  assert.equal(sheet.filename, "quote-brickell-partners-holiday-dinner-2026-12-18.pdf");
  const body = text(sheet.bytes);
  for (const words of ["Tasting menu", "$3,480.00", "Service charge 20%", "$4,176.00", "Deposit is non-refundable.", "Laura Klein", "555-0142", "laura@brickell.com", "Yellowtail Tiradito", "Client signature"]) {
    assert.ok(body.includes(words), `missing "${words}"`);
  }
});

test("the client contact line splits into name, phone and email, and joins back", async () => {
  const { readContact, writeContact } = await import("../lib/event-contact.ts");
  assert.deepEqual(readContact("Laura Klein · (305) 555-0142 · laura@brickell.com"), {name: "Laura Klein", phone: "(305) 555-0142", email: "laura@brickell.com"});
  assert.deepEqual(readContact("Mariana Ortiz - 305 555 0100"), {name: "Mariana Ortiz - 305 555 0100", phone: "", email: ""});
  assert.deepEqual(readContact("Mariana Ortiz · 305 555 0100"), {name: "Mariana Ortiz", phone: "305 555 0100", email: ""});
  assert.deepEqual(readContact(""), {name: "", phone: "", email: ""});
  assert.equal(writeContact({name: " Laura ", phone: "", email: "l@x.com"}), "Laura · l@x.com");
});
