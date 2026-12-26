"use client";
// Who is in training (089; mockup docs/mockups/training-nuevo-hire.html), for the Schedule and Team. One small
// dark-outlined tag: training is a state, not a colour of its own. Until 089 runs nobody shows as in training.
import { useCallback, useEffect, useState } from "react";
import { DayPill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { supabase } from "@/lib/supabase";
import { inTraining, plusDays, trainingDay, type Training } from "@/lib/training";

export function useTraining(restaurantId: string) {
  const [rows, setRows] = useState<Map<string, Training>>(new Map());
  const [ready, setReady] = useState(false);
  const load = useCallback(async () => {
    if (!supabase) return;
    const {data, error} = await supabase.from("member_training").select("user_id, starts_on, live_on").eq("restaurant_id", restaurantId);
    setReady(!error);
    setRows(new Map(((error ? [] : data) as (Training & {user_id: string})[]).map(r => [r.user_id, r])));
  }, [restaurantId]);
  useEffect(() => { void load(); }, [load]);
  return {training: rows, ready, reload: load};
}

const pad = (n: number) => String(n).padStart(2, "0");
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// "Dec 28".
export const shortDay = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", {month: "short", day: "numeric"});

export function TrainingTag({t, day = localDay(), until = false, className = ""}: {t: Training | undefined; day?: string; until?: boolean; className?: string}) {
  if (!inTraining(t, day)) return null;
  return <span className={`trn-tag ${className}`}>{until ? `Training · until ${shortDay(t!.live_on)}` : "Training"}</span>;
}

// The person page in Team: how far into training they are, the two days, Live now, and Start training for
// someone who is not in it. Managers with Team access only (the page is theirs).
export function TrainingCard({restaurantId, userId, t, reload, busy, action, setMessage}: {
  restaurantId: string; userId: string; t: Training | undefined; reload: () => Promise<void>; busy: boolean;
  action: (work: () => Promise<void>) => Promise<void>; setMessage: (text: string) => void;
}) {
  const today = localDay();
  const current = !!t && t.live_on > today;
  const [editing, setEditing] = useState(false);
  const [starts, setStarts] = useState(t?.starts_on ?? today);
  const [live, setLive] = useState(t?.live_on ?? plusDays(today, 14));
  useEffect(() => { setStarts(t?.starts_on ?? today); setLive(t?.live_on ?? plusDays(today, 14)); }, [t, today]);

  const save = (s: string, l: string, text: string) => action(async () => {
    if (!supabase) throw new Error("Please reconnect to your workspace.");
    if (!(l > s)) throw new Error("The live day has to come after the first day.");
    const {error} = await supabase.from("member_training").upsert({restaurant_id: restaurantId, user_id: userId, starts_on: s, live_on: l, updated_at: new Date().toISOString()});
    if (error) throw new Error(/relation|does not exist|schema cache/i.test(error.message) ? "Training isn't set up yet. Run migration 089." : "Training wasn't saved. Try again.");
    await reload(); setEditing(false); setMessage(text);
  });
  const liveNow = () => action(async () => {
    if (!supabase) throw new Error("Please reconnect to your workspace.");
    const {error} = await supabase.from("member_training").delete().eq("restaurant_id", restaurantId).eq("user_id", userId);
    if (error) throw new Error("That didn't save. Try again.");
    await reload(); setMessage("Live now. The Training tag is gone.");
  });

  if (!current && !editing) return <section className="panel trn-card trn-off">
    <p className="trn-line"><b>Not in training</b></p>
    <button type="button" className="btn secondary" disabled={busy} onClick={() => void save(today, plusDays(today, 14), "In training for two weeks.")}>Start training</button>
  </section>;

  const {day, of} = t ? trainingDay(t, today) : {day: 0, of: 14};
  const started = t ? t.starts_on <= today : false;
  return <section className="panel trn-card" aria-label="Training">
    <div className="trn-head">
      <span className="trn-tag">{started ? `Training · day ${Math.max(1, day)} of ${of}` : `Training · starts ${shortDay(t?.starts_on ?? starts)}`}</span>
    </div>
    {t && <span className="trn-bar" role="progressbar" aria-label="Training" aria-valuemin={0} aria-valuemax={of} aria-valuenow={started ? Math.max(1, day) : 0}><i style={{width: `${started ? Math.min(100, Math.round(Math.max(1, day) / of * 100)) : 0}%`}} /></span>}
    {editing ? <>
      <div className="trn-two">
        <label className="trn-field"><span>First day</span><DayPill label="First day" value={starts} choices={daysAhead(starts, 150, today < starts ? undefined : starts)} onChange={setStarts} /></label>
        <label className="trn-field"><span>Goes live</span><DayPill label="Goes live" value={live} choices={daysAhead(live, 120, starts)} onChange={setLive} /></label>
      </div>
      <div className="trn-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
        <button type="button" className="btn secondary" disabled={busy || !(live > starts)} onClick={() => void save(starts, live, "Training days saved.")}>Save days</button>
      </div>
    </> : <>
      <div className="trn-rows">
        <div><span>First day</span><b>{shortDay(t!.starts_on)}</b></div>
        <div><span>Goes live</span><b>{shortDay(t!.live_on)}</b></div>
      </div>
      <div className="trn-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setEditing(true)}>Change days</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void liveNow()}>Live now</button>
      </div>
    </>}
  </section>;
}
