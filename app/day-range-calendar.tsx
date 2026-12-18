"use client";
// Picking days off on a month calendar (mockup docs/mockups/horario-mejoras.html): tap the first day, then the
// last. One tap is one day. Same look as the event calendar (app/event-when.tsx). Days are "YYYY-MM-DD".
// blocked: days the team can't ask off (091, mockup docs/mockups/dias-bloqueados.html). They are greyed out,
// can't be tapped, and the month's blocks are named under the calendar.
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { useState } from "react";
import { useLang } from "./language";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (day: string) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
export type DayBlock = {id: string; name: string; starts_on: string; ends_on: string};
// The blocks that touch any day from first to last.
export const blocksIn = (blocks: DayBlock[], first: string, last: string) => blocks.filter(b => b.starts_on <= last && b.ends_on >= first);
export const daysBetween = (from: string, to: string) => Math.round((parse(to).getTime() - parse(from).getTime()) / 864e5) + 1;

export function DayRangeCalendar({from, to, onChange, blocked = []}: {from: string; to: string; onChange: (from: string, to: string) => void; blocked?: DayBlock[]}) {
  const lang = useLang();
  const locale = lang === "es" ? "es-US" : "en-US";
  const today = ymd(new Date());
  const [view, setView] = useState(() => { const d = from ? parse(from) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const last = to || from;
  const pick = (day: string) => {
    if (!from || to || day < from) return onChange(day, "");
    onChange(from, day === from ? "" : day);
  };
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const weekdays = Array.from({length: 7}, (_, i) => new Date(2026, 1, i + 1).toLocaleDateString(locale, {weekday: "narrow"}));
  const monthFirst = ymd(first), monthLast = ymd(new Date(view.getFullYear(), view.getMonth(), count));
  const shown = blocksIn(blocked, monthFirst, monthLast);
  const short = (day: string) => parse(day).toLocaleDateString(locale, {month: "short", day: "numeric"});
  const word = (day: string) => parse(day).toLocaleDateString(locale, {weekday: "short", month: "short", day: "numeric"});
  return <div className="evw-cal drc">
    <div className="evw-head">
      <button type="button" className="evw-round" aria-label="Previous month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}><ChevronLeft size={16} /></button>
      <b data-no-translate>{view.toLocaleDateString(locale, {month: "long", year: "numeric"})}</b>
      <button type="button" className="evw-round" aria-label="Next month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}><ChevronRight size={16} /></button>
    </div>
    <div className="evw-grid" role="grid" data-no-translate>
      {weekdays.map((w, i) => <span key={i} className="evw-dow" aria-hidden="true">{w}</span>)}
      {Array.from({length: first.getDay()}, (_, i) => <span key={`b${i}`} />)}
      {Array.from({length: count}, (_, i) => {
        const d = new Date(view.getFullYear(), view.getMonth(), i + 1), key = ymd(d);
        const end = !!from && (key === from || key === last), mid = !!from && key > from && key < last, past = key < today, blk = blocked.some(b => b.starts_on <= key && b.ends_on >= key);
        return <button key={key} type="button" className={`evw-day${end ? " evw-on" : ""}${mid ? " drc-mid" : ""}${past ? " evw-past" : ""}${key === today ? " evw-today" : ""}${blk && !past ? " drc-blk" : ""}`}
          aria-pressed={end || mid} disabled={past || blk} aria-label={d.toLocaleDateString(locale, {weekday: "long", month: "long", day: "numeric"})} onClick={() => pick(key)}>{i + 1}</button>;
      })}
    </div>
    {shown.map(b => <p key={b.id} className="drc-blocknote"><Lock size={13} aria-hidden="true" /><span><span>Blocked:</span>{" "}<b data-no-translate>{b.name}</b>{" "}
      <span data-no-translate>{`(${b.starts_on === b.ends_on ? short(b.starts_on) : `${short(b.starts_on)} – ${short(b.ends_on)}`}).`}</span>{" "}<span>Talk to your manager.</span></span></p>)}
    <p className="drc-picked" aria-live="polite">{from
      ? <><b data-no-translate>{last === from ? word(from) : `${word(from)} – ${word(last)}`}</b><span className="muted" aria-hidden="true">{" · "}</span><span className="muted">{daysBetween(from, last) === 1 ? "1 day" : `${daysBetween(from, last)} days`}</span></>
      : <span className="muted">Tap the first day, then the last.</span>}</p>
  </div>;
}
