"use client";
// Tonight: one screen for the night (app/floor-sections.tsx draws it). This file owns the day and service,
// and the side work: who does which job before, during and after service.
//
// HEAT fills in the side work when the manager asks (planNight: everyone on tonight gets something, and not what they had the
// last few days). The manager looks it over, changes what they want and approves it. Until then it is only on this
// screen and nobody on the team sees it. Approving gives every job to its people, the same assignments side work
// has always used (checklist_assignments, one row per person on a job), so each person's phone shows theirs.
// After that, changes go out as they're made.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { Notice } from "./ui";
import { defaultService, localDate, mainList, namedPeople, type SideworkList, type Working } from "./floor-plan";
import { chipsFor, readServices, serviceAt } from "@/lib/services";
import { extraOn, opensAt, realSteps } from "@/lib/sidework-times";
import { canDo, closers, jobFor, peopleIn, planNight, weekdayOf, type Phase, type RuledJob, type SideRoles } from "@/lib/sidework-plan";
import { NEEDS_106, readJobs, whoValues } from "@/lib/sidework-jobs";
import { isFOH, whoOptions } from "@/lib/sidework-who";
import { DayPill } from "./day-pill";
import { FloorSections, type TonightJob, type TonightSidework } from "./floor-sections";
import { notify } from "./notifications";
import { useLiveTable } from "./live";
import { createPortal } from "react-dom";

type Sent = {id: string; title: string; user_id: string | null; phase: Phase; done_at: string | null; job_id: string | null; steps_done: number[]; note?: string; removed_at?: string | null};
// One person on one job: saved (key is its row id) or only on this screen (key starts with "draft-").
type Line = {key: string; title: string; user_id: string; phase: Phase; jobId: string | null; started?: boolean};
// A job someone can be given: a saved job for their role and weekday, or a job only the assignments still name.
type Card = {key: string; title: string; phase: Phase; jobId: string | null; running?: boolean; oneOff?: boolean; dueBy?: string | null; who?: string[]};

// What a manager changed before approving is kept in the tab, per shift, so leaving the screen and coming back
// doesn't lose it (nothing goes to the team until it's approved). Cleared once it is posted. Nothing kept (null)
// means nobody has a job yet: every night starts empty, for the manager to fill or to ask HEAT to (Gaby, Dec 29).
const draftKey = (rid: string, day: string, service: string) => `heat-sidework:${rid}:${day}:${service}`;
const readDraft = (key: string): Line[] | null => {
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : null;
    return Array.isArray(value) ? value.filter((l: unknown): l is Line =>
      !!l && typeof (l as Line).key === "string" && typeof (l as Line).title === "string" && typeof (l as Line).user_id === "string") : null;
  } catch { return null; }
};
const writeDraft = (key: string, lines: Line[] | null) => {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (lines) sessionStorage.setItem(key, JSON.stringify(lines)); else sessionStorage.removeItem(key);
  } catch { /* storage off: the draft just lives in memory */ }
};
// How many days back the rotation looks.
const LOOK_BACK = 8;
const daysBefore = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() - n); return localDate(d); };

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, {hour: "numeric", minute: "2-digit"});

