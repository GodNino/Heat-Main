"use client";
// My shift: one card with everything a server or S.A. needs for today's service -- their section,
// who they work with, and their opening, running and closing side work. It reads the floor plan (050)
// and the side work sent from Tonight (051). Nothing sent for today means no card.
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { sasOf } from "@/lib/tonight-team";
import { FloorTable, defaultService, helpers, localDate, type FloorRow } from "./floor-plan";

type Plan = {service: string; rows: FloorRow[]; posted_at?: string | null};
type Mine = {title: string; phase: "opening" | "during" | "closing"; done_at: string | null; shift_id: string};
type Shift = {id: string; label: string};

/** Today's floor and side work for one person: what MyShiftCard shows, also used by the Today card on Home.
 *  `ready` turns true once loaded; `service` is null when nothing was sent for them today. */
export function useMyShift(restaurantId: string, given?: string) {
  const [userId, setUserId] = useState(given ?? "");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [mine, setMine] = useState<Mine[]>([]);
  const [ready, setReady] = useState(false);
  useEffect(() => { if (!given && supabase) void supabase.auth.getUser().then(({data}) => setUserId(data.user?.id ?? "")); }, [given]);
  useEffect(() => {
    if (!supabase || !userId) return;
    let live = true;
    const load = async () => {
      const today = localDate();
      const [floor, posted] = await Promise.all([
        supabase!.from("floor_plans").select("service, rows, posted_at").eq("restaurant_id", restaurantId).eq("service_date", today),
        supabase!.from("checklist_shifts").select("id, label").eq("restaurant_id", restaurantId).eq("shift_date", today).neq("status", "draft"),
      ]);
      const ids = ((posted.data ?? []) as Shift[]).map(s => s.id);
      const jobs = ids.length ? await supabase!.from("checklist_assignments").select("title, phase, done_at, shift_id").in("shift_id", ids).eq("user_id", userId).is("removed_at", null).not("phase", "is", null).order("sort_order") : {data: []};
      if (!live) return;
      // Offline for a moment: keep what is on screen instead of clearing it.
      if (floor.error || posted.error || ("error" in jobs && jobs.error)) { setReady(true); return; }
      // Sections drawn on the floor map (059) show only once the manager has sent them.
      setPlans(((floor.data ?? []) as Plan[]).map(p => p.posted_at ? p : {...p, rows: p.rows.filter(r => !r.tables)}));
      setShifts((posted.data ?? []) as Shift[]);
      setMine((jobs.data ?? []) as Mine[]);
      setReady(true);
    };
    void load();
    // A section or a job the manager gives during the shift shows up by itself, like the rest of Home.
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => { live = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [restaurantId, userId]);

  // The service this person is on: the one where they have a row or jobs, tonight's first.
  const order = defaultService() === "Dinner" ? ["Dinner", "Lunch", "Brunch"] : [defaultService(), ...["Brunch", "Lunch", "Dinner"].filter(s => s !== defaultService())];
  const service = order.find(s => plans.some(p => p.service === s && p.rows.some(r => r.server_id === userId || r.sa.some(h => h.id === userId)))
    || mine.some(m => shifts.find(x => x.id === m.shift_id)?.label === s)) ?? null;
  const plan = service ? plans.find(p => p.service === service) : undefined;
  const mineRow = plan?.rows.find(r => r.server_id === userId || r.sa.some(h => h.id === userId));
  const asServer = mineRow?.server_id === userId;
  // A server also sees the S.A.s who help the whole floor.
  const row = mineRow && asServer ? {...mineRow, sa: sasOf(mineRow.sa, plan?.rows ?? [])} : mineRow;
  const sectionsAsSA = plan?.rows.filter(r => r.sa.some(h => h.id === userId)).map(r => r.section).filter(Boolean) ?? [];
  const jobs = service ? mine.filter(m => shifts.find(x => x.id === m.shift_id)?.label === service) : [];
  // The section line people read first: "Section 3", "Sections 2/3" for an S.A., or "No section".
  const section = row ? (asServer ? (row.section ? `Section ${row.section}` : "No section") : (sectionsAsSA.length ? (sectionsAsSA.every(n => /^\d+$/.test(n)) ? `Sections ${sectionsAsSA.join("/")}` : sectionsAsSA.join(" · ")) : "No section")) : "";
  return {ready: ready && !!userId, userId, service, plan, row, asServer, section, jobs};
}

export function MyShiftCard({restaurantId, userId: given, onOpen}: {restaurantId: string; userId?: string; onOpen?: () => void}) {
  const {userId, service, plan, row, asServer, section, jobs} = useMyShift(restaurantId, given);
  const [showFloor, setShowFloor] = useState(false);
  if (!userId || !service) return null;
  const opening = jobs.filter(j => j.phase === "opening");
  const during = jobs.filter(j => j.phase === "during");
  const closing = jobs.filter(j => j.phase === "closing");

  return <section className="panel my-shift mb-4" aria-label="My shift">
    <p className="eyebrow muted">{`My shift · ${service}`}</p>
    {row && <div className="my-shift-floor">
      <b>{section}</b>
      {asServer && row.where && <span className="muted" data-no-translate>{row.where}</span>}
      {(asServer || row.server_id || row.server_name) && <span className="muted">{asServer ? (row.sa.length ? `S.A.: ${helpers(row.sa)}` : "No S.A. assigned") : `Server: ${row.server_name || "Team member"}`}</span>}
    </div>}
    <div className="my-shift-phases">
      {opening.length > 0 && <div><small className="muted">Opening</small>{opening.map((j, i) => <p key={i}>{j.title}{j.done_at ? " ✓" : ""}</p>)}</div>}
      {(during.length > 0 || (asServer && row?.task)) && <div><small className="muted">During the shift</small>{asServer && row?.task && <p>{row.task}</p>}{during.map((j, i) => <p key={i}>{j.title}</p>)}</div>}
      {closing.length > 0 && <div><small className="muted">Closing</small>{closing.map((j, i) => <p key={i}>{j.title}{j.done_at ? " ✓" : ""}</p>)}</div>}
    </div>
    <div className="my-shift-links">
      {plan && <button type="button" aria-expanded={showFloor} onClick={() => setShowFloor(v => !v)}>{showFloor ? "Hide the floor" : "See the whole floor"}</button>}
      {onOpen && jobs.length > 0 && <button type="button" onClick={onOpen}>Open my side work</button>}
    </div>
    {showFloor && plan && <FloorTable rows={plan.rows} highlight={userId} />}
  </section>;
}
