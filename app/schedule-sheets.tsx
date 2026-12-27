"use client";
// The small pop-ups of the week (Gaby, Dec 27, mockups schedule-3 and schedule-4): add a shift, what to do with a
// shift, who can take it, what needs fixing, and what Publish is about to send. On a computer they open next to
// what was clicked; on a phone they come up from the bottom.
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, X } from "lucide-react";
import { WARNING_TEXT, allWarnings, approvedOffOn, dayKey, formatHours, shiftHours, shiftLabel, shortTime, atTime, type ScheduleSettings, type Shift, type TimeOff, type Unavailability, type Warning } from "@/lib/schedule";
import { choiceFor, fits, quickChoices, reviewOf, shiftsOn, type Choice, type Half } from "@/lib/schedule-easier";
import type { TeamTraining } from "@/lib/team-training";

export type Person = {user_id: string; name: string; role: string};
export type Spot = {x: number; y: number} | null;
export type WeekData = {people: Person[]; days: Date[]; shifts: Shift[]; unavailable: Unavailability[]; timeOff: TimeOff[]; settings: ScheduleSettings; hours: Map<string, number>};
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const longDay = (day: Date) => day.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
const shortDay = (day: Date) => day.toLocaleDateString("en-US", {weekday: "short"});

/** Next to a button or a box: under it, and kept on the screen. */
export const under = (el: Element, right = false): Spot => { const r = el.getBoundingClientRect(); return {x: right ? r.right - 380 : r.left, y: r.bottom + 8}; };

export function Pop({title, sub, at, tall, onClose, children}: {title: ReactNode; sub?: ReactNode; at?: Spot; tall?: boolean; onClose: () => void; children: ReactNode}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return <div className={`sched-sheet wkg-pop${at ? " wkg-at" : ""}`} role="dialog" aria-modal="true" aria-labelledby="wkg-title" onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    style={at ? {"--x": `${Math.round(at.x)}px`, "--y": `${Math.round(at.y)}px`, "--h": tall ? "620px" : "340px"} as CSSProperties : undefined}>
    <div className="panel wkg-panel">
      <div className="wkg-head"><h2 id="wkg-title">{title}</h2>{sub && <span className="muted">{sub}</span>}<button type="button" aria-label="Close" onClick={onClose}><X size={14} /></button></div>
      {children}
    </div>
  </div>;
}

/** The week as seven small boxes, to pick days. */
export function DayBoxes({days, on, off, onTap}: {days: Date[]; on: Set<string>; off: (key: string) => boolean; onTap: (key: string) => void}) {
  return <div className="wkg-days" role="group" aria-label="Days">{days.map(day => { const key = dayKey(day);
    return <button key={key} type="button" aria-pressed={on.has(key)} disabled={off(key)} aria-label={longDay(day)} onClick={() => onTap(key)}>{shortDay(day)}</button>; })}</div>;
}
const flip = (set: Set<string>, key: string) => { const next = new Set(set); if (!next.delete(key)) next.add(key); return next; };

/** What would be wrong with these new shifts, a line per day. */
function Clashes({rows, week}: {rows: {user_id: string; position: string; starts_at: string; ends_at: string; restaurant_id: string}[]; week: WeekData}) {
  const found = rows.flatMap((row, i) => { const w = allWarnings({...row, id: `new-${i}`, note: "", published: false}, week.shifts, week.unavailable, week.timeOff, week.settings.overtime_daily); return w.length ? [{day: new Date(row.starts_at), w: w[0]}] : []; });
  return found.length ? <ul className="wkg-clash">{found.map(f => <li key={dayKey(f.day)}><AlertTriangle size={12} aria-hidden="true" /><b>{shortDay(f.day)}</b><span>{WARNING_TEXT[f.w]}</span></li>)}</ul> : null;
}

