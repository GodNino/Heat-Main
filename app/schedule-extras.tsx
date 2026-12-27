"use client";
// What the schedule couldn't do before (Gaby, Dec 27, mockup schedule-5): how many people you need, starting a week
// from last week or a saved one, and open shifts the team can ask for. All three need database update 100.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { addDays, copiedWeek, dayKey, formatHours, newCopies, notOnTimeOff, shiftLabel, weekStart, type Shift, type StaffNeeds } from "@/lib/schedule";
import { NEED_GROUPS, choiceFor, fromSaved, manyOf, needOf, ontoWeek, quickChoices, shiftsOn, toSaved, withNeed, type Half, type SavedShift, type Short } from "@/lib/schedule-easier";
import { ChoiceChips, DayBoxes, Pop, type Spot, type WeekData } from "./schedule-sheets";

const longDay = (day: Date) => day.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
/** "Dec 21 – Dec 27". */
export const weekHeading = (start: Date) => `${start.toLocaleDateString("en-US", {month: "short", day: "numeric"})} – ${addDays(start, 6).toLocaleDateString("en-US", {month: "short", day: "numeric"})}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Before update 100 the tables aren't there; say so instead of the database's words. */
export const needs100 = (message: string) => /open_shift|staff_needs|saved_weeks|PGRST20|schema cache/.test(message) ? "This needs database update 100." : message;

// ── How many you need ──
export function NeedsSheet({restaurantId, needs, positions, at, onSaved, onClose}: {restaurantId: string; needs: StaffNeeds | null; positions: string[]; at?: Spot; onSaved: (needs: StaffNeeds) => void; onClose: () => void}) {
  const [form, setForm] = useState<StaffNeeds | null>(needs);
  const [group, setGroup] = useState<(typeof NEED_GROUPS)[number]["key"]>("week");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {days} = NEED_GROUPS.find(g => g.key === group)!;
  const save = async () => {
    setBusy(true); setError("");
    const result = await supabase!.from("schedule_settings").upsert({restaurant_id: restaurantId, staff_needs: form ?? {}});
    setBusy(false);
    if (result.error) return setError(needs100(result.error.message));
    onSaved(form ?? {});
  };
  const step = (position: string, half: Half) => { const n = needOf(form, days[0], position)[half], name = `${position}, ${half ? "Dinner" : "Lunch"}`;
    return <span className="wkg-step" role="group" aria-label={name}>
      <button type="button" aria-label="One less" disabled={!n} onClick={() => setForm(withNeed(form, days, position, half, n - 1))}><Minus size={13} /></button>
      <b className={n ? "" : "none"}>{n}</b>
      <button type="button" aria-label="One more" onClick={() => setForm(withNeed(form, days, position, half, n + 1))}><Plus size={13} /></button>
    </span>; };
  return <Pop title="How many you need" at={at} tall onClose={onClose}>
    <p className="muted wkg-note">Set it once. The week turns red when a shift is short.</p>
    {error && <p role="alert" className="notice bad">{error}</p>}
    <div className="category-tabs" role="group" aria-label="Days">{NEED_GROUPS.map(g => <button key={g.key} type="button" aria-pressed={g.key === group} onClick={() => setGroup(g.key)}>{g.label}</button>)}</div>
    <div className="wkg-needs">
      <p className="wkg-need wkg-need-head"><span /><span>Lunch</span><span>Dinner</span></p>
      {positions.map(position => <div key={position} className="wkg-need"><b>{manyOf(position)}</b>{step(position, 0)}{step(position, 1)}</div>)}
    </div>
    <div className="wkg-acts"><button type="button" className="btn" disabled={busy} onClick={() => void save()}>Save</button></div>
  </Pop>;
}

// ── Start this week from ──
type Saved = {id: string; name: string; shifts: SavedShift[]; created_by: string | null};
const countOf = (n: number) => n === 1 ? "1 shift" : `${n} shifts`;
export function StartWeek({restaurantId, userId, start, week, mayPublish, weekOf, busy, at, onFill, onNext, onMessage, onClose}: {restaurantId: string; userId: string; start: Date; week: WeekData; mayPublish: (position: string) => boolean;
  weekOf: (from: Date) => Promise<Shift[]>; busy: boolean; at?: Spot; onFill: (rows: ReturnType<typeof copiedWeek> | ReturnType<typeof ontoWeek>) => void; onNext: () => void; onMessage: (text: string) => void; onClose: () => void}) {
  const [last, setLast] = useState<Shift[] | null>(null);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [ready, setReady] = useState(false);
  const [pick, setPick] = useState("last");
  const [date, setDate] = useState("");
  const [other, setOther] = useState<Shift[] | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [asking, setAsking] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const loadSaved = useCallback(async () => {
    const result = await supabase!.from("schedule_saved_weeks").select("id,name,shifts,created_by").eq("restaurant_id", restaurantId).order("name");
    setReady(!result.error); setSaved(result.error ? [] : (result.data ?? []) as Saved[]);
  }, [restaurantId]);
  const from = start.getTime();
  // The week on screen reloads now and then; only a different week should fetch these again.
  useEffect(() => { // eslint-disable-line react-hooks/exhaustive-deps
    let live = true;
    void weekOf(addDays(new Date(from), -7)).then(list => { if (live) setLast(list); }, () => { if (live) setLast([]); });
    void loadSaved();
    return () => { live = false; };
  }, [from, loadSaved]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherStart = date ? weekStart(new Date(`${date}T12:00:00`), week.settings.week_start) : null;
  const chooseDate = (value: string) => {
    setDate(value); setOther(null); setError("");
    if (!value) return;
    weekOf(weekStart(new Date(`${value}T12:00:00`), week.settings.week_start)).then(setOther, () => setError("That week couldn't be loaded. Try again."));
  };
  const onTeam = <T extends {user_id: string; position: string}>(list: T[]) => list.filter(s => mayPublish(s.position) && week.people.some(p => p.user_id === s.user_id));
  const chosen = saved.find(s => s.id === pick);
  const source = pick === "last" ? copiedWeek(onTeam(last ?? [])) : pick === "other" ? ontoWeek(onTeam(other ?? []), start, restaurantId) : chosen ? fromSaved(onTeam(chosen.shifts), start, restaurantId) : [];
  const rows = notOnTimeOff(newCopies(source as {user_id: string; starts_at: string}[], week.shifts), week.timeOff) as typeof source;
  const loading = pick === "last" ? last === null : pick === "other" && !!date && other === null && !error;
  const mine = week.shifts.filter(s => mayPublish(s.position));
  const save = async () => {
    const label = name?.trim();
    if (!label) return setError("Give the week a name.");
    setWorking(true); setError("");
    const result = await supabase!.from("schedule_saved_weeks").insert({restaurant_id: restaurantId, name: label, shifts: toSaved(mine)});
    setWorking(false);
    if (result.error) return setError(/duplicate|unique/.test(result.error.message) ? "There's already a saved week with that name." : needs100(result.error.message));
    setName(null); onMessage(`"${label}" is saved.`); await loadSaved();
  };
  const drop = async (id: string) => {
    if (asking !== id) return setAsking(id);
    setWorking(true);
    const result = await supabase!.from("schedule_saved_weeks").delete().eq("id", id);
    setWorking(false); setAsking("");
    if (result.error) return setError(needs100(result.error.message));
    if (pick === id) setPick("last");
    await loadSaved();
  };
  const row = (key: string, title: ReactNode, sub: ReactNode, end?: ReactNode) => <li key={key} className="wkg-pick"><label><input type="radio" name="start-from" checked={pick === key} onChange={() => { setPick(key); setError(""); }} /><span><b>{title}</b><small>{sub}</small></span></label>{end}</li>;
  return <Pop title="Start this week from" at={at} tall onClose={onClose}>
    {error && <p role="alert" className="notice bad">{error}</p>}
    <ul className="wkg-list">
      {row("last", "Last week", <><span>{weekHeading(addDays(start, -7))}</span>{" · "}<span>{last === null ? "Loading…" : countOf(onTeam(last).length)}</span></>)}
      {saved.map(s => row(s.id, <span data-no-translate>{s.name}</span>, <><span>{s.created_by === userId ? "Saved by you" : "Saved week"}</span>{" · "}<span>{countOf(s.shifts.length)}</span></>,
        <button type="button" className={`wkg-drop ${asking === s.id ? "bad" : ""}`} disabled={working} aria-label={asking === s.id ? undefined : `Delete ${s.name}`} onClick={() => void drop(s.id)}>{asking === s.id ? "Tap again to delete" : <Trash2 size={15} aria-hidden="true" />}</button>))}
      {row("other", "Another week…", otherStart ? <><span>{weekHeading(otherStart)}</span>{other && <>{" · "}<span>{countOf(onTeam(other).length)}</span></>}</> : "Choose the date")}
    </ul>
    {pick === "other" && <label className="wkg-field"><span className="wkg-label">Any day of that week</span><input type="date" className="wkg-input" value={date} onChange={e => chooseDate(e.target.value)} /></label>}
    <p className="muted wkg-note">Shifts come in as drafts. People on time off are skipped.</p>
    {!loading && !rows.length && (pick !== "other" || other) && <p className="muted wkg-note">Nothing new to bring from there.</p>}
    {name === null ? <div className="wkg-acts">
      <button type="button" className="btn" disabled={busy || working || loading || !rows.length} onClick={() => onFill(rows)}>Fill the week</button>
      {ready && mine.length > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => setName("")}>Save this week</button>}
      {mine.length > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={onNext}>Copy it to next week</button>}
    </div> : <>
      <label className="wkg-field"><span className="wkg-label">Name for this week</span><input type="text" className="wkg-input" maxLength={40} autoFocus placeholder="e.g. A normal week" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") void save(); }} /></label>
      <div className="wkg-acts"><button type="button" className="btn" disabled={working || !name.trim()} onClick={() => void save()}>Save</button><button type="button" className="btn secondary" onClick={() => setName(null)}>Cancel</button></div>
    </>}
  </Pop>;
}

// ── Open shifts ──
export type OpenShift = {id: string; position: string; starts_at: string; ends_at: string; mine: "asked" | "denied" | null; asks: {user_id: string; name: string; hours: number; overtime: boolean}[]};
export function useOpenShifts(restaurantId: string, again: unknown) {
  const [open, setOpen] = useState<OpenShift[]>([]);
  const reload = useCallback(async () => {
    const {data, error} = await supabase!.rpc("open_shift_list", {rid: restaurantId});
    setOpen(error || !Array.isArray(data) ? [] : data as OpenShift[]);
  }, [restaurantId]);
  useEffect(() => { void reload(); }, [reload, again]);
  return {open, reload};
}
const whenOf = (s: {starts_at: string; ends_at: string}) => `${longDay(new Date(s.starts_at))} · ${shiftLabel(s)}`;

export function PostOpen({day, half, short, week, positions, restaurantId, busy, at, onPost, onClose}: {day: Date; half: Half; short: Short[]; week: WeekData; positions: string[]; restaurantId: string; busy: boolean; at?: Spot;
  onPost: (row: {restaurant_id: string; position: string; starts_at: string; ends_at: string}) => void; onClose: () => void}) {
  const choices = quickChoices(week.settings);
  const ahead = (d: Date) => dayKey(d) >= dayKey(new Date());
  const [on, setOn] = useState(dayKey(day));
  const [name, setName] = useState(choiceFor(half, day, week.settings).name);
  const [position, setPosition] = useState(positions.find(p => short.some(s => same(s.position, p))) ?? positions[0] ?? "");
  const choice = choices.find(c => c.name === name) ?? choices[0];
  const picked = week.days.find(d => dayKey(d) === on && ahead(d));
  const row = picked && position ? shiftsOn([picked], choice, {restaurant_id: restaurantId, user_id: "", position})[0] : null;
  const late = !!row && Date.parse(row.starts_at) <= Date.now();
  return <Pop title="Post an open shift" at={at} tall onClose={onClose}>
    <p className="muted wkg-note">The team in this position can ask for it. You choose who works it.</p>
    <div className="wkg-field"><span className="wkg-label">Position</span><div className="category-tabs" role="group" aria-label="Position">{positions.map(p => <button key={p} type="button" aria-pressed={p === position} onClick={() => setPosition(p)}>{p}</button>)}</div></div>
    <div className="wkg-field"><span className="wkg-label">Shift</span><ChoiceChips choices={choices} value={name} onPick={setName} /></div>
    <div className="wkg-field"><span className="wkg-label">Day</span><DayBoxes days={week.days} on={new Set([on])} off={key => key < dayKey(new Date())} onTap={setOn} /></div>
    {late && <p className="wkg-why">This shift has already started.</p>}
    <div className="wkg-acts"><button type="button" className="btn" disabled={busy || !row || late} onClick={() => { if (row) onPost({restaurant_id: row.restaurant_id, position: row.position, starts_at: row.starts_at, ends_at: row.ends_at}); }}>Post open shift</button></div>
  </Pop>;
}

/** Everyone who asked for one open shift, with the hours they'd reach. */
function Askers({shift, busy, onDecide}: {shift: OpenShift; busy: boolean; onDecide: (shift: OpenShift, person: OpenShift["asks"][number], yes: boolean) => void}) {
  return shift.asks.length ? <ul className="wkg-list">{shift.asks.map(a => <li key={a.user_id} className="wkg-fix">
    <b data-no-translate>{a.name}</b>
    <small className={a.overtime ? "bad" : ""}><span>{`${formatHours(a.hours)} this week with it`}</span>{a.overtime && <>{" · "}<span>Overtime</span></>}</small>
    <span className="wkg-acts"><button type="button" className="btn" disabled={busy} onClick={() => onDecide(shift, a, true)}>Approve</button><button type="button" className="btn secondary" disabled={busy} onClick={() => onDecide(shift, a, false)}>Deny</button></span>
  </li>)}</ul> : <p className="muted wkg-note">Nobody has asked for it yet.</p>;
}
type Decide = {busy: boolean; onDecide: (shift: OpenShift, person: OpenShift["asks"][number], yes: boolean) => void; onTakeBack: (shift: OpenShift) => void};
export function OpenInfo({shift, at, onClose, ...rest}: {shift: OpenShift; at?: Spot; onClose: () => void} & Decide) {
  return <Pop title="Open shift" sub={<><span>{shift.position}</span>{` · ${whenOf(shift)}`}</>} at={at} tall onClose={onClose}>
    <Askers shift={shift} busy={rest.busy} onDecide={rest.onDecide} />
    <div className="wkg-acts"><button type="button" className="btn secondary" disabled={rest.busy} onClick={() => rest.onTakeBack(shift)}>Take it back</button></div>
  </Pop>;
}
/** In Requests: only the open shifts somebody asked for. */
export function OpenRequests({open, busy, onDecide}: {open: OpenShift[]} & Omit<Decide, "onTakeBack">) {
  const wanted = open.filter(o => o.asks.length);
  return wanted.length ? <>
    <span className="section-chip">{`Open shifts · ${wanted.length}`}</span>
    {wanted.map(shift => <div key={shift.id} className="panel wkg-open"><p><b>{whenOf(shift)}</b><small>{shift.position}</small></p><Askers shift={shift} busy={busy} onDecide={onDecide} /></div>)}
  </> : null;
}
/** In My shifts: what's open for your position. */
export function OpenForMe({open, busy, onWant}: {open: OpenShift[]; busy: boolean; onWant: (shift: OpenShift, want: boolean) => void}) {
  return open.length ? <section className="mb-6">
    <p className="eyebrow muted mb-2">Open shifts</p>
    <ul className="wkg-list wkg-review wkg-mine">{open.map(shift => <li key={shift.id}>
      <span><b>{longDay(new Date(shift.starts_at))}</b><small><span>{shift.position}</span>{` · ${shiftLabel(shift)}`}</small>{shift.mine === "asked" && <small>You asked for it. Your manager decides.</small>}</span>
      {shift.mine === "asked" ? <button type="button" className="btn secondary" disabled={busy} onClick={() => onWant(shift, false)}>Cancel</button>
        : shift.mine === "denied" ? <span className="wkg-kind">Not this time</span>
        : <button type="button" className="btn" disabled={busy} onClick={() => onWant(shift, true)}>I want it</button>}
    </li>)}</ul>
  </section> : null;
}
