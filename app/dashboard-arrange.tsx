"use client";
// Settings → Edit dashboard (Gaby, Dec 19; mockups/dashboard-edit.html, migration 097): a manager puts the
// Today tab's cards in their own order and switches off the ones they don't use. Drag a row by its handle
// (mouse or finger) or move it with the arrows. Saved for the person, so it follows them to any device.
import { ArrowDown, ArrowLeft, ArrowUp, GripVertical, Pin } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { DEFAULT_LAYOUT, TODAY_CARDS, isDefault, layoutFrom, moveCard, type TodayCardKey, type TodayLayout } from "@/lib/dashboard-layout";

// The person's saved layout. Before 097 is run (or with no row yet) it's the usual order.
export function useTodayLayout(userId: string) {
  const [layout, setLayout] = useState<TodayLayout>(DEFAULT_LAYOUT);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    if (!supabase) { setLoaded(true); return; }
    const {data, error} = await supabase.from("dashboard_layouts").select("card_order,hidden").eq("user_id", userId).maybeSingle();
    setLayout(error ? DEFAULT_LAYOUT : layoutFrom(data));
    setLoaded(true);
  }, [userId]);
  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener("heat-dashboard-layout", again);
    return () => window.removeEventListener("heat-dashboard-layout", again);
  }, [load]);
  return {layout, loaded};
}

export function ArrangeToday({userId, onDone, setMessage}: {userId: string; onDone: () => void; setMessage: (text: string) => void}) {
  const {layout: saved, loaded} = useTodayLayout(userId);
  const [layout, setLayout] = useState<TodayLayout>(DEFAULT_LAYOUT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState<TodayCardKey | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => { if (loaded) setLayout(saved); }, [loaded, saved]);

  const move = (from: number, to: number) => setLayout(l => ({...l, order: moveCard(l.order, from, to)}));
  const toggle = (key: TodayCardKey) => setLayout(l => ({...l, hidden: l.hidden.includes(key) ? l.hidden.filter(k => k !== key) : [...l.hidden, key]}));

  // Dragging by the handle: the row follows the pointer's place in the list, for a mouse and a finger alike.
  const startDrag = (key: TodayCardKey) => (event: React.PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(key);
  };
  const dragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragging || !listRef.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>("[data-card]")];
    const at = rows.findIndex(row => { const box = row.getBoundingClientRect(); return event.clientY < box.top + box.height / 2; });
    const to = at < 0 ? rows.length - 1 : at;
    setLayout(l => { const from = l.order.indexOf(dragging); const target = to > from ? to - 1 : to; return from === target ? l : {...l, order: moveCard(l.order, from, Math.max(0, target))}; });
  };
  const endDrag = () => setDragging(null);

  async function save(next: TodayLayout) {
    if (!supabase) return;
    setBusy(true); setError("");
    const {error: failed} = isDefault(next)
      ? await supabase.from("dashboard_layouts").delete().eq("user_id", userId)
      : await supabase.from("dashboard_layouts").upsert({user_id: userId, card_order: next.order, hidden: next.hidden, updated_at: new Date().toISOString()});
    setBusy(false);
    if (failed) { setError("Your dashboard couldn't be saved. Check your connection and try again."); return; }
    window.dispatchEvent(new Event("heat-dashboard-layout"));
    setMessage("Dashboard saved");
    onDone();
  }

  const names = Object.fromEntries(TODAY_CARDS.map(card => [card.key, card])) as Record<TodayCardKey, (typeof TODAY_CARDS)[number]>;
  return <section className="arrange" aria-label="Edit dashboard">
    <div className="arrange-top">
      <button type="button" className="tr-icon" aria-label="Back to the dashboard" onClick={onDone}><ArrowLeft size={16} /></button>
      <p className="eyebrow muted">Today</p>
    </div>
    <h1 className="text-2xl font-semibold tracking-tight">Edit dashboard</h1>
    <p className="arrange-pin"><span aria-hidden="true"><Pin size={13} /></span>Important notices and urgent reports always stay on top.</p>
    {!loaded ? <p role="status" className="muted">Loading…</p> : <ol className="arrange-list" ref={listRef}>
      {layout.order.map((key, i) => {
        const off = layout.hidden.includes(key);
        return <li key={key} data-card={key} className={`arrange-row${off ? " off" : ""}${dragging === key ? " lifted" : ""}`}>
          <button type="button" className="arrange-grip" aria-label={`Drag ${names[key].name}`} onPointerDown={startDrag(key)} onPointerMove={dragMove} onPointerUp={endDrag} onPointerCancel={endDrag}><GripVertical size={16} /></button>
          <span className="arrange-name"><b>{names[key].name}</b><small>{off ? "Hidden" : names[key].what}</small></span>
          <span className="arrange-arrows">
            <button type="button" className="tr-icon" aria-label={`Move ${names[key].name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={14} /></button>
            <button type="button" className="tr-icon" aria-label={`Move ${names[key].name} down`} disabled={i === layout.order.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={14} /></button>
          </span>
          <button type="button" role="switch" className="arrange-switch" aria-checked={!off} aria-label={`Show ${names[key].name}`} onClick={() => toggle(key)}><span /></button>
        </li>;
      })}
    </ol>}
    {error && <p className="arrange-error" role="alert">{error}</p>}
    <div className="arrange-foot">
      <button type="button" className="btn secondary" disabled={busy || !loaded || isDefault(layout)} onClick={() => setLayout(DEFAULT_LAYOUT)}>Reset</button>
      <button type="button" className="btn" disabled={busy || !loaded} onClick={() => void save(layout)}>{busy ? "Saving…" : "Done"}</button>
    </div>
    <p className="muted text-sm">Saved for you only. Other managers keep their own order.</p>
  </section>;
}