const choiceTime = (c: Choice) => { const d = new Date(2026, 0, 5); return `${shortTime(atTime(d, c.start))}–${shortTime(atTime(d, c.end))}`; };
export function ChoiceChips({choices, value, onPick}: {choices: Choice[]; value: string; onPick: (name: string) => void}) {
  return <div className="category-tabs wkg-chips" role="group" aria-label="Shift">{choices.map(c => <button key={c.name} type="button" aria-pressed={c.name === value} onClick={() => onPick(c.name)}><span>{c.name}</span><small>{choiceTime(c)}</small></button>)}</div>;
}

export function QuickAdd({person, position, day, half, at, week, restaurantId, busy, note, onAdd, onOther, onClose}: {person: Person; position: string; day: Date; half?: Half; at: Spot; week: WeekData; restaurantId: string; busy: boolean; note?: string;
  onAdd: (rows: ReturnType<typeof shiftsOn>) => void; onOther: (choice: Choice) => void; onClose: () => void}) {
  const choices = quickChoices(week.settings);
  const [name, setName] = useState(() => (half === undefined ? choices[0].name === "Lunch" && !week.settings.shift_presets.length ? choiceFor(1, day, week.settings) : choices[0] : choiceFor(half, day, week.settings)).name);
  const [on, setOn] = useState(() => new Set([dayKey(day)]));
  const choice = choices.find(c => c.name === name) ?? choices[0];
  const rows = shiftsOn(week.days.filter(d => on.has(dayKey(d))), choice, {restaurant_id: restaurantId, user_id: person.user_id, position});
  return <Pop title={<span data-no-translate>{person.name}</span>} sub={<>{longDay(day)}{position && <>{" · "}<span>{position}</span></>}</>} at={at} onClose={onClose}>
    {note && <p className="muted wkg-note">{note}</p>}
    <div className="wkg-field"><span className="wkg-label">Shift</span><ChoiceChips choices={choices} value={name} onPick={setName} /></div>
    <div className="wkg-field"><span className="wkg-label">Days</span><DayBoxes days={week.days} on={on} off={key => !!approvedOffOn(person.user_id, key, week.timeOff)} onTap={key => setOn(flip(on, key))} /></div>
    <Clashes rows={rows} week={week} />
    <div className="wkg-acts">
      <button type="button" className="btn" disabled={busy || !rows.length} onClick={() => onAdd(rows)}>{!rows.length ? "Add shifts" : rows.length === 1 ? "Add 1 shift" : `Add ${rows.length} shifts`}</button>
      <button type="button" className="btn secondary" onClick={() => onOther(choice)}>Other time or position</button>
    </div>
  </Pop>;
}

/** Who could work this shift: the same position, nothing in the way, fewest hours first. */
export const takers = (shift: Shift, week: WeekData) => week.people.filter(p => p.user_id !== shift.user_id && same(p.role, shift.position) && fits(shift, p.user_id, week.shifts, week.unavailable, week.timeOff))
  .sort((a, b) => (week.hours.get(a.user_id) ?? 0) - (week.hours.get(b.user_id) ?? 0) || a.name.localeCompare(b.name));

export function ShiftActions({shift, name, week, busy, mayRemove, onTime, onGive, onCopy, onCall, onRemove, onClose}: {shift: Shift; name: string; week: WeekData; busy: boolean; mayRemove: boolean;
  onTime: () => void; onGive: () => void; onCopy: () => void; onCall: () => void; onRemove: () => void; onClose: () => void}) {
  const free = takers(shift, week).length;
  const row = (label: string, onClick: () => void, sub?: ReactNode, bad = false) => <li><button type="button" className={bad ? "bad" : ""} disabled={busy} onClick={onClick}><span><b>{label}</b>{sub && <small>{sub}</small>}</span>{!bad && <ChevronRight size={16} aria-hidden="true" />}</button></li>;
  const warnings = allWarnings(shift, week.shifts, week.unavailable, week.timeOff, week.settings.overtime_daily);
  return <Pop title={<span data-no-translate>{name}</span>} sub={<><span>{shift.position}</span>{` · ${longDay(new Date(shift.starts_at))} · ${shiftLabel(shift)}`}</>} onClose={onClose}>
    {warnings.length > 0 && <p className="wkg-why"><AlertTriangle size={12} aria-hidden="true" /><span>{WARNING_TEXT[warnings[0]]}</span></p>}
    <ul className="wkg-list">
      {row("Change the time or position", onTime, shiftLabel(shift))}
      {row("Give it to someone else", onGive, free === 1 ? "1 person is free" : `${free} people are free`)}
      {row("Copy to other days", onCopy)}
      {row(shift.on_call ? "Mark as working" : "Mark as on call", onCall)}
      {mayRemove && row("Remove this shift", onRemove, undefined, true)}
    </ul>
  </Pop>;
}

