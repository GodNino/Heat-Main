"use client";
// Keeps a screen up to date with one table (Dec 2026): Supabase Realtime tells it when a row of this restaurant is
// added or changed (database update 096 turns it on for side work and the floor plan), and it also refreshes once
// a minute while the screen is in view and whenever the person comes back to it, so a missed message (or a
// removed row, which Realtime can't filter by restaurant) shows up anyway. Says whether Realtime is connected.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

export function useLiveTable(table: string, restaurantId: string, refresh: () => void, every = 60000) {
  const latest = useRef(refresh);
  useEffect(() => { latest.current = refresh; });
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let wait = 0;
    // A burst of changes (a manager handing out ten jobs) refreshes once.
    const soon = () => { window.clearTimeout(wait); wait = window.setTimeout(() => latest.current(), 500); };
    const channel = supabase.channel(`live-${table}-${restaurantId}-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", {event: "*", schema: "public", table, filter: `restaurant_id=eq.${restaurantId}`}, soon)
      .subscribe(status => setLive(status === "SUBSCRIBED"));
    const seen = () => document.visibilityState === "visible";
    const tick = window.setInterval(() => { if (seen()) latest.current(); }, every);
    const back = () => { if (seen()) soon(); };
    document.addEventListener("visibilitychange", back);
    return () => {
      window.clearTimeout(wait); window.clearInterval(tick);
      document.removeEventListener("visibilitychange", back);
      void supabase!.removeChannel(channel);
    };
  }, [table, restaurantId, every]);
  return live;
}
