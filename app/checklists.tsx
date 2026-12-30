"use client";
// Checklists: the jobs a floor gets through before, during and after service -- napkins, ice
// buckets, side stations -- each with a name beside it. Managers build the jobs and hand them
// out; everyone else sees their own job and ticks it off.
//
// Jobs are the saved list: a name and a few small steps. Today (checklist-today.tsx) gives a job
// to a person for Lunch or Dinner; History (checklist-history.tsx) keeps the last 7 days.
import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { TimePill } from "./day-pill";
import { ArrowLeft, ChevronRight, Plus } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { Notice, Field, ScreenHeader } from "./ui";
import { StepsEditor } from "./checklist-steps";
import { Today } from "./checklist-today";
import { History } from "./checklist-history";
import { SideworkLists, mainList, type SideworkList } from "./floor-plan";
import { MySidework } from "./my-sidework";
import { Tonight } from "./sidework-tonight";
import { jobFor, positionKey, type Phase, type Role, type SideRoles, type Who } from "@/lib/sidework-plan";
import { NEEDS_106, readJobs, whoValues } from "@/lib/sidework-jobs";
import { whoLabel, whoOptions } from "@/lib/sidework-who";
import { clockOf, minutesOf } from "@/lib/sidework-times";

// How a job hands itself out (051, 106): when, for which positions, one person / everyone / the closer, which weekdays.
export type Job = {id: string; name: string; group_name: string; steps: string[]; sort_order: number; phase?: Phase | null; role?: Role | null; who?: Who; days?: number[]; due_by?: string | null; positions?: string[] | null};
type Draft = {name: string; steps: string[]; phase: Phase | ""; people: string[]; who: Who; days: number[]; dueBy: string};
type Tab = "tonight" | "setup" | "today" | "history";

const EMPTY: Draft = {name: "", steps: [""], phase: "", people: ["server"], who: "one", days: [], dueBy: ""};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// One row of tabs: the night's two views, then what sits behind them (Dec 2026, mockup night-look).
type View = "sidework" | "sections";
const TABS: Array<[Tab, View | null, string]> = [["tonight", "sidework", "Side work"], ["tonight", "sections", "Floor plan"], ["setup", null, "Setup"], ["history", null, "History"]];
// Setup lists the jobs in the order of a shift, the same three parts the team sees on Side work.
const GROUPS: Array<{phase: Phase; title: string; hint: string}> = [
  {phase: "opening", title: "Before service", hint: "Due half an hour before the doors open, or at the time you set on the job."},
  {phase: "during", title: "During service", hint: "Reminders for the whole shift. Nobody checks them off."},
  {phase: "closing", title: "After close", hint: "Once the last tables are done."},
];
const WHEN: Array<[Phase | "", string]> = [["opening", "Before service"], ["during", "During"], ["closing", "After close"], ["", "By hand"]];
// Who gets it when several people can do it. Some jobs were saved as Everybody long ago and nothing on screen said so.
const SHARES: Array<[Who, string, string]> = [["one", "One person", "HEAT gives it to one of them each day, taking turns."], ["all", "Everybody", "Every one of them gets it, every time."], ["closer", "Whoever closes", "The last to come in that day. Two people coming in last share it."]];
// Under each job: whose it is, which days, and how many steps.
const whoText = (row: Job, names: string[]) => { const list = jobFor({phase: row.phase ?? null, role: row.role ?? null, positions: row.positions});
  // Each word on its own, so Spanish reads it too.
  const parts = [list.map((key, i) => <Fragment key={key}>{i > 0 && ", "}<span>{whoLabel(key, names)}</span></Fragment>), <span key="days">{row.days?.length ? row.days.map(d => WEEKDAYS[d]).join(" ") : "Every day"}</span>,
    row.phase !== "during" && row.who === "all" ? <span key="all">Everybody gets it</span> : row.phase !== "during" && row.who === "closer" ? <span key="closer">Whoever closes</span> : null,
    row.phase === "opening" && minutesOf(row.due_by) !== null ? <span key="due">{`by ${clockOf(minutesOf(row.due_by)!)}`}</span> : null, row.phase !== "during" && row.steps.length > 1 ? <span key="steps">{`${row.steps.length} steps`}</span> : null].filter(Boolean);
  return parts.map((part, i) => <Fragment key={i}>{i > 0 && " · "}{part}</Fragment>); };