export function GiveTo({shift, name, week, at, busy, onGive, onOther, onClose}: {shift: Shift; name: string; week: WeekData; at?: Spot; busy: boolean; onGive: (person: Person) => void; onOther: () => void; onClose: () => void}) {
  const free = takers(shift, week);
  return <Pop title="Give to someone else" at={at} tall onClose={onClose}>
    <p className="muted wkg-note"><span data-no-translate>{name}</span>{` · ${longDay(new Date(shift.starts_at))} · ${shiftLabel(shift)}`}</p>
    {free.length ? <ul className="wkg-list">{free.map(p => { const after = (week.hours.get(p.user_id) ?? 0) + shiftHours(shift);
      return <li key={p.user_id}><button type="button" disabled={busy} onClick={() => onGive(p)}><span><b data-no-translate>{p.name}</b><small className={after > week.settings.overtime_weekly ? "bad" : ""}>{`${formatHours(after)} this week with it`}</small></span><ChevronRight size={16} aria-hidden="true" /></button></li>; })}</ul>
      : <p className="muted wkg-note">Nobody else in this position is free then.</p>}
    <div className="wkg-acts"><button type="button" className="btn secondary" onClick={onOther}>Choose anyone</button></div>
  </Pop>;
}

export function CopyDays({shift, name, week, busy, onCopy, onClose}: {shift: Shift; name: string; week: WeekData; busy: boolean; onCopy: (days: Date[]) => void; onClose: () => void}) {
  const own = dayKey(new Date(shift.starts_at));
  const [on, setOn] = useState<Set<string>>(new Set());
  const days = week.days.filter(d => on.has(dayKey(d)));
  const from = new Date(shift.starts_at), length = Date.parse(shift.ends_at) - from.getTime();
  const rows = days.map(d => { const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), from.getHours(), from.getMinutes()); return {restaurant_id: shift.restaurant_id, user_id: shift.user_id, position: shift.position, starts_at: start.toISOString(), ends_at: new Date(start.getTime() + length).toISOString()}; });
  return <Pop title="Copy to other days" sub={<><span data-no-translate>{name}</span>{` · ${shiftLabel(shift)}`}</>} onClose={onClose}>
    <DayBoxes days={week.days} on={on} off={key => key === own || !!approvedOffOn(shift.user_id, key, week.timeOff)} onTap={key => setOn(flip(on, key))} />
    <Clashes rows={rows} week={week} />
    <div className="wkg-acts"><button type="button" className="btn" disabled={busy || !days.length} onClick={() => onCopy(days)}>{!days.length ? "Add shifts" : days.length === 1 ? "Add 1 shift" : `Add ${days.length} shifts`}</button></div>
  </Pop>;
}

export function FixList({list, week, at, busy, mayRemove, onGive, onRemove, onClose}: {list: {shift: Shift; warnings: Warning[]}[]; week: WeekData; at?: Spot; busy: boolean; mayRemove: (shift: Shift) => boolean; onGive: (shift: Shift) => void; onRemove: (shift: Shift) => void; onClose: () => void}) {
  return <Pop title={`${list.length} to fix`} at={at} tall onClose={onClose}>
    {list.length ? <ul className="wkg-list">{list.map(({shift, warnings}) => <li key={shift.id} className="wkg-fix">
      <b data-no-translate>{week.people.find(p => p.user_id === shift.user_id)?.name ?? "Team member"}</b>
      <small>{`${longDay(new Date(shift.starts_at))} · ${shiftLabel(shift)}`}</small>
      <small className="bad">{warnings.map((w, i) => <span key={w}>{i > 0 && " · "}<span>{WARNING_TEXT[w]}</span></span>)}</small>
      <span className="wkg-acts">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => onGive(shift)}>Give to someone else</button>
        {mayRemove(shift) && <button type="button" className="btn secondary" disabled={busy} onClick={() => onRemove(shift)}>Remove</button>}
      </span>
    </li>)}</ul> : <p className="muted wkg-note">Nothing to fix this week.</p>}
  </Pop>;
}

