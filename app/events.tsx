"use client";
// Private events and their BEO (068; mockup in docs/mockups/eventos-beo.html). Managers with
// Pre-shift access write one sheet per event: times, guests, room, the menu by course with counts,
// the guests' allergies, bar, setup, the run of show, who works it, and (managers only) the money.
// Everyone on the team reads it; the kitchen gets a shorter sheet. When guests, menu, allergies or
// times change, the version goes up and each person is asked to confirm the new one.
// Redesign (Dec 2026, mockups events.html / events-desktop.html): dishes come from the library with their allergen
// codes, drafts stay with managers (076), saving can tell the team, and the event shows who has confirmed.
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, Check, ChevronDown, Plus, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { allergenCode, allergenCodes } from "@/lib/allergies";
import { clashesFor, flagWords, guestCode } from "@/lib/event-allergies";
import type { MenuItem } from "@/lib/menu";
import { Field, Notice, ScreenHeader } from "./ui";
import { notify } from "./notifications";
import { DownloadSheet } from "./sheet-download";
import { eventSheet } from "@/lib/sheets";
import { eventRole, readSettings } from "@/lib/schedule";
import { DishPicker } from "./dish-picker";
import { EventQuote } from "./event-quote";
import { EventWhen } from "./event-when";
import { readContact, writeContact, type Contact } from "@/lib/event-contact";

type Dish = {name: string; qty: number; menu_item_id?: string | null};
type Course = {course: string; time: string; items: Dish[]};
type Allergy = {who: string; what: string; plan: string};
type Moment = {time: string; what: string};
export type EventRow = {id: string; restaurant_id: string; name: string; starts_at: string; ends_at: string; guests: number; room: string; contact: string; service_style: string;
  status: "draft" | "confirmed" | "cancelled"; menu: Course[]; allergies: Allergy[]; timeline: Moment[]; bar: string[]; setup: string[]; staff: string[]; notes: string; version: number; updated_at: string;
  sent_at?: string | null; sent_version?: number | null};
type Payment = {minimum_spend: number | null; deposit: number | null; deposit_paid: boolean; gratuity: string; notes: string};
type Change = {version: number; fields: string[]; guests_before: number | null; guests_after: number | null; changed_by: string | null; changed_at: string};
type Confirmation = {user_id: string; version: number};
type Person = {user_id: string; name: string; role: string};

const COLUMNS = "id, restaurant_id, name, starts_at, ends_at, guests, room, contact, service_style, status, menu, allergies, timeline, bar, setup, staff, notes, version, updated_at";
const SENT = ", sent_at, sent_version";
const FIELD_NAMES: Record<string, string> = {guests: "Guests", menu: "Menu", allergies: "Allergies", times: "Times", setup: "Room setup", bar: "Bar", staff: "Team"};
const STATUS: Record<EventRow["status"], string> = {draft: "Draft", confirmed: "Confirmed", cancelled: "Cancelled"};
const day = (at: string) => new Date(at).toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric"});
const hour = (at: string) => new Date(at).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
const money = (n: number | null) => n == null ? "—" : `$${Number(n).toLocaleString("en-US", {maximumFractionDigits: 2})}`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
const local = (at: string) => { const d = new Date(at); const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const lines = (text: string) => text.split("\n").map(l => l.trim()).filter(Boolean).slice(0, 40);
export function allergyCodes(list: Allergy[]) {
  return [...new Set(list.map(a => allergenCode(a.what)).filter(c => c !== "NOTE" && c !== "NONE"))];
}

type Draft = {name: string; starts: string; ends: string; guests: string; room: string; client: Contact; service_style: string; status: EventRow["status"];
  menu: Course[]; allergies: Allergy[]; timeline: Moment[]; bar: string; setup: string; staff: string[]; notes: string; pay: Payment};
function blank(): Draft {
  const start = new Date(Date.now() + 7 * 86_400_000); start.setHours(19, 0, 0, 0);
  const end = new Date(start.getTime() + 3 * 3_600_000);
  return {name: "", starts: local(start.toISOString()), ends: local(end.toISOString()), guests: "", room: "", client: {name: "", phone: "", email: ""}, service_style: "", status: "draft",
    menu: [{course: "First course", time: "", items: [{name: "", qty: 0}]}], allergies: [], timeline: [], bar: "", setup: "", staff: [], notes: "",
    pay: {minimum_spend: null, deposit: null, deposit_paid: false, gratuity: "", notes: ""}};
}
function toDraft(e: EventRow, pay: Payment | null): Draft {
  return {name: e.name, starts: local(e.starts_at), ends: local(e.ends_at), guests: String(e.guests || ""), room: e.room, client: readContact(e.contact), service_style: e.service_style, status: e.status,
    menu: e.menu.length ? e.menu : [{course: "First course", time: "", items: [{name: "", qty: 0}]}], allergies: e.allergies, timeline: e.timeline,
    bar: e.bar.join("\n"), setup: e.setup.join("\n"), staff: e.staff, notes: e.notes, pay: pay ?? {minimum_spend: null, deposit: null, deposit_paid: false, gratuity: "", notes: ""}};
}

const codesOf = (item: MenuItem | undefined) => [...new Set((item?.allergens ?? []).flatMap(allergenCodes))];
const sentLabel = (at: string) => {
  const d = new Date(at), today = new Date();
  return d.toDateString() === today.toDateString() ? hour(at) : `${d.toLocaleDateString("en-US", {month: "short", day: "numeric"})}, ${hour(at)}`;
};
const dmChannel = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `dm:${x}:${y}`; };