export function Checklists({restaurantId, canManage, onOpenSchedule, onMessage}: {restaurantId: string; canManage: boolean; onOpenSchedule?: () => void; onMessage?: (userId: string) => void}) {
  const [tab, setTab] = useState<Tab>("tonight");
  // Where Tonight puts its … menu: beside the title, on the right.
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  // The night's view, and where it puts its day and service: at the end of the row of tabs.
  const [view, setView] = useState<View>("sidework");
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  // Edit map is open: the tabs are put away.
  const [mapping, setMapping] = useState(false);
  // Setup's running side work lists, and the one open in its editor (a list, or "new").
  const [lists, setLists] = useState<SideworkList[]>([]);
  const [editingList, setEditingList] = useState<SideworkList | "new" | null>(null);
  // True while a single job or the Assign screen is open, when the tabs are put away.
  const [deep, setDeep] = useState(false);
  const [rows, setRows] = useState<Job[]>([]);
  // Database update 106 is in: a job can be for any position, and the During reminders are jobs like the rest.
  const [anyPosition, setAnyPosition] = useState(false);
  // Which positions this restaurant has, for "For": its Schedule settings and the names it uses.
  const [roles, setRoles] = useState<SideRoles & {kitchen_positions?: string[] | null}>({});
  const [names, setNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<{row?: Job} | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !restaurantId) return;
    setLoading(true);
    const [result, saved] = await Promise.all([
      readJobs(supabase, restaurantId),
      supabase.from("running_sidework_lists").select("id, name, tasks").eq("restaurant_id", restaurantId).order("name"),
    ]);
    if (result.error) setError(explain(result.error)); else setRows(result.jobs);
    setAnyPosition(result.ready);
    if (!saved.error) setLists(result.ready ? [] : (saved.data ?? []) as SideworkList[]);
    setLoading(false);
  }, [restaurantId]);
  useEffect(() => { void load(); }, [load]);
  // Only managers set jobs up. Whatever can't be read just leaves the usual positions.
  useEffect(() => {
    if (!supabase || !restaurantId || !canManage) return;
    let live = true;
    void Promise.all([supabase.from("schedule_settings").select("*").eq("restaurant_id", restaurantId).maybeSingle(), supabase.rpc("schedule_team", {rid: restaurantId})]).then(([settings, team]) => {
      if (!live) return;
      const saved = (settings.data ?? {}) as SideRoles & {kitchen_positions?: string[] | null; position_colors?: Record<string, string> | null};
      setRoles(saved);
      setNames([...new Set([...((team.data ?? []) as {role: string | null}[]).map(p => p.role ?? ""), ...Object.keys(saved.position_colors ?? {})].map(n => n.trim()).filter(Boolean))]);
    });
    return () => { live = false; };
  }, [restaurantId, canManage]);

  function explain(e: unknown) {
    const text = e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e);
    return /checklist_jobs|PGRST205|42P01/.test(text) ? "Checklists can’t be saved yet: the database update (033) hasn’t been run in Supabase." : text;
  }
  async function run(work: () => Promise<void>, done: string) {
    if (!supabase) return;
    setBusy(true); setError(""); setMessage("");
    try { await work(); await load(); setMessage(done); }
    catch (e) { setError(explain(e)); }
    finally { setBusy(false); }
  }

  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));

  function closeForm() { setForm(null); setConfirmDelete(false); setError(""); }
  // A new job opened from a section of Setup already knows when it is and whose it is.
  function openForm(row?: Job, preset?: {phase: Phase | ""; people: string[]}) {
    setDraft(row ? {name: row.name, steps: row.steps.length ? [...row.steps] : [""], phase: row.phase ?? "", people: row.phase ? jobFor({phase: row.phase, role: row.role ?? null, positions: row.positions}) : ["server"], who: row.who ?? "one", days: row.days ?? [], dueBy: row.due_by?.slice(0, 5) ?? ""} : {...EMPTY, ...(preset ?? {})});
    setForm({row}); setError(""); setMessage(""); setConfirmDelete(false);
    if (window.innerWidth < 900) window.scrollTo(0, 0);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const row = form?.row;
    const name = draft.name.trim();
    // A reminder has nothing to check off, so it has no steps of its own: its name is the one kept.
    const written = draft.steps.map(step => step.trim()).filter(Boolean);
    const steps = draft.phase === "during" && written.length < 2 ? [name] : written;
    if (!name) { setError("Give it a name."); return; }
    if (!steps.length) { setError("A job needs at least one step."); return; }
    if (draft.phase && !draft.people.length) { setError("Tap who can do it, under For."); return; }
    const who = draft.phase ? whoValues(draft.phase, draft.people, anyPosition) : {role: null, ...(anyPosition ? {positions: []} : {})};
    if (!who) { setError(NEEDS_106); return; }
    const clash = rows.find(r => r.name.trim().toLowerCase() === name.toLowerCase() && r.id !== row?.id);
    if (clash) { setError("“" + clash.name + "” already exists. Find it in the list and tap it."); return; }
    await run(async () => {
      const values = {name, steps, phase: draft.phase || null, ...who, who: draft.who, days: draft.days, due_by: draft.phase === "opening" && draft.dueBy ? draft.dueBy : null, updated_at: new Date().toISOString()};
      const result = row
        ? await supabase!.from("checklist_jobs").update(values).eq("id", row.id).eq("restaurant_id", restaurantId)
        : await supabase!.from("checklist_jobs").insert({...values, group_name: "", restaurant_id: restaurantId, sort_order: rows.reduce((top, r) => Math.max(top, r.sort_order), 0) + 1});
      if (result.error) throw result.error;
      closeForm();
    }, "Saved “" + name + "”.");
  }
  // Removing a job archives it: it leaves the list and stops being handed out, but past shifts keep
  // pointing at it, so the rotation still knows who did it. Its name is free to use again.
  const remove = (row: Job) => run(async () => {
    const result = await supabase!.from("checklist_jobs").update({archived: true, updated_at: new Date().toISOString()}).eq("id", row.id).eq("restaurant_id", restaurantId);
    if (result.error) throw result.error;
    closeForm();
  }, "“" + row.name + "” was deleted.");

  // One job: add it, or change it. On a computer it opens beside the list; on a phone it takes the screen.
  const row = form?.row;
  // A position a job already has stays among the choices even if nobody has it any more.
  const usual = whoOptions(roles, names);
  const choices = [...usual, ...draft.people.filter(k => !usual.some(o => o.key === positionKey(k))).map(key => ({key, label: whoLabel(key, names)}))];
  const panel = canManage && form && <section className="setup-panel" aria-label={row ? `Edit ${row.name}` : "New job"}>
      <button className="btn secondary" disabled={busy} onClick={closeForm}><ArrowLeft size={16} />Setup</button>
      <p className="eyebrow muted mt-5">{row ? "Edit job" : "New job"}</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">{row ? row.name : "New job"}</h1>
      <div><Notice text={error} error /></div>
      <form className="mt-5 space-y-5" onSubmit={save}>
        <fieldset disabled={busy} className="space-y-5">
          <Field label="Name"><input id="job-name" maxLength={80} value={draft.name} onChange={e => setDraft({...draft, name: e.target.value})} placeholder="Silverware" required /></Field>
          <div className="field"><label id="job-when-label">When</label>
            <div className="word-chips" role="group" aria-labelledby="job-when-label">{WHEN.map(([value, label]) => <button key={label} type="button" className="word-chip" aria-pressed={draft.phase === value} onClick={() => setDraft({...draft, phase: value})}>{label}</button>)}</div>
            <p className="muted mt-1 text-xs">{draft.phase === "opening" ? "Done before the doors open." : draft.phase === "during" ? "A reminder for the whole shift. It has no check." : draft.phase === "closing" ? "After close." : "Not handed out on its own. You give it for a day."}</p>
          </div>
          {draft.phase === "opening" && <div className="field"><label htmlFor="job-due">Due by</label>
            <div className="job-due"><TimePill id="job-due" label="Due by" value={draft.dueBy} blank="No time" step={5} onChange={dueBy => setDraft({...draft, dueBy})} />
              {draft.dueBy && <button type="button" className="btn secondary" onClick={() => setDraft({...draft, dueBy: ""})}>Clear</button>}</div>
            <p className="muted mt-1 text-xs">{draft.dueBy ? `Before service ends at ${clockOf(minutesOf(draft.dueBy)!)} for this job. On a service that opens earlier, it's half an hour before the doors.` : "Leave it empty for half an hour before the doors open, or pick a time: 5:00, 5:30, 5:45…"}</p>
          </div>}
          {draft.phase && <>
            <div className="field"><label id="job-role-label">For</label>
              <div className="word-chips" role="group" aria-labelledby="job-role-label">{choices.map(o => <button key={o.key} type="button" className="word-chip" aria-pressed={draft.people.includes(o.key)} onClick={() => setDraft({...draft, people: draft.people.includes(o.key) ? draft.people.filter(k => k !== o.key) : choices.map(c => c.key).filter(k => k === o.key || draft.people.includes(k))})}>{o.label}</button>)}</div>
              <p className="muted mt-1 text-xs">{draft.phase === "during" ? "Tap everyone who can do it. HEAT shares the reminders among them." : "Tap everyone who can do it."}</p>
            </div>
            {draft.phase !== "during" && <div className="field"><label id="job-share-label">Who gets it</label>
              <div className="word-chips" role="group" aria-labelledby="job-share-label">{SHARES.map(([value, label]) => <button key={value} type="button" className="word-chip" aria-pressed={draft.who === value} onClick={() => setDraft({...draft, who: value})}>{label}</button>)}</div>
              <p className="muted mt-1 text-xs">{SHARES.find(([value]) => value === draft.who)![2]}</p>
            </div>}
            <div className="field"><label id="job-days-label">Days</label>
              <div className="word-chips" role="group" aria-labelledby="job-days-label">{WEEKDAYS.map((d, i) => <button key={d} type="button" className="word-chip" aria-pressed={draft.days.includes(i)} onClick={() => setDraft({...draft, days: draft.days.includes(i) ? draft.days.filter(x => x !== i) : [...draft.days, i].sort()})}>{d}</button>)}</div>
              <p className="muted mt-1 text-xs">{draft.days.length ? "Only on the days marked." : "Every day. Mark days to limit it."}</p>
            </div>
          </>}
          {draft.phase !== "during" && <StepsEditor steps={draft.steps} onChange={steps => setDraft({...draft, steps})} idPrefix="job-step" />}
          <button className="btn w-full" type="submit">{busy ? "Saving…" : "Save job"}</button>
          {row && (confirmDelete
            ? <div className="flex flex-wrap gap-3"><button className="btn secondary card-admin-danger" type="button" onClick={() => void remove(row)}>Yes, delete</button><button className="btn secondary" type="button" onClick={() => setConfirmDelete(false)}>Keep</button></div>
            : <button className="btn secondary w-full card-admin-danger" type="button" onClick={() => setConfirmDelete(true)}>Delete job</button>)}
        </fieldset>
      </form>
    </section>;

  // Everyone else sees their own job and the floor, nothing to set up.
  if (!canManage) return <section className="mx-auto max-w-3xl">
    <ScreenHeader eyebrow="Know the floor" title="Side work" info="Your jobs for this shift, in order: before service, during, after close. Tap the circle when a job is done. During service is a reminder for the whole shift, with nothing to tap." />
    <MySidework restaurantId={restaurantId} />
  </section>;

  // Tonight's board uses the whole width, like the Schedule; Setup and History stay a readable column.
  return <section className={(tab === "tonight" || tab === "setup") && !deep && !editingList ? "mx-auto w-full" : "mx-auto max-w-3xl"}>
    <ScreenHeader
      eyebrow="Manager workspace"
      title="Side work"
      info="Who does which job before, during and after service, and when it is done."
      inlineAction
      action={<span className="sw-menu-slot" ref={setMenuSlot} />}
    />
    {!editingList && !(tab === "today" && deep) && !(tab === "tonight" && mapping) && <div className="sw-nav">
      <div className="sw-navtabs" role="group" aria-label="Side work">
        {TABS.map(([key, night, label]) => <button key={label} type="button" aria-pressed={tab === key && (!night || view === night)} onClick={() => {setTab(key); if (night) setView(night); setError(""); setMessage("");}}>{label}</button>)}
      </div>
      <div className="sw-nav-end" ref={setBarSlot} />
    </div>}
    <div><Notice text={error} error /><Notice text={message} /></div>
    {tab === "tonight" && <Tonight menuSlot={menuSlot} barSlot={barSlot} view={view} onView={setView} onMapping={setMapping} restaurantId={restaurantId} onOpenSchedule={onOpenSchedule} onOpenSetup={() => setTab("setup")} onMessage={onMessage} />}
    {tab === "today" && <Today restaurantId={restaurantId} jobs={rows} onOpenSaved={() => setTab("setup")} onSavedJobsChanged={() => void load()} onDeep={setDeep} />}
    {tab === "history" && <History restaurantId={restaurantId} />}
    {tab === "setup" && editingList && <SideworkLists restaurantId={restaurantId} lists={lists} initial={editingList} onBack={() => {setEditingList(null); void load();}} />}
    {tab === "setup" && !editingList && (loading ? <p className="muted py-6" role="status">Loading jobs…</p> : <div className={`mt-4${panel ? " setup-split" : ""}`}><div className="setup-list">
      <p className="muted mb-4 text-sm">Write the jobs once. HEAT hands them out every day, different for each person, and you approve them in Side work.</p>
      {/* One group per part of the shift, side by side on a computer, each with its own New job. */}
      <div className="setup-groups">{GROUPS.map(group => {
        const list = sorted.filter(row => row.phase === group.phase && row.role);
        // During service also has the running list: names only, edited all together.
        const main = group.phase === "during" ? mainList(lists) : null;
        const tasks = main?.tasks ?? [];
        return <section key={group.phase} className="setup-section" aria-labelledby={`setup-${group.phase}`}>
          <div className="setup-section-head">
            <div><h3 id={`setup-${group.phase}`}>{group.title}</h3><p className="muted text-xs">{group.hint}</p></div>
            <span className="setup-count">{list.length + tasks.length}</span>
          </div>
          {list.length || tasks.length ? <div className="setup-rows">{list.map(row => <button key={row.id} type="button" className={`setup-job${form?.row?.id === row.id ? " on" : ""}`} onClick={() => openForm(row)}>
            <span className="min-w-0 flex-1"><b>{row.name}</b><small>{whoText(row, names)}</small></span>
            <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
          </button>)}{tasks.map((task, i) => <button key={`t${i}`} type="button" className="setup-job" onClick={() => setEditingList(main ?? "new")}>
            <span className="min-w-0 flex-1"><b data-no-translate>{task}</b><small>Servers and S.A.s · Every day</small></span>
            <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
          </button>)}</div> : <p className="muted text-xs">Nothing here yet.</p>}
          {group.phase === "during" && lists.length > 1 && main && <p className="muted text-xs">{`HEAT uses your longest list (${main.name}). The other ${lists.length - 1 === 1 ? "list is" : "lists are"} kept but not used.`}</p>}
          {group.phase === "closing" && !list.some(row => jobFor({phase: "closing", role: row.role ?? null, positions: row.positions}).includes("server")) && <p className="muted text-xs">Servers have nothing here yet. Tap New job to add their closing side work.</p>}
          <button type="button" className="btn secondary setup-add" onClick={() => openForm(undefined, {phase: group.phase, people: group.phase === "during" ? ["server", "sa"] : ["server"]})}><Plus size={14} />New job</button>
        </section>;
      })}</div>
      {(() => {
        const byHand = sorted.filter(row => !row.phase || !row.role);
        return <section className="setup-section" aria-labelledby="setup-hand">
          <div className="setup-section-head">
            <div><h3 id="setup-hand">Given by hand</h3><p className="muted text-xs">Not handed out on their own. Give them for a day from here.</p></div>
            <span className="setup-count">{byHand.length}</span>
          </div>
          {byHand.length > 0 && <div className="setup-rows">{byHand.map(row => <button key={row.id} type="button" className="setup-job" onClick={() => openForm(row)}>
            <span className="min-w-0 flex-1"><b>{row.name}</b><small>{`${row.steps.length} ${row.steps.length === 1 ? "step" : "steps"}`}</small></span>
            <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
          </button>)}</div>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn secondary setup-add" onClick={() => openForm(undefined, {phase: "", people: ["server"]})}><Plus size={14} />Add a job</button>
            <button type="button" className="btn secondary setup-add" onClick={() => setTab("today")}>Give a job for a day</button>
          </div>
        </section>;
      })()}
    </div>{panel}</div>)}
  </section>;
}