export function Review({drafts, trainings, week, at, busy, fixes, other, onFix, onPublish, onClose}: {drafts: Shift[]; trainings: TeamTraining[]; week: WeekData; at?: Spot; busy: boolean; fixes: number; other?: string; onFix: () => void; onPublish: () => void; onClose: () => void}) {
  const {lines, people} = reviewOf(drafts);
  const told = new Set([...people, ...trainings.flatMap(t => t.people)]).size;
  const nameOf = (id: string) => week.people.find(p => p.user_id === id)?.name ?? "Team member";
  // One row per person, kind and hours: "Sat, Sun · 5p–11p" is one line, not two.
  const rows: {key: string; name: string; what: ReactNode; tag: string}[] = [];
  const news = new Map<string, {user: string; label: string; days: string[]}>();
  for (const {shift, kind} of lines) {
    const day = shortDay(new Date(shift.starts_at)), label = shiftLabel(shift);
    if (kind !== "changed") {
      const key = `${shift.user_id}|${label}`;
      const seen = news.get(key);
      if (seen) seen.days.push(day);
      else { const item = {user: shift.user_id, label, days: [day]}; news.set(key, item); rows.push({key, name: nameOf(shift.user_id), what: null, tag: "New"}); }
    }
    if (shift.was && kind === "moved") rows.push({key: `${shift.id}-was`, name: nameOf(shift.was.user_id), what: `${shortDay(new Date(shift.was.starts_at))} · ${shiftLabel(shift.was)}`, tag: "Removed"});
    if (shift.was && kind === "changed") {
      const was = `${shortDay(new Date(shift.was.starts_at))} ${shiftLabel(shift.was)}`, now = `${day} ${label}`;
      rows.push({key: shift.id, name: nameOf(shift.user_id), tag: "Changed", what: was !== now ? <><span>{`Was ${was}`}</span>{" · "}<span>{`now ${now}`}</span></> : same(shift.was.position, shift.position) ? `${day} · ${label}` : <>{`${day} · ${label} · `}<span>{shift.position}</span></>});
    }
  }
  for (const row of rows) { const item = news.get(row.key); if (item && row.tag === "New") row.what = `${item.days.join(", ")} · ${item.label}`; }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const count = drafts.length;
  return <Pop title="Review and publish" at={at} tall onClose={onClose}>
    <ul className="wkg-list wkg-review">
      {rows.map(r => <li key={r.key}><span><b data-no-translate>{r.name}</b><small>{r.what}</small></span><span className={`wkg-kind${r.tag === "Removed" ? " bad" : ""}`}>{r.tag}</span></li>)}
      {trainings.map(t => <li key={t.id}><span><b data-no-translate>{t.title}</b><small>{`${shortDay(new Date(t.starts_at))} · ${shiftLabel(t)}`}</small></span><span className="wkg-kind">Training</span></li>)}
    </ul>
    {fixes > 0 && <button type="button" className="wkg-why" onClick={onFix}><AlertTriangle size={12} aria-hidden="true" /><span>{fixes === 1 ? "1 shift still needs fixing" : `${fixes} shifts still need fixing`}</span></button>}
    <p className="muted wkg-note">{told === 1 ? "Only this person gets a notification." : `Only these ${told} people get a notification.`}</p>
    {other && <p className="muted wkg-note">{other}</p>}
    <div className="wkg-acts">
      <button type="button" className="btn" disabled={busy} onClick={onPublish}>{!count ? "Publish" : count === 1 ? "Publish 1 shift" : `Publish ${count} shifts`}</button>
      <button type="button" className="btn secondary" onClick={onClose}>Not yet</button>
    </div>
  </Pop>;
}

