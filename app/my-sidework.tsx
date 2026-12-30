"use client";
// Side work, as a server or S.A. sees it: one checklist for their shift, in the order of the shift --
// Before service (due half an hour before the doors open), During service, After close. A banner on top
// counts down to the doors and says what's left. Tap the circle to finish a job; tap its name to see its
// steps. Ticking the last step finishes the job too, so there is no separate "done" button.
// During service is different: it's something to keep an eye on the whole shift, so it's a reminder with a bell. It
// has no check and doesn't count in what's left (Gaby, Dec 2026).
//
// It reads the same rows as always: today's sent side work (checklist_shifts, not drafts) and this person's
// jobs in it (checklist_assignments). The section comes from the floor plan (useMyShift), the doors' time
// from Services (078).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, Check, ChevronDown, ChevronRight, MessageSquare } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { readServices, serviceAt, type ServiceSettings } from "@/lib/services";
import { PHASE_TITLES, doorsOpenIn, isLate, opensAt, ownTime, phaseNow, phaseTime, realSteps } from "@/lib/sidework-times";
import type { Phase } from "@/lib/sidework-plan";
import { Notice } from "./ui";
import { FloorTable, helpers, localDate } from "./floor-plan";
import { useMyShift } from "./my-shift-card";
import { clock, markSeen } from "./checklist-mine";

type Shift = {id: string; label: string};
type Job = {id: string; shift_id: string; title: string; steps: string[]; steps_done: number[]; done_at: string | null; note: string; phase: Phase | null; sort_order: number; job_id?: string | null};
const MEALS = ["Brunch", "Lunch", "Dinner"];
const REFRESH_MS = 30000;

