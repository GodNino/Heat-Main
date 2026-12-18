"use client";
// When an event is (mockup docs/mockups/eventos-fecha-contacto.html): a month calendar always open, the start
// time with − / + in 15-minute steps, and how long it lasts as chips (2 to 5 hours). The end follows. A dot marks
// days that already have another event. Values are local "YYYY-MM-DDTHH:MM", like the inputs this replaces.
import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useLang } from "./language";

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toLocal = (d: Date) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const LENGTHS = [120, 180, 240, 300];

export function EventWhen({starts, ends, busyDays, onChange}: {starts: string; ends: string; busyDays: string[]; onChange: (starts: string, ends: string) => void}) {
  const lang = useLang();
  const locale = lang === "es" ? "es-US" : "en-US";
  const start = new Date(starts), end = new Date(ends);
  const valid = !Number.isNaN(+start);
  const base = valid ? start : new Date();
  const minutes = Number.isNaN(+end) ? 180 : Math.max(15, Math.round((+end - +base) / 60_000));
  const [view, setView] = useState(() => new Date(base.getFullYear(), base.getMonth(), 1));
  const today = ymd(new Date());

  const set = (next: Date, length = minutes) => onChange(toLocal(next), toLocal(new Date(+next + length * 60_000)));
  const pickDay = (d: Date) => { const n = new Date(base); n.setFullYear(d.getFullYear(), d.getMonth(), d.getDate()); set(n); };
  const shift = (k: number) => {
    const n = new Date(+base + k * 60_000);
    if (ymd(n) !== ymd(base)) return; // − / + never move the day
    set(n);
  };
  const hour = (d: Date) => d.toLocaleTimeString(locale, {hour: "numeric", minute: "2-digit"});
  const lengthLabel = (m: number) => m % 60 ? `${Math.floor(m / 60)}:${pad(m % 60)} h` : `${m / 60} h`;
  const lengths = LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b);

  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const count = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  const weekdays = Array.from({length: 7}, (_, i) => new Date(2026, 1, i + 1).toLocaleDateString(locale, {weekday: "narrow"}));
  const finish = new Date(+base + minutes * 60_000);

  return <div className="evw">
    <p className="evw-when" data-no-translate aria-live="polite">
      <b>{base.toLocaleDateString(locale, {weekday: "long", month: "long", day: "numeric"})}</b>
      <small>{`${hour(base)} – ${hour(finish)} · ${lengthLabel(minutes)}`}</small>
    </p>
    <div className="evw-cal">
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
          const on = valid && key === ymd(base), past = key < today;
          return <button key={key} type="button" className={`evw-day${on ? " evw-on" : ""}${past ? " evw-past" : ""}${key === today ? " evw-today" : ""}${busyDays.includes(key) ? " evw-has" : ""}`}
            aria-pressed={on} disabled={past && !on} aria-label={d.toLocaleDateString(locale, {weekday: "long", month: "long", day: "numeric"})} onClick={() => pickDay(d)}>{i + 1}</button>;
        })}
      </div>
      {busyDays.length > 0 && <p className="evw-legend"><i aria-hidden="true" />Another event that day</p>}
    </div>
    <div className="evw-times">
      <div className="evw-time">
        <p className="ev-label">Starts</p>
        <div className="evw-step">
          <button type="button" className="evw-round" aria-label="15 minutes earlier" onClick={() => shift(-15)}><Minus size={14} /></button>
          <output data-no-translate>{hour(base)}</output>
          <button type="button" className="evw-round" aria-label="15 minutes later" onClick={() => shift(15)}><Plus size={14} /></button>
        </div>
      </div>
      <div className="evw-time">
        <p className="ev-label">How long</p>
        <div className="ev-chips" role="group" aria-label="How long">
          {lengths.map(m => <button key={m} type="button" className="ev-chip" aria-pressed={m === minutes} onClick={() => set(base, m)}>{lengthLabel(m)}</button>)}
        </div>
      </div>
    </div>
  </div>;
}
