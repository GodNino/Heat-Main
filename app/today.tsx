"use client";

// One compact card with a row for
// Pre-shift, Side work and the last shift report. A row says what it needs in one look:
// a red "Not posted" button, an amber "In progress" button, or a green dot once it is done.
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { shortTime } from "@/lib/schedule";
import { serviceDay } from "@/lib/shift-report";
import type { ShiftBoardResponse } from "./employee-home";

const localDay = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

type SideWork = {total: number; done: number};
// A first post stamps both times within a blink; anything past a few seconds apart is a real edit.
const EDIT_GAP = 5000;

function Row({title, sub, dot, right, onClick}: {title: string; sub: string; dot?: boolean; right?: ReactNode; onClick: () => void}) {
  return <li><button type="button" className="today-row" onClick={onClick}>
    <span className="today-row-text"><b>{title}{dot && <i className="today-state on" aria-hidden="true" />}</b><small>{sub}</small></span>
    {right}
  </button></li>;
}

export function TodayStatus({restaurantId, canPreshift, canReports, onPreshift, onSideWork, onReport, doneOnly = false}: {
  restaurantId: string; canPreshift: boolean; canReports: boolean; onPreshift: (edit: boolean) => void; onSideWork: () => void; onReport: () => void;
  // On the v2 Today, "Needs you" already asks for what is missing: show only what is posted or under way.
  doneOnly?: boolean;
}) {
  const [board, setBoard] = useState<ShiftBoardResponse["board"] | undefined>(undefined);
  const [side, setSide] = useState<SideWork | undefined>(undefined);
  const [report, setReport] = useState<{service_date: string; label: string; submitted_at: string; id: string} | null>(null);
  const [writer, setWriter] = useState("");
  useEffect(() => {
    const db = supabase;
    if (!db) return;
    let alive = true;
    if (canPreshift) {
      void db.rpc("get_preshift_board", {rid: restaurantId}).then(({data}) => {
        if (alive) setBoard((data as ShiftBoardResponse | null)?.board ?? null);
      });
      void (async () => {
        try {
          const shifts = await db.from("checklist_shifts").select("id").eq("restaurant_id", restaurantId).eq("shift_date", localDay());
          if (shifts.error || !shifts.data?.length) {if (alive) setSide({total: 0, done: 0});return;}
          const jobs = await db.from("checklist_assignments").select("done_at").in("shift_id", shifts.data.map(row => row.id as string)).or("phase.is.null,phase.neq.during").is("removed_at", null);
          const rows = jobs.error ? [] : (jobs.data ?? []) as {done_at: string | null}[];
          if (alive) setSide({total: rows.length, done: rows.filter(row => !!row.done_at).length});
        } catch {if (alive) setSide({total: 0, done: 0});}
      })();
    }
    if (canReports) {
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      void Promise.resolve(db.from("shift_reports").select("id,service_date,label,submitted_at").eq("restaurant_id", restaurantId).gte("service_date", since)
        .order("service_date", {ascending: false}).order("submitted_at", {ascending: false}).limit(1)).then(async ({data}) => {
        const latest = (data?.[0] as {id: string; service_date: string; label: string; submitted_at: string} | undefined) ?? null;
        if (!alive) return;
        setReport(latest);
        if (!latest) return;
        const names = await db.rpc("shift_report_names", {report_id: latest.id});
        if (alive) setWriter((((names.data ?? []) as {written_by: string}[])[0]?.written_by) ?? "");
      }, () => {});
    }
    return () => {alive = false;};
  }, [restaurantId, canPreshift, canReports]);
  const posted = !!board && board.restaurant_id === restaurantId && (!!board.note.trim() || !!board.entries.length || !!board.focus_item_ids?.length || !!board.focus_item_id);
  const edited = posted && !!board?.created_at && !!board?.updated_at && new Date(board.updated_at).getTime() - new Date(board.created_at).getTime() > EDIT_GAP;
  const by = board?.posted_by_name?.trim();
  const when = board?.created_at ? shortTime(new Date(board.created_at)) : "";
  const preSub = posted
    ? `${by ? `Posted by ${by}` : "Posted"}${when ? ` · ${when}` : ""}${edited && board?.updated_at ? ` · Edited ${shortTime(new Date(board.updated_at))}` : ""}`
    : "Your team sees nothing yet";
  const arrow = <ChevronRight size={14} aria-hidden="true" />;
  const sideSub = !side || !side.total ? "No jobs handed out yet" : side.done >= side.total ? `${side.total} ${side.total === 1 ? "job" : "jobs"} · all finished` : `${side.total} ${side.total === 1 ? "job" : "jobs"} · ${side.done} done`;
  const rows: ReactNode[] = [];
  if (canPreshift && board !== undefined && (posted || !doneOnly)) rows.push(<Row key="pre" title="Pre-shift" sub={preSub} dot={posted} onClick={() => onPreshift(posted)}
    right={posted ? <span className="icon-chip" aria-label="Edit today’s pre-shift"><Pencil size={14} aria-hidden="true" /></span> : <span className="today-pill fail">Not posted{arrow}</span>} />);
  if (canPreshift && side && (side.total > 0 || !doneOnly)) rows.push(<Row key="side" title="Side work" sub={sideSub} dot={!!side.total && side.done >= side.total} onClick={onSideWork}
    right={!side.total ? <span className="today-pill fail">Not posted{arrow}</span> : side.done < side.total ? <span className="today-pill warn">In progress{arrow}</span> : undefined} />);
  if (canReports && report && !doneOnly) rows.push(<Row key="report" title="Last shift report" sub={`${serviceDay(report.service_date)} ${report.label}${writer ? ` · Filed by ${writer}` : ""}`} onClick={onReport}
    right={<span className="today-more">{arrow}</span>} />);
  if (!rows.length) return null;
  return <section className="panel today-card today-status" aria-label="Today"><ul>{rows}</ul></section>;
}