export function Tonight({restaurantId, onOpenSchedule, onOpenSetup, onMessage, menuSlot, barSlot, view, onView, onMapping}: {barSlot: HTMLElement | null; view: "sidework" | "sections"; onView: (v: "sidework" | "sections") => void; onMapping?: (on: boolean) => void; restaurantId: string; onOpenSetup?: () => void; menuSlot: HTMLElement | null; onOpenSchedule?: () => void; onMessage?: (userId: string) => void}) {
  const [day, setDay] = useState(localDate);
  const [service, setService] = useState<string>(defaultService);
  // Once the manager taps a service chip, the screen stops picking one for them.
  const picked = useRef(false);
  const [working, setWorking] = useState<Working[]>([]);
  const [jobs, setJobs] = useState<RuledJob[]>([]);
  // The running side work tasks from Setup, shown under "During the shift" for everyone.
  const [running, setRunning] = useState<string[]>([]);
  // Database update 106 is in: jobs can be for any position, and the running list isn't used any more.
  const [anyPosition, setAnyPosition] = useState(false);
  // What was on screen before "Clear all jobs", for its Undo; gone once the manager gives a job.
  const [cleared, setCleared] = useState<{key: string; lines: Line[] | null} | null>(null);
  // Which positions are servers and S.A.s here (Schedule > Settings, 060).
  const [roles, setRoles] = useState<SideRoles>({});
  const [shiftId, setShiftId] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  // Sent tonight even if every job was removed since (082): the board stays in its sent state.
  const [anySent, setAnySent] = useState(false);
  // What the manager changed on this screen before approving; null while nobody has a job.
  const [draft, setDraft] = useState<Line[] | null>(null);
  // Who had which job the last few days, so tonight's is different.
  const [history, setHistory] = useState<{key: string; user_id: string; day: string}[]>([]);
  // The restaurant's own positions and services are in: the plan waits for them, so it never shows one and then another.
  const [rolesReady, setRolesReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Who had each job on the same service a week ago, for the suggestion in the picker.
  const [lastWeek, setLastWeek] = useState<Record<string, string[]>>({});
  // Who doesn't usually get side work but is on for a while (Team › Side work, 081): user id → last day or null.
  const [extraPeople, setExtraPeople] = useState<Record<string, string | null>>({});
  const drafted = useRef(0);
  // Which day and service the draft on screen belongs to, so changing the day never saves it under another one.
  const draftOf = useRef("");

  const explain = (e: unknown) => {
    const text = e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e);
    return /phase_check/.test(text) ? "During-the-shift side work needs database update 052." : /phase|who|floor_plan|PGRST20[0-9]|42P01|42703|42883/.test(text) ? "Tonight needs the database updates (050 and 051)." : text;
  };

  // quiet: reload after sending without the loading line, so the screen stays as it is.
  const load = useCallback(async (quiet = false) => {
    if (!supabase) return;
    if (!quiet) setLoading(true);
    setError("");
    try {
      // Read on its own: before database update 081 the table isn't there, and nobody extra shows.
      void supabase.from("sidework_people").select("user_id, until_day").eq("restaurant_id", restaurantId)
        .then(({data, error}) => setExtraPeople(error ? {} : Object.fromEntries(((data ?? []) as {user_id: string; until_day: string | null}[]).map(r => [r.user_id, r.until_day]))));
      // Read on its own: before database update 060 the columns aren't there, and the usual names apply.
      void supabase.from("schedule_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle()
        .then(({data, error}) => {
          const saved: SideRoles = error || !data ? {} : {...data as SideRoles, services: readServices((data as {services?: unknown}).services)};
          setRoles(saved);
          setRolesReady(true);
          // Today, start on the service the restaurant's Services say is on now (078).
          if (!picked.current && day === localDate()) setService(serviceAt(new Date(), saved));
        });
      const [people, savedJobs, shift, lists, before] = await Promise.all([
        supabase.rpc("floor_plan_people", {rid: restaurantId, day}),
        readJobs(supabase, restaurantId),
        supabase.from("checklist_shifts").select("id, posted_at").eq("restaurant_id", restaurantId).eq("shift_date", day).eq("label", service).maybeSingle(),
        supabase.from("running_sidework_lists").select("id, name, tasks").eq("restaurant_id", restaurantId),
        // The last few days' side work. A lunch the same day counts too, so a double doesn't repeat it at dinner.
        supabase.from("checklist_shifts").select("id, shift_date, label").eq("restaurant_id", restaurantId).gte("shift_date", daysBefore(day, LOOK_BACK)).lte("shift_date", day),
      ]);
      setAnyPosition(savedJobs.ready);
      for (const r of [people, savedJobs, shift]) if (r.error) throw r.error;
      setWorking(namedPeople(people.data));
      setJobs(savedJobs.jobs);
      // Without the list (or before its table exists) only the saved jobs show.
      const tasks = lists.error || savedJobs.ready ? [] : mainList((lists.data ?? []) as SideworkList[])?.tasks ?? [];
      setRunning([...new Set(tasks.map(t => t.trim()).filter(Boolean))]);
      const past = ((before.data ?? []) as {id: string; shift_date: string; label: string}[]).filter(p => p.shift_date !== day || p.label !== service);
      // Read day by day at once: together they can be more rows than one answer holds.
      const pastRows = await Promise.all(past.map(async p => {
        const {data} = await supabase!.from("checklist_assignments").select("title, user_id, job_id").eq("shift_id", p.id).not("phase", "is", null).is("removed_at", null);
        return ((data ?? []) as {title: string; user_id: string | null; job_id: string | null}[]).filter(a => a.user_id).map(a => ({key: a.job_id ?? `title-${a.title}`, user_id: a.user_id!, day: p.shift_date}));
      }));
      setHistory(pastRows.flat());
      const shiftRow = shift.data as {id: string; posted_at: string | null} | null;
      setShiftId(shiftRow?.id ?? null);
      let given: Sent[] = [];
      if (shiftRow) {
        const a = await supabase.from("checklist_assignments").select("id, title, user_id, phase, done_at, job_id, steps_done, note, removed_at").eq("shift_id", shiftRow.id).not("phase", "is", null).order("sort_order");
        if (a.error) throw a.error;
        given = (a.data ?? []) as Sent[];
      }
      // A removed job (082) stays in the table for the record, but not on tonight's board.
      setSent(given.filter(g => !g.removed_at));
      setSentAt(given.length ? shiftRow?.posted_at ?? null : null);
      setAnySent(given.length > 0);
      // Not posted yet: bring back what the manager changed here before, without anyone taken off the schedule since.
      const on = new Set(((people.data ?? []) as Working[]).map(p => p.user_id));
      const kept = given.length ? null : readDraft(draftKey(restaurantId, day, service));
      draftOf.current = draftKey(restaurantId, day, service);
      setDraft(kept && kept.filter(l => on.has(l.user_id)));
    } catch (e) { setError(explain(e)); }
    finally { setLoading(false); }
  }, [restaurantId, day, service]);
  useEffect(() => { void load(); }, [load]);
  // Live (096): when someone ticks a job on their phone, or another manager gives or takes one, only the saved
  // jobs are read again, so what this manager is giving out (not sent yet) stays as it is.
  const draftNow = useRef(draft);
  useEffect(() => { draftNow.current = draft; });
  const refreshSent = useCallback(async () => {
    if (!supabase || loading) return;
    const shift = await supabase.from("checklist_shifts").select("id, posted_at").eq("restaurant_id", restaurantId).eq("shift_date", day).eq("label", service).maybeSingle();
    const row = shift.data as {id: string; posted_at: string | null} | null;
    if (shift.error || !row || (row.id !== shiftId && draftNow.current)) return;
    const a = await supabase.from("checklist_assignments").select("id, title, user_id, phase, done_at, job_id, steps_done, note, removed_at").eq("shift_id", row.id).not("phase", "is", null).order("sort_order");
    if (a.error) return;
    const given = (a.data ?? []) as Sent[];
    const kept = given.filter(g => !g.removed_at);
    setShiftId(row.id);
    setSent(now => JSON.stringify(now) === JSON.stringify(kept) ? now : kept);
    setSentAt(given.length ? row.posted_at : null);
    setAnySent(given.length > 0);
  }, [restaurantId, day, service, shiftId, loading]);
  useLiveTable("checklist_assignments", restaurantId, () => void refreshSent());
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    const before = new Date(`${day}T12:00:00`);
    before.setDate(before.getDate() - 7);
    void (async () => {
      const shift = await supabase!.from("checklist_shifts").select("id").eq("restaurant_id", restaurantId).eq("shift_date", localDate(before)).eq("label", service).maybeSingle();
      const id = (shift.data as {id: string} | null)?.id;
      const rows = id ? await supabase!.from("checklist_assignments").select("title, user_id, job_id").eq("shift_id", id).not("phase", "is", null).is("removed_at", null) : {data: []};
      if (!live) return;
      const map: Record<string, string[]> = {};
      for (const r of (rows.data ?? []) as {title: string; user_id: string | null; job_id: string | null}[]) {
        if (!r.user_id) continue;
        const key = r.job_id ?? `title-${r.title}`;
        map[key] = [...(map[key] ?? []), r.user_id];
      }
      setLastWeek(map);
    })();
    return () => { live = false; };
  }, [restaurantId, day, service]);

  // Side work and the floor plan are front of house only: nobody from the kitchen shows here (Gaby, Dec 29).
  const people = useMemo(() => peopleIn(service, working, roles).filter(p => isFOH(p.shift_position, roles)), [working, service, roles]);
  const isSent = sent.length > 0 || anySent;
  // Keep the unsent draft in the tab as it changes, so navigating away and back doesn't lose it.
  useEffect(() => {
    const key = draftKey(restaurantId, day, service);
    if (!loading && !isSent && draftOf.current === key) writeDraft(key, draft);
  }, [draft, isSent, loading, restaurantId, day, service]);
  const weekday = weekdayOf(day);
  // Today or later: a night that's over is only looked at.
  const upcoming = day >= localDate();
  // What HEAT would give out this shift, for Fill in for me: the saved jobs for each role on this weekday and the running list.
  const prepared = useMemo<Line[]>(() => {
    if (loading || !rolesReady || isSent || !upcoming) return [];
    const ready = jobs.filter(j => jobFor(j).length && (!j.days?.length || j.days.includes(weekday)))
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map(j => ({key: j.id, title: j.name, phase: j.phase!, for: jobFor(j), rule: j.who, jobId: j.id as string | null}));
    for (const task of running) if (!ready.some(c => c.title === task)) ready.push({key: `title-${task}`, title: task, phase: "during", for: ["server", "sa"], rule: "one", jobId: null});
    // A reminder from the running list, done before it became a saved job (106), still counts for the rotation.
    const past = history.map(h => ({...h, key: ready.find(j => j.phase === "during" && `title-${j.title}` === h.key)?.key ?? h.key}));
    return planNight(ready, people, day, past, roles).map(g => {
      const job = ready.find(c => c.key === g.key)!;
      return {key: `draft-${g.key}-${g.user_id}`, title: job.title, user_id: g.user_id, phase: job.phase, jobId: job.jobId};
    });
  }, [loading, rolesReady, isSent, upcoming, jobs, running, people, roles, day, weekday, history]);
  const lines: Line[] = isSent
    ? sent.filter(s => s.user_id).map(s => ({key: s.id, title: s.title, user_id: s.user_id!, phase: s.phase, jobId: s.job_id, started: !!s.done_at || s.steps_done.length > 0}))
    : draft ?? [];
  // A change by the manager starts from what's on screen.
  const edit = (change: (now: Line[]) => Line[]) => setDraft(d => change(d ?? []));

  // A job given without its saved job (typed for tonight, or from the running list) goes by its name. The reminders that
  // became saved jobs (106) are found by it, so a night posted before that shows each one once.
  const keyOfLine = (l: {jobId: string | null; title: string; phase: Phase}) => l.jobId ?? (l.phase === "during" ? jobs.find(j => j.phase === "during" && j.name === l.title)?.id : undefined) ?? `title-${l.title}`;
  // Every job tonight: the saved ones for this weekday, the running list, and any a person already has.
  const byKey = new Map<string, Card>();
  for (const j of jobs.filter(j => jobFor(j).length && (!j.days?.length || j.days.includes(weekday))).sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)))
    byKey.set(j.id, {key: j.id, title: j.name, phase: j.phase!, jobId: j.id, dueBy: j.due_by ?? null, who: jobFor(j)});
  for (const task of running) if (![...byKey.values()].some(c => c.title === task)) byKey.set(`title-${task}`, {key: `title-${task}`, title: task, phase: "during", jobId: null, running: true, who: ["server", "sa"]});
  for (const l of lines) {
    const key = keyOfLine(l), saved = jobs.find(j => j.id === l.jobId);
    if (!byKey.has(key)) byKey.set(key, {key, title: l.title, phase: l.phase, jobId: l.jobId, oneOff: !l.jobId, who: saved ? jobFor(saved) : []});
  }
  const allCards = [...byKey.values()];

  // Give a job to a person; a job can have several people and a person several jobs.
  // savedJob: a job made a moment ago, not in this render's list yet.
  async function giveTo(card: Card, userId: string, savedJob?: RuledJob) {
    setError("");
    if (lines.some(l => keyOfLine(l) === card.key && l.user_id === userId)) return;
    setCleared(null);
    if (!isSent) { edit(d => [...d, {key: `draft-${card.key}-${userId}`, title: card.title, user_id: userId, phase: card.phase, jobId: card.jobId}]); return; }
    const job = savedJob ?? jobs.find(j => j.id === card.jobId);
    const made = await supabase!.from("checklist_assignments").insert({shift_id: shiftId, restaurant_id: restaurantId, job_id: card.jobId, title: card.title, group_name: job?.group_name ?? "", steps: job?.steps ?? [], user_id: userId, locked: true, phase: card.phase, sort_order: (job?.sort_order ?? 0) * 100 + 50 + ++drafted.current}).select("id, title, user_id, phase, done_at, job_id, steps_done").single();
    if (made.error) { setError(explain(made.error)); return; }
    setSent(s => [...s, made.data as Sent]);
  }

  // Take one person off a job. A job nobody started is simply deleted. One they already started or finished is
  // only taken off when the manager said Remove: it's kept for the record, marked removed by them (082).
  async function takeOff(line: Line, remove = false) {
    setError("");
    if (line.started && !remove) { setError("They already started this job. Tap Remove to take it off anyway."); return; }
    if (!isSent) { edit(d => d.filter(l => l.key !== line.key)); return; }
    if (line.started) {
      const me = (await supabase!.auth.getUser()).data.user?.id ?? null;
      const marked = await supabase!.from("checklist_assignments").update({removed_at: new Date().toISOString(), removed_by: me}).eq("id", line.key);
      if (marked.error) { setError(/removed_/.test(marked.error.message) ? "Removing a started job needs database update 082." : explain(marked.error)); return; }
      setSent(s => s.filter(a => a.id !== line.key));
      return;
    }
    const gone = await supabase!.from("checklist_assignments").delete().eq("id", line.key);
    if (gone.error) { setError(explain(gone.error)); return; }
    setSent(s => s.filter(a => a.id !== line.key));
  }

  // Copy from the same service a week ago: each job goes to whoever had it then, if they work tonight. Not posted
  // yet, it takes the place of what's on screen; once posted, only the jobs still free are given.
  async function copyLastWeek() {
    if (!supabase) return 0;
    setError("");
    const before = new Date(`${day}T12:00:00`);
    before.setDate(before.getDate() - 7);
    const shift = await supabase.from("checklist_shifts").select("id").eq("restaurant_id", restaurantId).eq("shift_date", localDate(before)).eq("label", service).maybeSingle();
    if (shift.error) { setError(explain(shift.error)); return 0; }
    if (!shift.data) return 0;
    const a = await supabase.from("checklist_assignments").select("title, user_id, phase, job_id").eq("shift_id", (shift.data as {id: string}).id).not("phase", "is", null).is("removed_at", null).order("sort_order");
    if (a.error) { setError(explain(a.error)); return 0; }
    const here = new Set(people.map(p => p.user_id));
    if (!isSent) {
      const seen = new Set<string>(), copy: Line[] = [];
      for (const r of (a.data ?? []) as {title: string; user_id: string | null; phase: Phase; job_id: string | null}[]) {
        const jobKey = keyOfLine({jobId: r.job_id, title: r.title, phase: r.phase}), key = `draft-${jobKey}-${r.user_id}`;
        if (!r.user_id || !here.has(r.user_id) || seen.has(key) || !allCards.some(c => c.key === jobKey)) continue;
        seen.add(key);
        copy.push({key, title: r.title, user_id: r.user_id, phase: r.phase, jobId: r.job_id});
      }
      if (copy.length) setDraft(copy);
      return copy.length;
    }
    const taken = new Set(lines.map(keyOfLine));
    let given = 0;
    for (const r of (a.data ?? []) as {title: string; user_id: string | null; phase: Phase; job_id: string | null}[]) {
      if (!r.user_id || !here.has(r.user_id)) continue;
      const key = keyOfLine({jobId: r.job_id, title: r.title, phase: r.phase});
      if (taken.has(key)) continue;
      const card = allCards.find(c => c.key === key);
      if (!card) continue;
      await giveTo(card, r.user_id);
      given++;
    }
    return given;
  }

  // Approved: open (or reuse) the service's side work and save who does what, for everyone.
  async function send() {
    if (!supabase) return false;
    setError("");
    try {
      let id = shiftId;
      if (!id) {
        const made = await supabase.from("checklist_shifts").insert({restaurant_id: restaurantId, shift_date: day, label: service, status: "posted", posted_at: new Date().toISOString()}).select("id").single();
        if (made.error) throw made.error;
        id = (made.data as {id: string}).id;
      } else {
        const live = await supabase.from("checklist_shifts").update({status: "posted", posted_at: new Date().toISOString()}).eq("id", id);
        if (live.error) throw live.error;
      }
      const insert = lines.map((l, i) => {
        const job = jobs.find(j => j.id === l.jobId);
        return {shift_id: id, restaurant_id: restaurantId, job_id: l.jobId, title: l.title, group_name: job?.group_name ?? "", steps: job?.steps ?? [], user_id: l.user_id, locked: true, phase: l.phase, sort_order: (job?.sort_order ?? 0) * 100 + i};
      });
      if (insert.length) {
        const made = await supabase.from("checklist_assignments").insert(insert);
        if (made.error) throw made.error;
      }
      const floorPeople = people.map(p => ({shift_id: id, restaurant_id: restaurantId, user_id: p.user_id}));
      if (floorPeople.length) await supabase.from("checklist_floor").upsert(floorPeople, {onConflict: "shift_id,user_id", ignoreDuplicates: true});
      // Everyone given a job gets a notification on their phone (062).
      if (id) notify("sidework_posted", id);
      writeDraft(draftKey(restaurantId, day, service), null);
      setDraft(null);
      await load(true);
      return true;
    } catch (e) { setError(explain(e)); return false; }
  }

  // A new job typed under a part of the shift on Tonight, given to one person. Just tonight: nothing is saved,
  // it's only tonight's (gone tomorrow). Every day: saved in Setup for the positions in keep.who (every day, its name as its one
  // step, like a job made in Setup), then given. Says what went wrong, or "".
  async function addJob(title: string, phase: Phase, userId: string, keep?: {who: string[]}) {
    if (!supabase) return "";
    const name = title.trim();
    if (!name) return "Give it a name.";
    if (!keep) {
      const same = allCards.find(c => c.title.trim().toLowerCase() === name.toLowerCase() && c.phase === phase);
      await giveTo(same ?? {key: `title-${name}`, title: name, phase, jobId: null, oneOff: true}, userId);
      return "";
    }
    if (!keep.who.length) return "Tap who can do it.";
    const who = whoValues(phase, keep.who, anyPosition);
    if (!who) return NEEDS_106;
    const clash = jobs.find(j => j.name.trim().toLowerCase() === name.toLowerCase());
    if (clash) return `“${clash.name}” already exists. Find it in Setup.`;
    const made = await supabase.from("checklist_jobs").insert({restaurant_id: restaurantId, name, steps: [name], group_name: "", phase, ...who, who: "one", days: [],
      sort_order: jobs.reduce((top, j) => Math.max(top, j.sort_order), 0) + 1}).select("*").single();
    if (made.error) return /23505|one_per_name/.test(`${made.error.code} ${made.error.message}`) ? `“${name}” already exists. Find it in Setup.` : explain(made.error);
    const job = made.data as RuledJob;
    setJobs(js => js.some(j => j.id === job.id) ? js : [...js, job]);
    await giveTo({key: job.id, title: job.name, phase, jobId: job.id}, userId, job);
    return "";
  }

  // Fill in for me. On an empty night HEAT gives everything out (planNight: something for everyone, not what they had
  // lately). With some jobs given already, only the free ones are. Says how many it gave.
  async function fillIn() {
    if (isSent || lines.length) return new Set((await handOut()).map(g => g.key)).size;
    setCleared(null);
    if (prepared.length) setDraft(prepared);
    return new Set(prepared.map(keyOfLine)).size;
  }

  // Hand out: every job nobody has yet goes to someone on tonight who can do it, the way Setup says. A job
  // for everyone goes to everybody it is for, a closer job to whoever closes, and any other job to whoever
  // has the fewest jobs so far (not last week's person when someone else fits). It's given like any tap, so
  // before sending nothing goes out, and the board can take it back (Undo). Says who got what.
  async function handOut() {
    setError("");
    const load = new Map(people.map(p => [p.user_id, lines.filter(l => l.user_id === p.user_id).length]));
    const given: {key: string; user_id: string}[] = [];
    const give = async (card: Card, id: string) => { await giveTo(card, id); given.push({key: card.key, user_id: id}); load.set(id, (load.get(id) ?? 0) + 1); };
    for (const card of allCards) {
      if (card.oneOff || lines.some(l => keyOfLine(l) === card.key)) continue;
      const pool = people.filter(p => canDo(card.who ?? [], p.shift_position, roles));
      if (!pool.length) continue;
      const job = jobs.find(j => j.id === card.jobId);
      if (job?.who === "all") { for (const p of pool) await give(card, p.user_id); continue; }
      if (job?.who === "closer") { for (const id of closers(pool)) await give(card, id); continue; }
      const before = new Set(lastWeek[card.key] ?? []);
      const pick = [...pool].sort((a, b) => (load.get(a.user_id) ?? 0) - (load.get(b.user_id) ?? 0) || Number(before.has(a.user_id)) - Number(before.has(b.user_id)) || a.name.localeCompare(b.name))[0];
      await give(card, pick.user_id);
    }
    return given;
  }

  // Start from zero: take every job off everybody, for the manager to give them one by one. Not posted yet, nothing leaves
  // this screen and Undo brings it back. Once posted, the jobs come off people's phones; one somebody already started
  // or finished stays with them (the board asks first and says so).
  async function clearAll() {
    setError("");
    if (!isSent) { setCleared({key: draftKey(restaurantId, day, service), lines: draft}); setDraft(null); return true; }
    const free = sent.filter(s => !s.done_at && !s.steps_done.length).map(s => s.id);
    if (!free.length) return true;
    const gone = await supabase!.from("checklist_assignments").delete().in("id", free).is("done_at", null);
    if (gone.error) { setError(explain(gone.error)); return false; }
    // Nothing left with anybody: it's a night to fill and approve again.
    if (free.length === sent.length) { writeDraft(draftKey(restaurantId, day, service), null); setDraft(null); }
    await load(true);
    return true;
  }

  const asJob = (c: Card): TonightJob => ({key: c.key, title: c.title, phase: c.phase, dueBy: c.dueBy ?? null});
  const order: Phase[] = ["opening", "during", "closing"];
  const stepsOf = (c: Card) => { const job = jobs.find(j => j.id === c.jobId); return job ? realSteps(job.name, job.steps).length : 0; };
  const sidework: TonightSidework = {
    cards: allCards.map(c => ({...asJob(c), steps: stepsOf(c), oneOff: !!c.oneOff, who: c.who ?? [], takers: people.filter(p => canDo(c.who ?? [], p.shift_position, roles)).map(p => p.user_id)}))
      .sort((a, b) => order.indexOf(a.phase) - order.indexOf(b.phase)),
    holders: key => lines.filter(l => keyOfLine(l) === key).map(l => {
      const row = sent.find(r => r.id === l.key);
      return {user_id: l.user_id, done: !!row?.done_at, stepsDone: row?.steps_done.length ?? 0, note: row?.note?.trim() ?? ""};
    }),
    lastWeek: key => [...new Set([...(lastWeek[key] ?? []), ...(lastWeek[`title-${byKey.get(key)?.title}`] ?? [])])],
    extras: Object.fromEntries(Object.entries(extraPeople).filter(([, until]) => extraOn(until, day))),
    sent: isSent,
    opens: opensAt(new Date(`${day}T12:00:00`), service, roles),
    given: userId => allCards.filter(c => lines.some(l => keyOfLine(l) === c.key && l.user_id === userId)).map(asJob),
    toggle: async (job, userId, remove) => {
      const line = lines.find(l => keyOfLine(l) === job.key && l.user_id === userId);
      if (line) return takeOff(line, remove);
      const card = allCards.find(c => c.key === job.key);
      if (card) await giveTo(card, userId);
    },
    total: allCards.length,
    waiting: !isSent && upcoming && lines.length > 0,
    upcoming,
    postedAt: isSent && sentAt ? clock(sentAt) : "",
    whoOptions: whoOptions(roles, working.map(p => p.shift_position)),
    clearAll,
    undoClear: !isSent && cleared?.key === draftKey(restaurantId, day, service) ? () => { setDraft(cleared.lines); setCleared(null); } : undefined,
    copyLastWeek,
    fillIn,
    addJob,
    send,
  };

  const toolbar = <>
    <DayPill label="Day" value={day} onChange={setDay} />
    <div className="category-tabs" role="group" aria-label="Service">
      {chipsFor(new Date(`${day}T12:00`), roles, service).map(s => <button key={s} type="button" aria-pressed={service === s} onClick={() => {picked.current = true; setService(s);}}>{s}</button>)}
    </div>
  </>;

  return <div className="tonight">
    <Notice text={error} error />
    {barSlot && createPortal(toolbar, barSlot)}
    {loading || !rolesReady ? <p className="muted py-6" role="status">Loading tonight…</p>
      : <FloorSections menuSlot={menuSlot} restaurantId={restaurantId} day={day} service={service} people={people} roles={roles} onOpenSchedule={onOpenSchedule} onOpenSetup={onOpenSetup} onMessage={onMessage} onMapping={onMapping} sidework={sidework} view={view} onView={onView} />}
  </div>;
}