export function MySidework({restaurantId}: {restaurantId: string}) {
  const [me, setMe] = useState("");
  const [first, setFirst] = useState("");
  const [settings, setSettings] = useState<ServiceSettings>({});
  const [shifts, setShifts] = useState<Shift[]>([]);
  // A Before service job's own Due by time from Setup (082), by saved job id.
  const [dueBys, setDueBys] = useState<Record<string, string | null>>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [noting, setNoting] = useState<Record<string, string>>({});
  const [showFloor, setShowFloor] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const floor = useMyShift(restaurantId, me || undefined);

  const load = useCallback(async (quiet: boolean) => {
    if (!supabase || !restaurantId) return;
    if (!quiet) setLoading(true);
    try {
      const who = await supabase.auth.getUser();
      const id = who.data.user?.id ?? "";
      setMe(id);
      const meta = who.data.user?.user_metadata as {display_name?: string; full_name?: string} | undefined;
      setFirst((meta?.display_name || meta?.full_name || "").trim().split(" ")[0] ?? "");
      const [saved, today] = await Promise.all([
        supabase.from("schedule_settings").select("services, dinner_starts").eq("restaurant_id", restaurantId).maybeSingle(),
        supabase.from("checklist_shifts").select("id, label").eq("restaurant_id", restaurantId).eq("shift_date", localDate()).neq("status", "draft"),
      ]);
      if (today.error) throw today.error;
      // Before Services (078) the column isn't there: no times, nothing else changes.
      if (!saved.error && saved.data) setSettings({services: readServices((saved.data as {services?: unknown}).services), dinner_starts: (saved.data as {dinner_starts?: number | null}).dinner_starts});
      const list = ((today.data ?? []) as Shift[]).sort((a, b) => MEALS.indexOf(a.label) - MEALS.indexOf(b.label));
      setShifts(list);
      if (list.length && id) {
        const mine = await supabase.from("checklist_assignments").select("id, shift_id, title, steps, steps_done, done_at, note, phase, sort_order, job_id")
          .in("shift_id", list.map(s => s.id)).eq("user_id", id).is("removed_at", null).order("sort_order");
        if (mine.error) throw mine.error;
        const found = (mine.data ?? []) as Job[];
        setJobs(found);
        const ids = [...new Set(found.map(j => j.job_id).filter((x): x is string => !!x))];
        if (ids.length) void supabase.from("checklist_jobs").select("id, due_by").in("id", ids)
          .then(({data, error}) => setDueBys(error ? {} : Object.fromEntries(((data ?? []) as {id: string; due_by: string | null}[]).map(r => [r.id, r.due_by]))));
        // Opening Side work counts as having seen your jobs (the "new" cue on Home goes away).
        markSeen(restaurantId, id, found.map(j => j.id));
      } else setJobs([]);
      setError("");
    } catch (e) {
      const text = e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e);
      setError(/checklist_|PGRST205|42P01/.test(text) ? "Side work isn’t ready yet." : text);
    }
    setLoading(false);
  }, [restaurantId]);
  // The floor changes while you work: look again now and then, and when you come back to the app.
  useEffect(() => {
    void load(false);
    const timer = window.setInterval(() => { setNow(new Date()); void load(true); }, REFRESH_MS);
    const again = () => { if (document.visibilityState === "visible") { setNow(new Date()); void load(true); } };
    document.addEventListener("visibilitychange", again);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [load]);

  // The service to show: the one picked, else the one on now (Services), else the first with jobs.
  const withJobs = shifts.filter(s => jobs.some(j => j.shift_id === s.id));
  const service = useMemo(() => {
    if (picked && withJobs.some(s => s.label === picked)) return picked;
    const current = serviceAt(now, settings);
    return withJobs.find(s => s.label === current)?.label ?? withJobs[0]?.label ?? null;
  }, [picked, withJobs, now, settings]);
  const shiftIds = new Set(shifts.filter(s => s.label === service).map(s => s.id));
  const mine = jobs.filter(j => shiftIds.has(j.shift_id));
  const opens = service ? opensAt(now, service, settings) : null;
  const current = phaseNow(opens, now, true);
  // A job given by hand for the day (no part of the shift) is something to do before service.
  const phaseOf = (j: Job): Phase => j.phase ?? "opening";
  // Only what can be finished counts: before service and after close.
  const reminders = mine.filter(j => phaseOf(j) === "during");
  const left = mine.filter(j => !j.done_at && phaseOf(j) !== "during");
  const openingLeft = left.filter(j => phaseOf(j) === "opening").length;

  function patch(id: string, change: Partial<Job>) { setJobs(list => list.map(j => j.id === id ? {...j, ...change} : j)); }
  async function finish(job: Job, finished: boolean) {
    setError("");
    const note = noting[job.id] ?? job.note;
    patch(job.id, {done_at: finished ? new Date().toISOString() : null, note});
    const result = await supabase!.rpc("checklist_finish_job", {aid: job.id, finished, job_note: note});
    if (result.error) { setError(result.error.message); await load(true); }
    return !result.error;
  }
  // A finished job shows every step checked, also when it was finished with its circle. Taking one back opens the job
  // again with only that step missing.
  async function reopen(job: Job, step: number) {
    const all = realSteps(job.title, job.steps).map((_, i) => i + 1);
    if (!await finish(job, false)) return;
    patch(job.id, {steps_done: all.filter(n => n !== step)});
    const calls = [...all.filter(n => n !== step && !job.steps_done.includes(n)).map(n => ({step: n, ticked: true})), ...(job.steps_done.includes(step) ? [{step, ticked: false}] : [])];
    for (const call of calls) {
      const result = await supabase!.rpc("checklist_tick_step", {aid: job.id, ...call});
      if (result.error) { setError(result.error.message); await load(true); return; }
    }
  }
  async function saveNote(job: Job) { if (await finish(job, !!job.done_at)) closeNote(job.id); }
  function closeNote(id: string) { setNoting(n => { const next = {...n}; delete next[id]; return next; }); }
  async function tick(job: Job, step: number, on: boolean) {
    if (job.done_at) return reopen(job, step);
    setError("");
    const done = on ? [...job.steps_done, step].sort((a, b) => a - b) : job.steps_done.filter(n => n !== step);
    patch(job.id, {steps_done: done});
    const result = await supabase!.rpc("checklist_tick_step", {aid: job.id, step, ticked: on});
    if (result.error) { setError(result.error.message); await load(true); return; }
    // The last step finishes the job.
    const steps = realSteps(job.title, job.steps);
    if (on && steps.every((_, i) => done.includes(i + 1))) await finish({...job, steps_done: done}, true);
  }

  if (loading) return <p className="muted py-6" role="status">Loading…</p>;
  if (!mine.length) return <div>
    <Notice text={error} error />
    <div className="panel mt-5 p-5">
      <h2 className="text-xl font-semibold">{shifts.length ? "You don’t have side work today" : "Nothing posted yet"}</h2>
      <p className="muted mt-1 text-sm">{shifts.length ? "Nothing was given to you for today’s service." : "Your manager will post today’s side work here. You’ll get a notification."}</p>
      <button className="btn secondary mt-4" onClick={() => void load(false)}>Check again</button>
    </div>
  </div>;

  const countdown = doorsOpenIn(opens, now);
  const allDone = !left.length && mine.length > reminders.length;
  const serving = !countdown && current === "during" && !openingLeft;
  const jobsLeft = `${left.length} ${left.length === 1 ? "job" : "jobs"} left`;
  const head = allDone ? `All done${first ? `, ${first}` : ""}. Nice work.` : countdown || (serving || !left.length ? "Service is on" : jobsLeft);
  const sub = [
    allDone ? reminders.length ? "Keep an eye on your reminders." : `Your side work for ${service} is finished.` : serving && left.length ? jobsLeft : countdown && mine.length > reminders.length ? `${openingLeft} opening ${openingLeft === 1 ? "job" : "jobs"} left` : "",
    floor.row ? floor.section : "",
    floor.row && floor.asServer && floor.row.sa.length ? `S.A.: ${helpers(floor.row.sa)}` : "",
  ].filter(Boolean);

  return <div className="msw">
    <Notice text={error} error />
    {withJobs.length > 1 && <div className="category-tabs mt-4" role="group" aria-label="Service">
      {withJobs.map(s => <button key={s.id} type="button" aria-pressed={service === s.label} onClick={() => setPicked(s.label)}>{s.label}</button>)}
    </div>}
    <section className={`msw-banner${allDone ? " done" : ""}`} aria-live="polite">
      <b>{head}</b>
      {sub.length > 0 && <span>{sub.map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>}
    </section>
    {PHASE_TITLES.map(([phase, title]) => {
      const group = mine.filter(j => phaseOf(j) === phase).sort((a, b) => a.sort_order - b.sort_order);
      if (!group.length) return null;
      const reminder = phase === "during";
      const groupLeft = reminder ? 0 : group.filter(j => !j.done_at).length;
      const isNow = current === phase && (reminder || groupLeft > 0);
      const later = current === "opening" && phase !== "opening";
      const time = phaseTime(phase, opens);
      return <section key={phase} className={`msw-group${isNow ? " now" : ""}${later ? " later" : ""}`} aria-label={title}>
        <div className="msw-head">
          <b>{isNow ? `${title} · now` : title}</b>
          <span className="msw-time">{[reminder ? "" : time, reminder ? "All shift" : groupLeft ? `${group.length - groupLeft} of ${group.length}` : ""].filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
          {!reminder && !groupLeft && <span className="today-pill ok">Done</span>}
        </div>
        {group.map(job => {
          const steps = realSteps(job.title, job.steps);
          const expanded = open === job.id;
          if (reminder) return <div key={job.id} className="msw-job msw-remind">
            <span className="msw-bell" aria-hidden="true"><Bell size={14} /></span>
            <span className="min-w-0 flex-1"><span className="msw-title" data-no-translate>{job.title}</span>
              {steps.length ? <small data-no-translate>{steps.join(" · ")}</small> : <small>Keep an eye on it the whole shift</small>}</span>
          </div>;
          const dueBy = job.job_id ? dueBys[job.job_id] : null;
          const late = isLate(phaseOf(job), !!job.done_at, opens, now, true, dueBy);
          const detail = job.done_at ? `Done ${clock(job.done_at)}` : [ownTime(phaseOf(job), opens, dueBy), steps.length ? `${job.steps_done.length} of ${steps.length} steps` : ""].filter(Boolean).join(" · ");
          return <div key={job.id} className={`msw-job${job.done_at ? " done" : ""}`}>
            <div className="msw-row">
              <button type="button" role="checkbox" aria-checked={!!job.done_at} aria-label={job.done_at ? `${job.title}: done. Tap to undo` : `Mark ${job.title} done`}
                className={`msw-check${job.done_at ? " on" : ""}`} onClick={() => void finish(job, !job.done_at)}>{job.done_at && <Check size={15} strokeWidth={3} aria-hidden="true" />}</button>
              <button type="button" className="msw-name" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : job.id)}>
                <span className="min-w-0 flex-1"><span className="msw-title" data-no-translate>{job.title}</span>
                  {(detail || late) && <small className={late ? "late" : ""}>{late ? `Late${detail ? ` · ${detail}` : ""}` : detail}</small>}</span>
                {expanded ? <ChevronDown size={16} className="muted shrink-0" aria-hidden="true" /> : <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />}
              </button>
            </div>
            {expanded && <div className="msw-steps">
              {steps.map((step, i) => {
                const on = !!job.done_at || job.steps_done.includes(i + 1);
                return <button key={i} type="button" role="checkbox" aria-checked={on} className={`msw-step${on ? " on" : ""}`} onClick={() => void tick(job, i + 1, !on)}>
                  <span className="msw-box" aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</span><span data-no-translate>{step}</span>
                </button>;
              })}
              {noting[job.id] !== undefined ? <div className="msw-note">
                  <label htmlFor={`note-${job.id}`}>Note for your manager</label>
                  <textarea id={`note-${job.id}`} rows={2} maxLength={300} autoFocus value={noting[job.id]} onChange={e => setNoting({...noting, [job.id]: e.target.value})} />
                  <div className="msw-note-foot"><button type="button" className="btn secondary" onClick={() => closeNote(job.id)}>Cancel</button>
                    <button type="button" className="btn secondary" onClick={() => void saveNote(job)}>Save note</button></div>
                </div>
                : job.note.trim() ? <div className="msw-noted">
                  <div><span>Your manager can see this</span><button type="button" className="msw-link" aria-label="Edit my note for the manager" onClick={() => setNoting({...noting, [job.id]: job.note})}>Edit</button></div>
                  <p data-no-translate>{job.note}</p>
                </div>
                : <button type="button" className="msw-link msw-add" onClick={() => setNoting({...noting, [job.id]: ""})}><MessageSquare size={16} aria-hidden="true" /><span>Add a note for my manager</span></button>}
            </div>}
          </div>;
        })}
      </section>;
    })}
    {floor.plan && <div className="msw-floor">
      <button type="button" className="msw-link" aria-expanded={showFloor} onClick={() => setShowFloor(v => !v)}>{showFloor ? "Hide the floor" : "See the whole floor"}</button>
      {showFloor && <FloorTable rows={floor.plan.rows} highlight={me} />}
    </div>}
  </div>;
}
