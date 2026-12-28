"use client";
// Important notices on everyone's dashboard (092, mockup docs/mockups/aviso-importante.html).
// Any manager posts one: a title, a message and, if it has one, a day and time. It sits at the top of every
// dashboard until the day after that date (7 days without one), or until each person taps Got it.
// Managers see how many have seen it, and can edit or remove it. Up to 3 at a time.
import { Megaphone, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { DayPill, TimePill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { supabase } from "@/lib/supabase";
import { notify } from "./notifications";
import { Field, Notice } from "./ui";

type TeamNotice = {id: string; title: string; body: string; event_at: string | null; expires_at: string; created_by: string; created_at: string};
type Draft = {id: string | null; title: string; body: string; day: string; time: string; phones: boolean; created_at?: string};

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// It leaves the dashboards at the start of the day after its date, or 7 days after it was posted.
function expiresFor(day: string, created: Date) {
  if (!day) return new Date(created.getTime() + 7 * 864e5);
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + 1, 0, 0, 0);
}
const eventAt = (day: string, time: string) => {
  if (!day) return null;
  const [y, m, d] = day.split("-").map(Number);
  const [h, min] = (time || "00:00").split(":").map(Number);
  return new Date(y, m - 1, d, h, min).toISOString();
};

export function TeamNotices({restaurantId, userId, canPost, setMessage, buttonSlot}: {restaurantId: string; userId: string; canPost: boolean; setMessage: (text: string) => void;
  /** Where the + Notice button goes when it isn't above the notices: beside the title on the manager's dashboard. */
  buttonSlot?: HTMLElement | null}) {
  const [notices, setNotices] = useState<TeamNotice[] | null>(null);
  const [seenByMe, setSeenByMe] = useState<Set<string>>(new Set());
  const [seenCount, setSeenCount] = useState<Map<string, number>>(new Map());
  const [team, setTeam] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const list = await supabase!.from("team_notices").select("id,title,body,event_at,expires_at,created_by,created_at").eq("restaurant_id", restaurantId)
      .gt("expires_at", new Date().toISOString()).order("created_at", {ascending: false});
    // Before migration 092 there is nothing to show, and nothing breaks.
    if (list.error) return setNotices([]);
    const rows = list.data as TeamNotice[];
    const ids = rows.map(n => n.id);
    const [seen, people] = await Promise.all([
      ids.length ? supabase!.from("team_notice_seen").select("notice_id,user_id").in("notice_id", ids) : Promise.resolve({data: [], error: null}),
      canPost ? supabase!.rpc("schedule_team", {rid: restaurantId}) : Promise.resolve({data: [], error: null}),
    ]);
    const marks = (seen.data ?? []) as {notice_id: string; user_id: string}[];
    setSeenByMe(new Set(marks.filter(s => s.user_id === userId).map(s => s.notice_id)));
    const counts = new Map<string, number>();
    for (const n of rows) counts.set(n.id, marks.filter(s => s.notice_id === n.id && s.user_id !== n.created_by).length);
    setSeenCount(counts);
    setTeam(((people.data ?? []) as unknown[]).length);
    setNotices(rows);
  }, [restaurantId, userId, canPost]);
  useEffect(() => {void load();}, [load]);

  async function gotIt(id: string) {
    setSeenByMe(s => new Set(s).add(id));
    const {error} = await supabase!.from("team_notice_seen").insert({notice_id: id});
    if (error && !error.message.includes("duplicate")) { setSeenByMe(s => { const next = new Set(s); next.delete(id); return next; }); setMessage("Couldn't save that. Check your connection and try again."); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft) return;
    if (!draft.title.trim()) return setError("Give the notice a title.");
    if (draft.time && !draft.day) return setError("Pick the day too, or clear the time.");
    const created = draft.created_at ? new Date(draft.created_at) : new Date();
    const expires = expiresFor(draft.day, created);
    if (expires.getTime() <= Date.now()) return setError("That day has already passed. Pick a day from today on.");
    const fields = {title: draft.title.trim(), body: draft.body.trim(), event_at: eventAt(draft.day, draft.time), expires_at: expires.toISOString()};
    setBusy(true); setError("");
    const res = draft.id
      ? await supabase!.from("team_notices").update({...fields, updated_at: new Date().toISOString()}).eq("id", draft.id).select("id").single()
      : await supabase!.from("team_notices").insert({restaurant_id: restaurantId, ...fields}).select("id").single();
    setBusy(false);
    if (res.error) return setError(res.error.message.includes("3 notices") ? "There are already 3 notices up. Remove one first." : res.error.message);
    if (draft.phones) notify("team_notice", res.data.id as string);
    setMessage(draft.id ? "Notice saved." : "Notice posted. It's on everyone's dashboard.");
    setDraft(null); await load();
  }
  async function remove(id: string) {
    const {error} = await supabase!.from("team_notices").delete().eq("id", id);
    if (error) return setMessage(error.message);
    setMessage("Notice removed."); await load();
  }
  const edit = (n: TeamNotice) => {
    const at = n.event_at ? new Date(n.event_at) : null;
    const time = at && (at.getHours() || at.getMinutes()) ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : "";
    setError(""); setDraft({id: n.id, title: n.title, body: n.body, day: at ? ymd(at) : "", time, phones: false, created_at: n.created_at});
  };

  if (!notices) return null;
  const shown = canPost ? notices : notices.filter(n => !seenByMe.has(n.id));
  if (!shown.length && !canPost) return null;
  const full = notices.length >= 3;
  const post = <button type="button" className="btn secondary" disabled={full} title={full ? "There are already 3 notices up. Remove one first." : undefined}
    onClick={() => { setError(""); setDraft({id: null, title: "", body: "", day: "", time: "", phones: true}); }}><Plus size={14} aria-hidden="true" />Notice</button>;
  return <div className={`team-notices${shown.length || buttonSlot === undefined ? "" : " bare"}`}>
    {canPost && buttonSlot && createPortal(post, buttonSlot)}
    {canPost && buttonSlot === undefined && <div className="team-notices-head">
      {!shown.length && <span className="muted text-sm">Tell the whole team something important.</span>}
      {post}
    </div>}
    {shown.map(n => {
      const at = n.event_at ? new Date(n.event_at) : null;
      const hasTime = !!at && (at.getHours() !== 0 || at.getMinutes() !== 0);
      const others = Math.max(team - 1, 0);
      return <article key={n.id} className="panel team-notice" aria-label="Important notice">
        <p className="team-notice-kick"><Megaphone size={14} aria-hidden="true" />Important notice</p>
        <h3 className="team-notice-title" data-no-translate>{n.title}</h3>
        {at && <div className="team-notice-when">
          <span className="sched-tile" aria-hidden="true"><small>{at.toLocaleDateString("en-US", {month: "short"})}</small><b>{at.getDate()}</b></span>
          <span><b>{at.toLocaleDateString("en-US", {weekday: "long", month: "long", day: "numeric", year: "numeric"})}</b>
            {hasTime && <small className="muted">{at.toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"})}</small>}</span>
        </div>}
        {n.body && <p className="team-notice-body" data-no-translate>{n.body}</p>}
        {canPost && others > 0 && <p className="team-notice-seen">
          <span>{`Seen by ${Math.min(seenCount.get(n.id) ?? 0, others)} of ${others}`}</span>
          <span className="team-notice-bar" aria-hidden="true"><i style={{width: `${Math.round(100 * Math.min(seenCount.get(n.id) ?? 0, others) / others)}%`}} /></span>
        </p>}
        <div className="team-notice-acts">
          {canPost ? <>
            <button type="button" className="btn secondary" onClick={() => edit(n)}>Edit</button>
            <button type="button" className="btn secondary" onClick={() => void remove(n.id)}>Remove</button>
          </> : <button type="button" className="btn secondary" onClick={() => void gotIt(n.id)}>Got it</button>}
        </div>
      </article>;
    })}
    {draft && <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="notice-title">
      <form className="panel sched-form team-notice-form" onSubmit={save}>
        <div className="flex items-center">
          <h2 id="notice-title" className="text-lg font-semibold">{draft.id ? "Edit notice" : "New notice"}</h2>
          <button type="button" className="ml-auto muted" aria-label="Close" onClick={() => setDraft(null)}><X size={18} /></button>
        </div>
        <Field label="Title"><input id="notice-title-input" value={draft.title} maxLength={80} placeholder="e.g. Christmas party" onChange={e => setDraft({...draft, title: e.target.value})} /></Field>
        <Field label="Message"><textarea id="notice-body" value={draft.body} maxLength={600} rows={4} placeholder="e.g. Everyone's invited. Bring your family." onChange={e => setDraft({...draft, body: e.target.value})} /></Field>
        <div className="field">
          <label htmlFor="notice-day">Does it have a date? (optional)</label>
          <div className="team-notice-dt">
            <DayPill id="notice-day" label="Day" value={draft.day} blank="No date" choices={daysAhead(draft.day, 180)} onChange={day => setDraft({...draft, day, time: day ? draft.time : ""})} />
            <TimePill id="notice-time" label="Time" value={draft.time} blank="No time" onChange={time => setDraft({...draft, time})} />
          </div>
          <p className="muted text-sm">{draft.day ? "It comes off by itself after that day." : "Without a date, it comes off by itself after 7 days."}</p>
        </div>
        <label className="team-notice-check"><input type="checkbox" checked={draft.phones} onChange={e => setDraft({...draft, phones: e.target.checked})} /><span>{draft.id ? "Tell everyone's phone again" : "Also tell everyone's phone"}</span></label>
        <Notice text={error} error />
        <button className="btn sched-wide" disabled={busy || !draft.title.trim()}>{busy ? "Saving…" : draft.id ? "Save" : "Post notice"}</button>
      </form>
    </div>}
  </div>;
}