export function Events({restaurantId, restaurantName, userId, canManage, items}: {restaurantId: string; restaurantName: string; userId: string; canManage: boolean; items: MenuItem[]}) {
  const [events, setEvents] = useState<EventRow[] | null>(null);
  const [team, setTeam] = useState<Person[]>([]);
  const [openId, setOpenId] = useState("");
  const [sheet, setSheet] = useState<"full" | "kitchen">("full");
  const [pay, setPay] = useState<Payment | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [confirms, setConfirms] = useState<Confirmation[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editingId, setEditingId] = useState("");
  const [tell, setTell] = useState(true);
  const [scheduled, setScheduled] = useState<string[]>([]);
  const [openGroups, setOpenGroups] = useState<string[]>([]);
  const [canTrackSent, setCanTrackSent] = useState(true);
  const [showPast, setShowPast] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [openDish, setOpenDish] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    const query = (columns: string) => supabase!.from("events").select(columns).eq("restaurant_id", restaurantId).order("starts_at");
    const [first, people, settings] = await Promise.all([query(COLUMNS + SENT), supabase.rpc("schedule_team", {rid: restaurantId}),
      supabase.from("schedule_settings").select("kitchen_positions").eq("restaurant_id", restaurantId).maybeSingle()]);
    let list = first;
    // Until 076 runs there is no sent_at: load the events without it and leave the sent line out.
    if (list.error && /sent_at|sent_version/.test(list.error.message)) { list = await query(COLUMNS); setCanTrackSent(false); }
    if (list.error) { setError(/relation|does not exist|schema cache/i.test(list.error.message) ? "Events aren't set up yet. Run migration 068." : "Couldn't load events. Check your connection and try again."); setEvents([]); return; }
    setEvents((list.data ?? []) as unknown as EventRow[]);
    // Kitchen positions ("Sushi 1", "Sous Chef"…) read "Kitchen" everywhere on an event, with the chef's name.
    const kitchen = {kitchen_positions: settings.error ? null : readSettings(settings.data as Record<string, unknown> | null).kitchen_positions};
    setTeam(((people.data ?? []) as Person[]).map(p => ({...p, role: eventRole(p.role ?? "", kitchen)})));
  }, [restaurantId]);
  useEffect(() => { void load(); }, [load]);

  const open = events?.find(e => e.id === openId) ?? null;
  const loadDetail = useCallback(async (id: string) => {
    if (!supabase || !id) return;
    const [p, c, k] = await Promise.all([
      canManage ? supabase.from("event_payments").select("minimum_spend, deposit, deposit_paid, gratuity, notes").eq("event_id", id).maybeSingle() : Promise.resolve({data: null}),
      supabase.from("event_changes").select("version, fields, guests_before, guests_after, changed_by, changed_at").eq("event_id", id).order("version", {ascending: false}),
      supabase.from("event_confirmations").select("user_id, version").eq("event_id", id),
    ]);
    setPay((p.data ?? null) as Payment | null);
    setChanges((c.data ?? []) as Change[]);
    setConfirms((k.data ?? []) as Confirmation[]);
  }, [canManage]);
  useEffect(() => { void loadDetail(openId); }, [openId, loadDetail]);

  // Who has a published shift on the day of the event being written: they are marked ✓ and listed first.
  const draftDay = draft?.starts.slice(0, 10) ?? "";
  useEffect(() => {
    if (!supabase || !/^\d{4}-\d{2}-\d{2}$/.test(draftDay)) { setScheduled([]); return; }
    let live = true;
    const from = new Date(`${draftDay}T00:00`), to = new Date(from.getTime() + 86_400_000);
    void supabase.from("schedule_shifts").select("user_id").eq("restaurant_id", restaurantId).eq("published", true)
      .gte("starts_at", from.toISOString()).lt("starts_at", to.toISOString())
      .then(({data}) => { if (live) setScheduled([...new Set(((data ?? []) as {user_id: string}[]).map(r => r.user_id))]); });
    return () => { live = false; };
  }, [draftDay, restaurantId]);

  // Days that already have another event, for the dots on the calendar.
  const busyDays = useMemo(() => (events ?? []).filter(e => e.id !== editingId && e.status !== "cancelled").map(e => local(e.starts_at).slice(0, 10)), [events, editingId]);
  const nameOf = useCallback((id: string | null) => team.find(p => p.user_id === id)?.name ?? "Former team member", [team]);
  const roleOf = useCallback((id: string) => team.find(p => p.user_id === id)?.role ?? "", [team]);
  const itemFor = useCallback((d: Dish) => items.find(i => (d.menu_item_id && i.id === d.menu_item_id) || i.name.trim().toLowerCase() === d.name.trim().toLowerCase()), [items]);
  const now = Date.now();
  // Drafts are for managers. 076 keeps them from the team in the database; this hides them before it runs.
  const visible = useMemo(() => (events ?? []).filter(e => canManage || e.status !== "draft"), [events, canManage]);
  const upcoming = useMemo(() => visible.filter(e => new Date(e.ends_at).getTime() > now - 86_400_000), [visible, now]);
  const past = useMemo(() => visible.filter(e => new Date(e.ends_at).getTime() <= now - 86_400_000).reverse().slice(0, 20), [visible, now]);

  // A pinned notice in the FOH and kitchen chats, which also reaches their phones. Returns false if nothing was posted.
  async function postToTeam(e: Pick<EventRow, "id" | "name" | "starts_at" | "guests" | "status" | "version">) {
    if (!supabase) return false;
    const text = e.status === "cancelled"
      ? `${e.name} · ${day(e.starts_at)} is cancelled. The BEO in HEAT (Events) is updated.`
      : `${e.name} · ${day(e.starts_at)}, ${hour(e.starts_at)} · ${e.guests} guests. The BEO is in HEAT (Events)${e.version > 1 ? `, version ${e.version}` : ""}. Please read it and confirm.`;
    let posted = false;
    for (const channel of ["foh", "boh"]) {
      const row = await supabase.from("chat_messages").insert({restaurant_id: restaurantId, channel, user_id: userId, body: text, is_notice: true}).select("id").maybeSingle();
      const id = (row.data as {id?: string} | null)?.id;
      if (id) { posted = true; void supabase.rpc("chat_set_pinned", {message_id: id, on_off: true}); notify("chat_message", id); }
    }
    if (posted && canTrackSent) await supabase.from("events").update({sent_at: new Date().toISOString(), sent_version: e.version}).eq("id", e.id);
    return posted;
  }
  async function sendToTeam(e: EventRow) {
    setBusy(true); setError(""); setMessage("");
    const posted = await postToTeam(e);
    setBusy(false);
    if (!posted) return setError("Couldn't send it to the team chat. Try again.");
    setMessage("Sent to the team in chat."); await load();
  }
  // One tap from a draft (Gaby, Dec 27): confirm the event and send it to the team, without opening Edit.
  // Cancelling works the same way from the event page, and the team is told.
  async function setStatusAndTell(e: EventRow, status: "confirmed" | "cancelled") {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    const saved = await supabase.from("events").update({status}).eq("id", e.id).select("id, version").maybeSingle();
    const got = saved.data as {version?: number} | null;
    if (saved.error || !got) { setBusy(false); setError(saved.error?.message ?? "The event could not be updated. Try again."); return; }
    const posted = await postToTeam({...e, status, version: got.version ?? e.version});
    setBusy(false); setConfirmCancel(false);
    if (!posted) setError(status === "cancelled" ? "The event is cancelled, but the team chat couldn't be told. Tap Send to the team." : "The event is confirmed, but it couldn't be sent to the team chat. Tap Send to the team.");
    else setMessage(status === "cancelled" ? "Event cancelled. The team was told." : "Event confirmed and sent to the team.");
    await load(); await loadDetail(e.id);
  }
  // A direct message to each person on the event who hasn't confirmed this version.
  async function remind(e: EventRow, people: string[]) {
    if (!supabase || !people.length) return;
    setBusy(true); setError(""); setMessage("");
    const text = `Reminder: please read the BEO for ${e.name} (${day(e.starts_at)}) in HEAT, Events, and confirm.`;
    let sent = 0;
    for (const person of people) {
      const row = await supabase.from("chat_messages").insert({restaurant_id: restaurantId, channel: dmChannel(userId, person), user_id: userId, body: text}).select("id").maybeSingle();
      const id = (row.data as {id?: string} | null)?.id;
      if (id) { sent += 1; notify("chat_message", id); }
    }
    setBusy(false);
    if (!sent) return setError("Couldn't send the reminder. Try again.");
    setMessage(sent === 1 ? "Reminder sent to 1 person." : `Reminder sent to ${sent} people.`);
  }

  async function save() {
    if (!supabase || !draft) return;
    if (!draft.name.trim()) return setError("Give the event a name.");
    const starts = new Date(draft.starts), ends = new Date(draft.ends);
    if (!(ends > starts)) return setError("The event has to end after it starts.");
    const row = {
      name: draft.name.trim(), starts_at: starts.toISOString(), ends_at: ends.toISOString(), guests: Math.max(0, Math.min(5000, Number(draft.guests) || 0)),
      room: draft.room.trim(), contact: writeContact(draft.client), service_style: draft.service_style.trim(), status: draft.status,
      menu: draft.menu.map(c => ({course: c.course.trim(), time: c.time.trim(), items: c.items.filter(i => i.name.trim()).map(i => ({name: i.name.trim(), qty: Math.max(0, Number(i.qty) || 0), menu_item_id: i.menu_item_id ?? itemFor(i)?.id ?? null}))})).filter(c => c.course || c.items.length),
      allergies: draft.allergies.filter(a => a.who.trim() || a.what.trim()).map(a => ({who: a.who.trim(), what: a.what.trim(), plan: a.plan.trim()})),
      timeline: draft.timeline.filter(t => t.what.trim()).map(t => ({time: t.time.trim(), what: t.what.trim()})),
      bar: lines(draft.bar), setup: lines(draft.setup), staff: draft.staff, notes: draft.notes.trim(),
    };
    setBusy(true); setError(""); setMessage("");
    const saved = editingId
      ? await supabase.from("events").update(row).eq("id", editingId).select("id, version").maybeSingle()
      : await supabase.from("events").insert({...row, restaurant_id: restaurantId}).select("id, version").maybeSingle();
    const got = saved.data as {id?: string; version?: number} | null;
    const id = got?.id;
    if (saved.error || !id) { setBusy(false); setError(saved.error?.message ?? "The event could not be saved."); return; }
    const p = draft.pay;
    await supabase.from("event_payments").upsert({event_id: id, restaurant_id: restaurantId, minimum_spend: p.minimum_spend, deposit: p.deposit, deposit_paid: p.deposit_paid, gratuity: p.gratuity.trim(), notes: p.notes.trim()});
    const told = tell && row.status !== "draft" ? await postToTeam({id, name: row.name, starts_at: row.starts_at, guests: row.guests, status: row.status, version: got?.version ?? 1}) : null;
    setBusy(false); setDraft(null); setEditingId(""); setOpenId(id);
    if (told === false) setError("The event is saved, but it couldn't be sent to the team chat. Tap Send to the team.");
    else setMessage(told ? "Event saved and sent to the team." : "Event saved.");
    await load(); await loadDetail(id);
  }
  async function remove(e: EventRow) {
    setBusy(true);
    const {error: failed} = await supabase!.from("events").delete().eq("id", e.id);
    setBusy(false); setConfirmDelete(false);
    if (failed) return setError(failed.message);
    setOpenId(""); setMessage("Event deleted."); await load();
  }
  async function confirmRead(e: EventRow) {
    const {error: failed} = await supabase!.rpc("confirm_event", {event: e.id});
    if (failed) return setError(failed.message);
    setMessage("Confirmed. Thanks!"); await loadDetail(e.id);
  }
  const startEdit = (next: Draft, id: string) => { setDraft(next); setEditingId(id); setTell(true); setOpenGroups([]); setError(""); setMessage(""); window.scrollTo(0, 0); };
  const backToList = () => { setOpenId(""); setQuoting(false); setSheet("full"); setConfirmDelete(false); setConfirmCancel(false); setOpenDish(""); setError(""); setMessage(""); };

  if (!events) return <section className="mx-auto max-w-5xl"><p className="muted" role="status">Loading…</p></section>;

  // ── Edit ──
  if (draft) {
    const set = (patch: Partial<Draft>) => setDraft({...draft, ...patch});
    const setCourse = (i: number, patch: Partial<Course>) => set({menu: draft.menu.map((c, n) => n === i ? {...c, ...patch} : c)});
    const addDish = (i: number, dish: Dish) => setCourse(i, {items: [...draft.menu[i].items.filter(d => d.name.trim()), dish]});
    const close = () => { setDraft(null); setEditingId(""); setError(""); };
    // The team by position, in the order the schedule lists them; people working that day first.
    const groups: {role: string; people: Person[]}[] = [];
    for (const p of team) {
      const role = p.role.trim() || "Team";
      const g = groups.find(x => x.role === role) ?? (groups.push({role, people: []}), groups[groups.length - 1]);
      g.people.push(p);
    }
    for (const g of groups) g.people.sort((a, b) => Number(scheduled.includes(b.user_id)) - Number(scheduled.includes(a.user_id)));
    groups.sort((a, b) => Number(a.role === "Kitchen") - Number(b.role === "Kitchen"));
    const togglePerson = (id: string) => set({staff: draft.staff.includes(id) ? draft.staff.filter(x => x !== id) : [...draft.staff, id]});
    return <section className="mx-auto max-w-5xl ev ev-edit">
      <button type="button" className="btn secondary ev-start" disabled={busy} onClick={close}><ArrowLeft size={16} />{editingId ? "Event" : "Events"}</button>
      <ScreenHeader eyebrow="Events" title={editingId ? "Edit event" : "New event"} />
      <Notice text={error} error />
      <div className="ev-form">
        <div className="ev-stack">
          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">The event</span></div>
            <Field label="Event name"><input id="ev-name" maxLength={120} value={draft.name} onChange={e => set({name: e.target.value})} placeholder="Company dinner · Grupo Altamar" /></Field>
            <EventWhen starts={draft.starts} ends={draft.ends} busyDays={busyDays} onChange={(starts, ends) => set({starts, ends})} />
            <div className="ev-grid3">
              <Field label="Guaranteed guests"><input id="ev-guests" inputMode="numeric" value={draft.guests} onChange={e => set({guests: e.target.value.replace(/\D/g, "").slice(0, 4)})} placeholder="45" /></Field>
              <Field label="Room"><input id="ev-room" maxLength={120} value={draft.room} onChange={e => set({room: e.target.value})} placeholder="Private room + terrace" /></Field>
              <Field label="Service"><input id="ev-style" maxLength={120} value={draft.service_style} onChange={e => set({service_style: e.target.value})} placeholder="Set menu, 4 courses" /></Field>
            </div>
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Client contact</span></div>
            <div className="ev-grid3">
              <Field label="Name"><input id="ev-client-name" maxLength={80} value={draft.client.name} onChange={e => set({client: {...draft.client, name: e.target.value}})} placeholder="Laura Klein" /></Field>
              <Field label="Phone"><input id="ev-client-phone" type="tel" inputMode="tel" autoComplete="off" maxLength={30} value={draft.client.phone} onChange={e => set({client: {...draft.client, phone: e.target.value}})} placeholder="(305) 555-0142" /></Field>
              <Field label="Email"><input id="ev-client-email" type="email" inputMode="email" autoComplete="off" maxLength={80} value={draft.client.email} onChange={e => set({client: {...draft.client, email: e.target.value.trim()}})} placeholder="laura@company.com" /></Field>
            </div>
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Menu</span><small>Pick dishes from your library: their allergen codes come with them.</small></div>
            {draft.menu.map((c, i) => <div key={i} className="ev-course-edit">
              <div className="ev-course-row">
                <Field label="Course"><input id={`ev-course-${i}`} maxLength={60} value={c.course} onChange={e => setCourse(i, {course: e.target.value})} placeholder="First course" /></Field>
                <Field label="Time"><input id={`ev-ctime-${i}`} maxLength={20} value={c.time} onChange={e => setCourse(i, {time: e.target.value})} placeholder="7:15 PM" /></Field>
                <button type="button" className="ev-icon" aria-label={c.course.trim() ? `Remove ${c.course.trim()}` : "Remove course"} onClick={() => set({menu: draft.menu.filter((_, n) => n !== i)})}><X size={16} /></button>
              </div>
              {c.items.some(d => d.name.trim()) && <div className="ev-rows">{c.items.map((d, j) => {
                if (!d.name.trim()) return null;
                const item = itemFor(d), codes = codesOf(item), hits = clashesFor(codes, draft.allergies);
                const unplanned = hits.filter(h => !h.allergy.plan.trim()), planned = hits.filter(h => h.allergy.plan.trim());
                return <Fragment key={j}><div className="ev-dish-edit">
                  <span className="ev-dish-name"><b>{d.name}</b>{hits.length ? <span className="ev-flag"><AlertTriangle size={12} aria-hidden="true" />{flagWords(hits, false)}</span> : item ? codes.length > 0 && <span className="ev-count">{codes.length === 1 ? "1 allergen" : `${codes.length} allergens`}</span> : <small>Not in the library · check with the kitchen</small>}</span>
                  <label className="ev-qty-box"><input aria-label={`How many ${d.name}`} inputMode="numeric" className="ev-qty" value={d.qty || ""} onChange={e => setCourse(i, {items: c.items.map((x, n) => n === j ? {...x, qty: Number(e.target.value.replace(/\D/g, "").slice(0, 4))} : x)})} placeholder="0" /><span aria-hidden="true">servings</span></label>
                  <button type="button" className="ev-icon" aria-label={`Remove ${d.name}`} onClick={() => setCourse(i, {items: c.items.filter((_, n) => n !== j)})}><X size={16} /></button>
                </div>
                {/* A dish with an allergen a guest can't have (Gaby, Dec 27): say so, until there is a plan for that guest. */}
                {unplanned.length > 0 && <div className="ev-clash" role="alert">
                  <p><b>{`${d.name}: contains ${unplanned[0].allergy.what.trim().toLowerCase()}.`}</b>{` ${unplanned[0].allergy.who.trim() ? `Noted for ${unplanned[0].allergy.who.trim()}.` : "Noted for a guest."} Plan a swap for them, or remove the dish.`}</p>
                  <div className="ev-actions"><button type="button" className="btn secondary" onClick={() => { const el = document.getElementById(`ev-plan-${unplanned[0].index}`); el?.scrollIntoView({block: "center"}); el?.focus(); }}>Add a plan for them</button>
                    <button type="button" className="btn secondary" onClick={() => setCourse(i, {items: c.items.filter((_, n) => n !== j)})}>Remove dish</button></div>
                </div>}
                {!unplanned.length && planned.length > 0 && <small className="ev-clash-plan">{`Plan: ${planned[0].allergy.plan.trim()}`}</small>}
                </Fragment>;
              })}</div>}
              <DishPicker id={`ev-dish-${i}`} items={items} placeholder="Type a dish from the library" excludedIds={c.items.map(d => d.menu_item_id ?? itemFor(d)?.id ?? "").filter(Boolean)}
                detail={item => { const n = codesOf(item).length, hits = clashesFor(codesOf(item), draft.allergies); return hits.length ? `⚠ ${flagWords(hits, false)} · guest allergy` : n ? (n === 1 ? "1 allergen" : `${n} allergens`) : ""; }}
                warn={item => clashesFor(codesOf(item), draft.allergies).length > 0}
                onPick={item => addDish(i, {name: item.name, qty: Number(draft.guests) || 0, menu_item_id: item.id})}
                onFree={name => addDish(i, {name, qty: Number(draft.guests) || 0, menu_item_id: null})} />
            </div>)}
            <button type="button" className="btn secondary ev-start" onClick={() => set({menu: [...draft.menu, {course: "", time: "", items: []}]})}><Plus size={14} />Add course</button>
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip ev-allergen-chip">Guests' allergies and diets</span></div>
            {draft.allergies.map((a, i) => <div key={i} className="ev-allergy-edit">
              <input aria-label="Who" maxLength={60} value={a.who} onChange={e => set({allergies: draft.allergies.map((x, n) => n === i ? {...x, who: e.target.value} : x)})} placeholder="Table 2 · seat 4" />
              <input aria-label="Allergy or diet" maxLength={80} value={a.what} onChange={e => set({allergies: draft.allergies.map((x, n) => n === i ? {...x, what: e.target.value} : x)})} placeholder="Shellfish" />
              <input id={`ev-plan-${i}`} aria-label="Plan" maxLength={120} value={a.plan} onChange={e => set({allergies: draft.allergies.map((x, n) => n === i ? {...x, plan: e.target.value} : x)})} placeholder="Swap the starter" />
              <button type="button" className="ev-icon" aria-label="Remove" onClick={() => set({allergies: draft.allergies.filter((_, n) => n !== i)})}><X size={16} /></button>
            </div>)}
            <button type="button" className="btn secondary ev-start" onClick={() => set({allergies: [...draft.allergies, {who: "", what: "", plan: ""}]})}><Plus size={14} />Add allergy</button>
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Run of show</span></div>
            {draft.timeline.map((t, i) => <div key={i} className="ev-moment-edit">
              <input aria-label="Time" className="ev-qty" maxLength={20} value={t.time} onChange={e => set({timeline: draft.timeline.map((x, n) => n === i ? {...x, time: e.target.value} : x)})} placeholder="6:00 PM" />
              <input aria-label="What happens" maxLength={120} value={t.what} onChange={e => set({timeline: draft.timeline.map((x, n) => n === i ? {...x, what: e.target.value} : x)})} placeholder="Guests arrive · passed bites" />
              <button type="button" className="ev-icon" aria-label="Remove" onClick={() => set({timeline: draft.timeline.filter((_, n) => n !== i)})}><X size={16} /></button>
            </div>)}
            <button type="button" className="btn secondary ev-start" onClick={() => set({timeline: [...draft.timeline, {time: "", what: ""}]})}><Plus size={14} />Add a moment</button>
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Bar, setup and notes</span></div>
            <Field label="Bar (one per line)"><textarea id="ev-bar" rows={3} maxLength={2000} value={draft.bar} onChange={e => set({bar: e.target.value})} placeholder={"Premium package · 4 hours\nProsecco toast at 7 PM"} /></Field>
            <Field label="Setup (one per line)"><textarea id="ev-setup" rows={3} maxLength={2000} value={draft.setup} onChange={e => set({setup: e.target.value})} placeholder={"5 rounds of 9 · black linen\nMic and screen for the toast"} /></Field>
            <Field label="Notes"><textarea id="ev-notes" rows={2} maxLength={2000} value={draft.notes} onChange={e => set({notes: e.target.value})} /></Field>
          </section>
        </div>

        <div className="ev-stack ev-aside">
          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Team</span><small>{`${draft.staff.length} picked`}</small></div>
            {/* Each role folds shut: closed, it shows only who is picked; tap the role to see everyone. */}
            {groups.length ? <div className="ev-groups">{groups.map(g => {
              const expanded = openGroups.includes(g.role);
              const picked = g.people.filter(p => draft.staff.includes(p.user_id));
              const shown = expanded ? g.people : picked;
              return <div key={g.role} className="ev-group">
                <button type="button" className="ev-group-toggle" aria-expanded={expanded} onClick={() => setOpenGroups(expanded ? openGroups.filter(r => r !== g.role) : [...openGroups, g.role])}>
                  <span>{g.role}</span><small>{`${picked.length} of ${g.people.length}`}</small><ChevronDown size={16} aria-hidden="true" />
                </button>
                {shown.length > 0 && <div className="ev-people-pick">
                  {shown.map(p => <button key={p.user_id} type="button" className="ev-chip" aria-pressed={draft.staff.includes(p.user_id)} onClick={() => togglePerson(p.user_id)}>
                    {p.name}{scheduled.includes(p.user_id) && <Check size={14} aria-label="on the schedule that day" />}</button>)}
                </div>}
              </div>;
            })}</div> : <p className="muted">No one on the team yet.</p>}
            {scheduled.length > 0 && <small className="muted">✓ = on the schedule that day</small>}
          </section>

          <section className="panel ev-card">
            <div className="ev-label-row"><span className="section-chip">Payment</span><small>Managers only</small></div>
            <div className="ev-grid2">
              <Field label="Minimum spend"><input id="ev-min" inputMode="decimal" placeholder="$0" value={draft.pay.minimum_spend ?? ""} onChange={e => set({pay: {...draft.pay, minimum_spend: e.target.value === "" ? null : Number(e.target.value.replace(/[^\d.]/g, "")) || 0}})} /></Field>
              <Field label="Deposit"><input id="ev-dep" inputMode="decimal" placeholder="$0" value={draft.pay.deposit ?? ""} onChange={e => set({pay: {...draft.pay, deposit: e.target.value === "" ? null : Number(e.target.value.replace(/[^\d.]/g, "")) || 0}})} /></Field>
            </div>
            <Field label="Gratuity"><input id="ev-grat" maxLength={120} value={draft.pay.gratuity} onChange={e => set({pay: {...draft.pay, gratuity: e.target.value}})} placeholder="20% included" /></Field>
            <div className="ev-chips"><button type="button" className="ev-chip" aria-pressed={draft.pay.deposit_paid} onClick={() => set({pay: {...draft.pay, deposit_paid: !draft.pay.deposit_paid}})}>Deposit paid</button></div>
          </section>
        </div>
      </div>

      {/* Draft or confirmed, chosen where the form ends (Gaby, Dec 27). Cancelled is on the event page; an event already cancelled can be brought back here. */}
      <section className="panel ev-card ev-when-save">
        <p className="ev-label">When you save</p>
        <div className="ev-save-choice" role="radiogroup" aria-label="When you save">
          {([["draft", "Keep as draft", "Only managers see it"], ["confirmed", "Confirm event", draft.staff.length ? `Sent to the ${draft.staff.length === 1 ? "1 person" : `${draft.staff.length} people`} on it` : "The team can see it"]] as const).map(([value, label, hint]) =>
            <button key={value} type="button" role="radio" aria-checked={draft.status === value} className="ev-save-opt" onClick={() => set({status: value})}><b>{label}</b><small>{hint}</small></button>)}
          {draft.status === "cancelled" && <button type="button" role="radio" aria-checked className="ev-save-opt"><b>Cancelled</b><small>Pick one of the others to bring it back</small></button>}
        </div>
      </section>
      <div className="ev-bar">
        {draft.status === "draft"
          ? <span className="ev-bar-note">Drafts stay with managers until you confirm the event.</span>
          : <button type="button" role="switch" aria-checked={tell} className="ev-switch" onClick={() => setTell(v => !v)}><i aria-hidden="true" />Tell the team when I save</button>}
        <button type="button" className="btn secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : draft.status === "draft" ? "Save draft" : "Save event"}</button>
      </div>
    </section>;
  }

  // ── One event ──
  if (open && quoting && canManage) {
    return <EventQuote event={open} restaurantId={restaurantId} restaurantName={restaurantName} contact={open.contact} pay={pay}
      onBack={() => { setQuoting(false); window.scrollTo(0, 0); }} />;
  }
  if (open) {
    const mine = confirms.find(c => c.user_id === userId);
    const onIt = open.staff.includes(userId);
    const sinceMine = mine ? changes.filter(c => c.version > mine.version) : [];
    const kitchen = sheet === "kitchen";
    const menuDishes = open.menu.flatMap(c => c.items).map(d => ({name: d.name, codes: codesOf(itemFor(d))}));
    const confirmedNow = open.staff.filter(id => confirms.some(c => c.user_id === id && c.version === open.version));
    const waiting = open.staff.filter(id => id !== userId && !confirmedNow.includes(id));
    const sent = canTrackSent && open.sent_at ? open.sent_at : null;
    const stale = sent != null && (open.sent_version ?? 0) < open.version;
    // The sheet on screen (full BEO or kitchen) is the one that prints. Money stays off paper.
    const print = async () => eventSheet({
      name: open.name, startsAt: open.starts_at, day: day(open.starts_at), time: `${hour(open.starts_at)} – ${hour(open.ends_at)}`,
      guests: open.guests, room: open.room, contact: open.contact, serviceStyle: open.service_style, status: STATUS[open.status], version: open.version,
      menu: open.menu.map(c => ({course: c.course, time: c.time, items: c.items.map(d => ({name: d.name, qty: d.qty, codes: [...new Set((itemFor(d)?.allergens ?? []).flatMap(n => allergenCode(n) === "NONE" ? ["NONE"] : allergenCodes(n)))]}))})),
      allergies: open.allergies.map(a => ({...a, code: allergenCode(a.what)})), timeline: open.timeline, bar: open.bar, setup: open.setup,
      team: open.staff.map(id => `${nameOf(id)}${roleOf(id) ? `, ${roleOf(id)}` : ""}`), notes: open.notes, kitchen, updated: open.updated_at,
    }, {restaurant: restaurantName});
    // Which sheet you're looking at, on its own line; what you can do with it, below (Dec 27).
    const tools = <div className="ev-tools">
      <div className="ev-seg" role="group" aria-label="Sheet"><button type="button" className="ev-chip" aria-pressed={!kitchen} onClick={() => setSheet("full")}>Full BEO</button><button type="button" className="ev-chip" aria-pressed={kitchen} onClick={() => setSheet("kitchen")}>Kitchen sheet</button></div>
      <div className="ev-actions">
      {canManage && <button type="button" className="btn secondary" onClick={() => startEdit(toDraft(open, pay), open.id)}>Edit</button>}
      <DownloadSheet variant="button" buttonLabel="Print" busyLabel="Preparing the sheet" label={kitchen ? "Download the kitchen sheet to print" : "Download the BEO to print"} build={print} />
      {canManage
        ? <button type="button" className="btn secondary" onClick={() => { setQuoting(true); setError(""); setMessage(""); window.scrollTo(0, 0); }}>Quote</button>
        : open.status !== "cancelled" && (!mine || mine.version < open.version) && <button type="button" className="btn" onClick={() => void confirmRead(open)}>Confirm I read it</button>}
      </div>
    </div>;
    return <section className="mx-auto max-w-5xl ev">
      <button type="button" className="btn secondary ev-start" onClick={backToList}><ArrowLeft size={16} />Events</button>
      <ScreenHeader eyebrow={`BEO · version ${open.version}`} title={open.name} action={tools} />
      <Notice text={error} error />
      <Notice text={message} />
      {/* A draft says what it is and what to do next, with one button (Gaby, Dec 27). */}
      {canManage && open.status === "draft" && <section className="panel ev-card ev-sent ev-draft">
        <p className="ev-label"><span className="ev-dot" aria-hidden="true" />{`Draft · version ${open.version}`}</p>
        <p className="muted">{open.staff.length
          ? `Only managers see it. When it's ready, confirm it: it's posted in the team chats, and the ${open.staff.length === 1 ? "1 person" : `${open.staff.length} people`} on it are asked to confirm they read it.`
          : "Only managers see it. When it's ready, confirm it: it's posted in the team chats so everyone can read it."}</p>
        <button type="button" className="btn ev-start" disabled={busy} onClick={() => void setStatusAndTell(open, "confirmed")}>Confirm and send to the team</button>
      </section>}
      {canManage && open.status !== "draft" && <section className="panel ev-card ev-sent">
        <p className="ev-label"><span className={`ev-dot ${open.status}`} aria-hidden="true" />{`${STATUS[open.status]} · version ${open.version}`}</p>
        <div className="ev-sent-row">
          {sent && !stale
            ? <p className="ev-sent-line"><span className="ev-tick" aria-hidden="true"><Check size={12} /></span><b>{`Sent to the team ${sentLabel(sent)}`}</b><span className="muted">{`· version ${open.sent_version}`}</span></p>
            : <p className="ev-sent-line">{sent ? <><b>Changed since you sent it</b><span className="muted">{`· sent version ${open.sent_version}, now version ${open.version}`}</span></> : <b>Not sent to the team yet</b>}</p>}
          {(!sent || stale) && <button type="button" className="btn" disabled={busy} onClick={() => void sendToTeam(open)}>{sent ? "Send again" : "Send to the team"}</button>}
        </div>
        {open.staff.length > 0 && open.status === "confirmed" && <div className="ev-sent-row">
          <span className="ev-progress" role="progressbar" aria-label="Confirmed" aria-valuemin={0} aria-valuemax={open.staff.length} aria-valuenow={confirmedNow.length}><i style={{width: `${Math.round(confirmedNow.length / open.staff.length * 100)}%`}} /></span>
          <small className="muted">{`${confirmedNow.length} of ${open.staff.length} confirmed`}</small>
          {sent && waiting.length > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => void remind(open, waiting)}>{`Remind the ${waiting.length}`}</button>}
        </div>}
      </section>}
      {mine && sinceMine.length > 0 && <section className="panel ev-card ev-changed">
        <p className="ev-label">Changed since you confirmed</p>
        <p>{sinceMine.flatMap(c => c.fields).filter((f, i, all) => all.indexOf(f) === i).map(f => FIELD_NAMES[f] ?? f).join(" · ")}
          {sinceMine.some(c => c.fields.includes("guests")) && ` · Guests ${sinceMine.at(-1)?.guests_before} → ${open.guests}`}</p>
      </section>}
      <section className="panel ev-card"><div className="ev-facts">
        <div><span>Date</span><b>{day(open.starts_at)}</b></div>
        <div><span>Time</span><b>{hour(open.starts_at)} – {hour(open.ends_at)}</b></div>
        <div><span>Guests</span><b>{open.guests} guaranteed</b></div>
        {open.room && <div><span>Room</span><b>{open.room}</b></div>}
        {!kitchen && open.contact && <div><span>Contact</span><b>{open.contact}</b></div>}
        {!canManage && <div><span>Status</span><b>{STATUS[open.status]}</b></div>}
      </div></section>
      <div className="ev-columns">
        <div className="ev-stack">
          <section className="panel ev-card">
            <div className="ev-label-row"><p className="ev-label">Menu</p>{open.service_style && <small>{open.service_style}</small>}</div>
            {open.menu.length ? open.menu.map((c, i) => <div key={i} className="ev-rows">
              <p className="ev-course">{c.course}{c.time ? ` · ${c.time}` : ""}</p>
              {/* Each dish shows how many allergens it has; tap it for the codes. A dish a guest can't have says so in red, never behind a tap (Gaby, Dec 27). */}
              {c.items.map((d, j) => {
                const key = `${i}-${j}`, item = itemFor(d), dishCodes = codesOf(item), hits = clashesFor(dishCodes, open.allergies), hitCodes = hits.map(h => h.code), shown = openDish === key;
                return <Fragment key={j}>
                  <button type="button" className="ev-row ev-dish-row" aria-expanded={dishCodes.length ? shown : undefined} onClick={() => dishCodes.length && setOpenDish(shown ? "" : key)}>
                    <span className="ev-dish-name">{d.name}</span>
                    <span className="ev-dish-right">{hits.length ? <span className="ev-flag"><AlertTriangle size={12} aria-hidden="true" />{flagWords(hits, false)}{hits[0].allergy.who.trim() && <span>{`· ${hits[0].allergy.who.trim()}`}</span>}</span>
                      : item ? dishCodes.length > 0 && <span className="ev-count">{dishCodes.length === 1 ? "1 allergen" : `${dishCodes.length} allergens`}</span>
                      : <small className="muted">Check with the kitchen</small>}<b>{d.qty || "—"}</b></span>
                  </button>
                  {shown && <div className="ev-dish-open"><span className="ev-dish-codes">{dishCodes.map(x => <i key={x} className={hitCodes.includes(x) ? "hit" : undefined}>{x}</i>)}</span></div>}
                </Fragment>;
              })}
            </div>) : <p className="muted">No menu yet.</p>}
          </section>
          {!kitchen && open.bar.length > 0 && <section className="panel ev-card"><p className="ev-label">Bar</p><div className="ev-rows">{open.bar.map(l => <div key={l} className="ev-row"><span>{l}</span></div>)}</div></section>}
          {!kitchen && open.setup.length > 0 && <section className="panel ev-card"><p className="ev-label">Room setup</p><div className="ev-rows">{open.setup.map(l => <div key={l} className="ev-row"><span>{l}</span></div>)}</div></section>}
          {open.notes && <section className="panel ev-card"><p className="ev-label">Notes</p><p>{open.notes}</p></section>}
        </div>
        <div className="ev-stack">
          {/* White with a lime edge (option A, Dec 27). Each guest says which dishes still have their allergen. */}
          <section className="panel ev-card ev-guests" aria-label="Guests' allergies">
            <div className="ev-label-row"><p className="ev-label">Guests' allergies and diets</p>{open.allergies.length > 0 && <small>{`${open.allergies.length} ${open.allergies.length === 1 ? "note" : "notes"}`}</small>}</div>
            {open.allergies.length ? <div className="ev-rows">{open.allergies.map((a, i) => {
              const code = guestCode(a), dishes = code ? menuDishes.filter(x => clashesFor(x.codes, [a]).length > 0).map(x => x.name) : [];
              return <Fragment key={i}>
                <div className="ev-row"><span><b>{a.who || "Guest"}</b><small>{a.plan.trim() ? `${a.what} · Plan: ${a.plan}` : a.what}</small></span>{code && <span className="ev-dish-codes"><i>{code}</i></span>}</div>
                {dishes.length > 0 && (a.plan.trim() ? <small className="muted">{`In ${dishes.join(" · ")}`}</small>
                  : <p className="ev-clash"><b>{`In ${dishes.join(" · ")}.`}</b> No plan yet.</p>)}
              </Fragment>;
            })}</div> : <p className="muted">No guest allergies recorded yet. Ask the client when you confirm the guest count.</p>}
            <p className="ev-kitchen-line">Always confirm with the kitchen before serving.</p>
          </section>
          {open.timeline.length > 0 && <section className="panel ev-card"><p className="ev-label">Run of show</p><div className="ev-timeline">{open.timeline.map((t, i) => <div key={i}><b>{t.time}</b><span>{t.what}</span></div>)}</div></section>}
          <section className="panel ev-card">
            <div className="ev-label-row"><p className="ev-label">Team</p><small>{`${confirmedNow.length} of ${open.staff.length} confirmed`}</small></div>
            {/* One row per person, saying whether they read this version (Dec 27). Drafts haven't gone out, so they show no marks. */}
            {open.staff.length ? <div className="ev-rows">{open.staff.map(id => { const ok = confirmedNow.includes(id); return <div key={id} className="ev-row ev-person">
              <span>{nameOf(id)}{roleOf(id) && <small>{`${roleOf(id)}${id === userId ? " · you" : ""}`}</small>}{!roleOf(id) && id === userId && <small>you</small>}</span>
              {open.status === "confirmed" && (ok ? <b className="ev-read"><Check size={14} aria-hidden="true" />Read</b> : <small className="muted">Not yet</small>)}
            </div>; })}</div> : <p className="muted">No one assigned yet.</p>}
            {onIt && mine?.version === open.version && <p className="muted">You confirmed version {open.version}.</p>}
          </section>
          {canManage && !kitchen && <section className="panel ev-card">
            <div className="ev-label-row"><p className="ev-label">Payment</p><small>Managers only</small></div>
            {!pay || (pay.minimum_spend == null && pay.deposit == null && !pay.gratuity) ? <p className="muted">No deposit or minimum spend yet. Add them in Edit.</p> : <div className="ev-rows">
              <div className="ev-row"><span>Minimum spend</span><b>{money(pay?.minimum_spend ?? null)}</b></div>
              <div className="ev-row"><span>Deposit</span><b>{`${money(pay?.deposit ?? null)}${pay?.deposit != null ? (pay.deposit_paid ? " · paid" : " · not paid") : ""}`}</b></div>
              {pay?.gratuity && <div className="ev-row"><span>Gratuity</span><b>{pay.gratuity}</b></div>}
            </div>}
          </section>}
          {canManage && changes.length > 0 && <section className="panel ev-card"><p className="ev-label">Versions</p><div className="ev-rows">
            {changes.map(c => <div key={c.version} className="ev-row"><span>{`Version ${c.version} · ${c.fields.map(f => FIELD_NAMES[f] ?? f).join(", ")}`}<small>{nameOf(c.changed_by)} · {day(c.changed_at)}</small></span>{c.fields.includes("guests") && <b>{c.guests_before} → {c.guests_after}</b>}</div>)}
          </div></section>}
          {canManage && open.status === "confirmed" && (confirmCancel
            ? <div className="ev-confirm"><span>Cancel this event and tell the team?</span><div className="ev-actions"><button type="button" className="btn secondary" onClick={() => setConfirmCancel(false)}>Keep it</button><button type="button" className="btn secondary ev-danger" disabled={busy} onClick={() => void setStatusAndTell(open, "cancelled")}>Cancel event</button></div></div>
            : <button type="button" className="btn secondary ev-start" onClick={() => setConfirmCancel(true)}>Cancel event</button>)}
          {canManage && (confirmDelete
            ? <div className="ev-confirm"><span>Delete this event for everyone?</span><div className="ev-actions"><button type="button" className="btn secondary" onClick={() => setConfirmDelete(false)}>Keep it</button><button type="button" className="btn secondary ev-danger" disabled={busy} onClick={() => void remove(open)}>Delete</button></div></div>
            : <button type="button" className="btn secondary ev-start ev-danger" onClick={() => setConfirmDelete(true)}>Delete event</button>)}
        </div>
      </div>
    </section>;
  }

  // ── List ──
  const row = (e: EventRow) => {
    const d = new Date(e.starts_at), cancelled = e.status === "cancelled";
    return <button key={e.id} type="button" className={`ev-item${cancelled ? " cancelled" : ""}`} onClick={() => { setOpenId(e.id); setError(""); setMessage(""); window.scrollTo(0, 0); }}>
      <span className="ev-date" aria-hidden="true"><small>{d.toLocaleDateString("en-US", {month: "short"})}</small><b>{d.getDate()}</b></span>
      <span className="ev-item-text"><b>{e.name}</b><small>{`${e.guests} guests${e.room ? ` · ${e.room}` : ""} · ${hour(e.starts_at)}`}</small>
        {e.staff.includes(userId) && <span className="ev-you">{cancelled ? "You were on it" : "You're on it"}</span>}</span>
      <span className={`ev-status ${e.status}`}>{STATUS[e.status]}</span>
    </button>;
  };
  return <section className="mx-auto max-w-5xl ev">
    <ScreenHeader eyebrow="Today" title="Events" info="Private events and large groups, each with its BEO: menu, allergies, run of show and team. The kitchen gets its own sheet."
      action={canManage ? <button type="button" className="btn" onClick={() => startEdit(blank(), "")}>New event</button> : undefined} />
    <Notice text={error} error />
    <Notice text={message} />
    <p className="section-chip">Upcoming</p>
    {upcoming.length ? <div className="ev-list">{upcoming.map(row)}</div> : <p className="muted">{canManage ? "No events coming up. Tap New event to write the first BEO." : "No events coming up."}</p>}
    {canManage && upcoming.some(e => e.status === "draft") && <p className="muted ev-foot">Drafts show only to managers until you confirm them.</p>}
    {past.length > 0 && <>
      <button type="button" className="btn secondary ev-start" onClick={() => setShowPast(v => !v)}>{showPast ? "Hide past events" : `Past events (${past.length})`}</button>
      {showPast && <div className="ev-list">{past.map(row)}</div>}
    </>}
  </section>;
}

// Home: the next event this person works, in the next two weeks.
export function NextEventCard({restaurantId, userId, onOpen}: {restaurantId: string; userId: string; onOpen: () => void}) {
  const [next, setNext] = useState<Pick<EventRow, "id" | "name" | "starts_at" | "guests"> | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    const soon = new Date(Date.now() + 14 * 86_400_000).toISOString();
    void supabase.from("events").select("id, name, starts_at, guests").eq("restaurant_id", restaurantId).contains("staff", [userId]).eq("status", "confirmed")
      .gte("ends_at", new Date().toISOString()).lte("starts_at", soon).order("starts_at").limit(1)
      .then(({data, error}) => { if (live && !error) setNext(((data ?? [])[0] as typeof next) ?? null); });
    return () => { live = false; };
  }, [restaurantId, userId]);
  if (!next) return null;
  return <section className="panel ev-home">
    <p className="section-chip">Event</p>
    <b className="ev-home-title">{next.name}</b>
    <p className="muted">{`${day(next.starts_at)} · ${hour(next.starts_at)} · ${next.guests} guests. Read the BEO before you come in.`}</p>
    <button type="button" className="btn secondary" onClick={onOpen}>Open the BEO</button>
  </section>;
}
