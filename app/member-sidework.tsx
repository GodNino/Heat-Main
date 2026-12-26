"use client";
// Team › one person › Side work (081): for someone who doesn't usually get side work (a host, a bartender…).
// No, Until a date, or Always. While it's on, they show in Tonight's "Give to…" with the servers, S.A.s and
// runners on the nights they work; "Until a date" ends on its own after that day.
import { useCallback, useEffect, useState } from "react";
import { DayPill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { supabase } from "@/lib/supabase";
import { localDate } from "./floor-plan";
import { untilText } from "@/lib/sidework-times";

// undefined: no side work; null: always; "YYYY-MM-DD": until that day. "missing": database update 081 isn't in.
export type MemberSideworkValue = string | null | undefined;

export function useMemberSidework(restaurantId: string, userId: string) {
  const [value, setValue] = useState<MemberSideworkValue>(undefined);
  const [missing, setMissing] = useState(false);
  const load = useCallback(async () => {
    if (!supabase) return;
    const r = await supabase.from("sidework_people").select("until_day").eq("restaurant_id", restaurantId).eq("user_id", userId).maybeSingle();
    if (r.error) { setMissing(true); setValue(undefined); return; }
    setMissing(false);
    const row = r.data as {until_day: string | null} | null;
    // A date that has passed reads as No: it ended on its own.
    setValue(!row ? undefined : row.until_day && row.until_day < localDate() ? undefined : row.until_day);
  }, [restaurantId, userId]);
  useEffect(() => { void load(); }, [load]);
  const summary = value === undefined ? "No" : value === null ? "Always" : untilText(value).replace(/^until/, "Until");
  return {value, missing, summary, reload: load};
}

export function MemberSideworkPanel({restaurantId, userId, name, position, value, missing, busy, action, setMessage, onSaved}: {
  restaurantId: string; userId: string; name: string; position: string; value: MemberSideworkValue; missing: boolean; busy: boolean;
  action: (work: () => Promise<void>) => Promise<void>; setMessage: (text: string) => void; onSaved: () => Promise<void>;
}) {
  const first = name.trim().split(/\s+/)[0] || name;
  type Mode = "no" | "until" | "always";
  const modeOf = (v: MemberSideworkValue): Mode => v === undefined ? "no" : v === null ? "always" : "until";
  const [mode, setMode] = useState<Mode>(modeOf(value));
  const [until, setUntil] = useState(typeof value === "string" ? value : "");
  useEffect(() => { setMode(modeOf(value)); setUntil(typeof value === "string" ? value : ""); }, [value]);
  const today = localDate();
  const dayAfter = (day: string) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + 1); return d.toLocaleDateString("en-US", {month: "short", day: "numeric"}); };
  const changed = mode !== modeOf(value) || (mode === "until" && until !== value);
  const ready = mode !== "until" || (!!until && until >= today);

  return <form className="panel my-5 p-5 msw-sw-panel" onSubmit={e => { e.preventDefault(); if (!ready) return; void action(async () => {
    if (!supabase) throw new Error("Please reconnect to your workspace.");
    const r = await supabase.rpc("set_member_sidework", {rid: restaurantId, learner_id: userId, turn_on: mode !== "no", until_day: mode === "until" ? until : null});
    if (r.error) throw new Error(/set_member_sidework|PGRST202|42883/.test(`${r.error.code} ${r.error.message}`) ? "Side work for a person needs database update 081." : r.error.message);
    await onSaved();
    setMessage("Side work saved.");
  }); }}>
    <fieldset disabled={busy}>
      <h3 className="font-semibold">{`Can ${first} get side work?`}</h3>
      <p className="muted mt-1 text-xs">{`${position ? `${position}s don’t usually. ` : ""}Turn it on for a while and ${first} shows up in Give to… on the nights they work.`}</p>
      <p className="mt-4 mb-2 text-sm font-semibold">Side work</p>
      <div className="category-tabs" role="group" aria-label="Side work">
        <button type="button" aria-pressed={mode === "no"} onClick={() => setMode("no")}>No</button>
        <button type="button" aria-pressed={mode === "until"} onClick={() => setMode("until")}>Until a date</button>
        <button type="button" aria-pressed={mode === "always"} onClick={() => setMode("always")}>Always</button>
      </div>
      {mode === "until" && <>
        <label className="mt-4 mb-2 block text-sm font-semibold" htmlFor="member-sidework-until">Last day</label>
        <DayPill id="member-sidework-until" label="Last day" value={until} blank="Pick a day" choices={daysAhead(until, 120, today)} onChange={setUntil} />
        {until && <p className="muted mt-2 text-xs">{until < today ? "Pick today or a later day." : `From ${dayAfter(until)} ${first} is back to no side work, on their own.`}</p>}
      </>}
      {mode === "always" && <p className="muted mt-3 text-xs">{`${first} shows up in Give to… every night they work, until you change this.`}</p>}
      {missing && <p className="muted mt-3 text-xs">Side work for a person needs database update 081.</p>}
      <button className="btn mt-4" type="submit" disabled={!changed || !ready || missing}>Save</button>
    </fieldset>
  </form>;
}
