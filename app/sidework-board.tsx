"use client";
// Tonight's side work on one screen (Dec 2026, docs/mockups/sidework-tonight.html). At the top, how far it is
// and Hand out, which gives every free job following Setup (fewest jobs first), with Undo to take back what it
// gave. Then everyone on tonight by role (Servers, S.A.s, runners, anyone turned on in Team › Side work), each
// with how many jobs they have (none in red); tap one to light up their jobs. Then the three parts of the shift
// the team sees (Before service, by the time the jobs are due; During service; After close), side by side on a
// computer and each one opens and closes. Jobs nobody has come first with a red dot. With someone picked,
// tapping a free job gives it straight to them; otherwise tapping a job opens the picker: the people on tonight, grouped and in section order, with who had it a week ago, and "Someone else on
// tonight" for anyone else working. "+ New job" gives a job typed by hand: just tonight, or every day (saved in
// Setup). Once sent, each job shows how far it is: green done, blue started, red when it's past its time.
import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronRight, Plus, Undo2, X } from "lucide-react";
import type { OnShift, Phase, Role } from "@/lib/sidework-plan";
import { PHASE_TITLES, doorsOpenIn, isLate, ownTime, phaseNow, phaseTime } from "@/lib/sidework-times";
import type { BoardJob, TonightSidework } from "./floor-sections";
import { Notice } from "./ui";

type Pick = {key: string} | {phase: Phase} | null;

export function SideworkBoard({sidework, servers, sas, runners = [], extras = [], others = [], badge, where, rank = () => 99, closerTag, nameOf, today, sendShowing = false}: {
  sidework: TonightSidework; servers: OnShift[]; sas: OnShift[]; runners?: OnShift[]; extras?: OnShift[]; others?: OnShift[];
  // rank: the person's section (99 when none), to list people down the floor.
  badge: (p: OnShift) => ReactNode; where: (p: OnShift) => string; rank?: (p: OnShift) => number; closerTag: (id: string) => ReactNode;
  nameOf: (p: {name: string}) => string; today: boolean;
  // "Send to the team" is on screen: it's the one main button, so Hand out steps back to an outlined one.
  sendShowing?: boolean;
}) {
  // The person whose jobs are lit up, the parts of the shift that are closed, and what the last Hand out gave.
  const [focus, setFocus] = useState<string | null>(null);
  const [shut, setShut] = useState<Phase[]>([]);
  const [handed, setHanded] = useState<{key: string; user_id: string}[]>([]);
  const [saved, setSaved] = useState("");
  const [oops, setOops] = useState("");
  const [pick, setPick] = useState<Pick>(null);
  const [newName, setNewName] = useState("");
  const [newFor, setNewFor] = useState("");
  // New job: kept in Setup every day (with who it's for), or just tonight.
  const [everyDay, setEveryDay] = useState(false);
  const [newRole, setNewRole] = useState<Role>("server");
  // "Someone else on tonight" opened.
  const [showOthers, setShowOthers] = useState(false);
  const [problem, setProblem] = useState("");
  // Someone already started or finished this job: Remove asks first (082).
  const [confirm, setConfirm] = useState<{key: string; user_id: string; done: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick]);

  // Servers, S.A.s, runners and anyone turned on in Team: any of them can be given any job.
  const everyone = useMemo(() => [...servers, ...sas, ...runners, ...extras], [servers, sas, runners, extras]);
  const all = useMemo(() => [...everyone, ...others], [everyone, others]);
  const person = (id: string) => all.find(p => p.user_id === id);
  const short = (id: string) => nameOf(person(id) ?? {name: ""}).split(" ")[0];
  const {cards, opens, sent} = sidework;
  const jobsOf = (id: string) => cards.filter(c => sidework.holders(c.key).some(h => h.user_id === id));
  const free = cards.filter(c => !sidework.holders(c.key).length);
  const current = phaseNow(opens, now, today);

  // A job's state once sent: done when everyone on it is done; started when anyone has a step or is done.
  const stateOf = (c: BoardJob) => {
    const hs = sidework.holders(c.key);
    const done = hs.length > 0 && hs.every(h => h.done);
    const started = hs.some(h => h.done || h.stepsDone > 0);
    const late = hs.length > 0 && isLate(c.phase, done, opens, now, today, c.dueBy);
    return {hs, done, started, late};
  };
  const detailOf = (c: BoardJob) => {
    const {hs, done, late} = stateOf(c);
    const own = ownTime(c.phase, opens, c.dueBy);
    if (!sent) return [c.oneOff ? "Just tonight" : c.who === "both" ? "Servers and S.A.s" : c.steps ? `${c.steps} steps` : c.who === "sa" ? "S.A." : "", own].filter(Boolean).join(" · ");
    if (!hs.length) return "Nobody has it";
    if (done) return `${hs.map(h => short(h.user_id)).join(", ")} · done`;
    const h = hs.find(x => !x.done)!;
    const where = h.stepsDone ? (c.steps ? `${h.stepsDone} of ${c.steps} steps` : "started") : "not started";
    return `${short(h.user_id)} · ${where}${late ? " · late" : own ? ` · ${own}` : ""}`;
  };

  async function give(c: BoardJob, id: string) {
    setProblem("");
    const h = sidework.holders(c.key).find(x => x.user_id === id);
    if (sent && h && (h.done || h.stepsDone > 0)) { setConfirm({key: c.key, user_id: id, done: h.done}); return; }
    setConfirm(null);
    await sidework.toggle(c, id);
  }
  async function remove(c: BoardJob) {
    if (!confirm) return;
    setBusy(true);
    await sidework.toggle(c, confirm.user_id, true);
    setBusy(false);
    setConfirm(null);
  }
  async function addNew(phase: Phase) {
    if (busy || !newName.trim() || !newFor) return;
    setBusy(true); setProblem("");
    const said = await sidework.addJob(newName, phase, newFor, everyDay ? {role: newRole} : undefined);
    setBusy(false);
    if (said) { setProblem(said); return; }
    setNewName(""); setNewFor(""); setEveryDay(false); setPick(null);
  }
  const openPick = (next: Pick) => { setProblem(""); setConfirm(null); setNewName(""); setNewFor(""); setEveryDay(false); setShowOthers(false); setPick(next); };
  // A job saved every day is for servers or S.A.s; it starts on the picked person's (S.A.s for anyone else).
  const pickFor = (id: string) => { setNewFor(id); setNewRole(servers.some(p => p.user_id === id) ? "server" : "sa"); };

  // One person in a list: their badge (always the same column), name and role, how many jobs, and a check
  // (a square box when a job can go to several people, a round one when only one is picked).
  const personRow = (p: OnShift, on: boolean, onPick: () => void, kind: "checkbox" | "radio", count: boolean) => {
    const n = jobsOf(p.user_id).length;
    return <button key={p.user_id} type="button" role={kind} aria-checked={on} className="swj-person" onClick={onPick}>
      <span className="swj-badge">{badge(p)}</span><span className="min-w-0 flex-1"><b data-no-translate>{nameOf(p)}</b>{where(p) && <small>{where(p)}</small>}</span>
      {count && <span className="swj-count">{n ? `${n} ${n === 1 ? "job" : "jobs"}` : "No jobs yet"}</span>}
      <span className={`msw-check small${kind === "checkbox" ? " swj-square" : ""}${on ? " on" : ""}`} aria-hidden="true">{on && <Check size={12} strokeWidth={3} />}</span>
    </button>;
  };
  // Servers, then S.A.s, then runners and anyone else turned on, each down the floor (section 1, 2, 3…).
  // The order doesn't change as jobs are given, so a tap never moves the person under your finger.
  const byFloor = (list: OnShift[]) => [...list].sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)));
  const grouped = (row: (p: OnShift) => ReactNode) => ([["Servers", servers], ["S.A.s", sas], ["Runners", runners], ["Also on side work", extras]] as [string, OnShift[]][])
    .filter(([, list]) => list.length).map(([title, list]) => <div key={title}><p className="swj-role">{title}</p>{byFloor(list).map(row)}</div>);
  // Everyone else working tonight, behind a link: for a job just tonight. Open already when one of them is picked.
  const othersBlock = (isOn: (id: string) => boolean, onPick: (id: string) => void, kind: "checkbox" | "radio", count: boolean, note: string) => {
    if (!others.length) return null;
    const open = showOthers || others.some(p => isOn(p.user_id));
    if (!open) return <button type="button" className="swj-more" onClick={() => setShowOthers(true)}><Plus size={14} aria-hidden="true" /><span>Someone else on tonight</span><span className="swj-more-n">{others.length}</span></button>;
    return <div className="swj-others">
      <p className="swj-sub swj-others-head"><span>Also on tonight</span><button type="button" className="swj-inline" onClick={() => setShowOthers(false)}>Hide</button></p>
      {note && <p className="swj-note">{note}</p>}
      {others.map(p => personRow(p, isOn(p.user_id), () => onPick(p.user_id), kind, count))}
    </div>;
  };

  // The short list of people for one job: who can do it, fewest jobs first.
  const picker = (c: BoardJob) => {
    const holders = sidework.holders(c.key).map(h => h.user_id);
    const people = everyone;
    const before = sidework.lastWeek(c.key).filter(id => person(id)).map(short);
    return <div className="swj-pick" role="dialog" aria-label={`Give ${c.title} to`}>
      <div className="swj-pick-head"><b data-no-translate>{c.title}</b><span className="muted">{[PHASE_TITLES.find(([p]) => p === c.phase)![1], phaseTime(c.phase, opens)].filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
        <button type="button" className="swj-x" aria-label="Close" onClick={() => setPick(null)}><X size={16} aria-hidden="true" /></button></div>
      {before.length > 0 && <p className="swj-sug">{`Last week: ${before.join(", ")}`}</p>}
      {/* Who has it now, each with a Remove button: the plain way to take a job off someone. */}
      {holders.length > 0 && <div className="swk-has">
        <p className="swj-sub">Has it now</p>
        {holders.map(id => { const p = person(id); return <Fragment key={id}><div className="swk-has-row">
          {p && badge(p)}<b className="min-w-0 flex-1" data-no-translate>{p ? nameOf(p) : short(id)}</b>
          <button type="button" className="btn secondary swk-remove" disabled={busy} onClick={() => void give(c, id)}><X size={14} aria-hidden="true" /><span>Remove</span></button>
        </div>{/* Already started or done: ask right here, under their name. */}
          {confirm?.key === c.key && confirm.user_id === id && <div className="swj-confirm" role="alert">
            <p><b data-no-translate>{short(confirm.user_id)}</b>{confirm.done ? " already finished this job. Remove it anyway?" : " already started this job. Remove it anyway?"}</p>
            <p className="swj-note">It comes off their list. History keeps it, marked removed by you.</p>
            <div className="swj-confirm-row"><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirm(null)}>Keep it</button>
          <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void remove(c)}>{busy ? "Removing…" : "Remove"}</button></div>
          </div>}
        </Fragment>; })}
        <p className="swj-sub">Give it to someone else too</p>
      </div>}
      {people.length ? grouped(p => personRow(p, holders.includes(p.user_id), () => void give(c, p.user_id), "checkbox", true))
        : !others.length && <p className="muted text-sm">Nobody is on the schedule for tonight yet.</p>}
      {othersBlock(id => holders.includes(id), id => void give(c, id), "checkbox", true, "Just for this job, tonight.")}
      {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
      <button type="button" className="btn secondary swj-done" onClick={() => setPick(null)}>Done</button>
    </div>;
  };
  // A new job for one part of the shift: its name, just tonight or every day (and then for whom), and who gets it.
  const newJob = (phase: Phase) => <div className="swj-pick" role="dialog" aria-label="New job">
    <div className="swj-pick-head"><b>New job</b><span className="muted">{[PHASE_TITLES.find(([p]) => p === phase)![1], phaseTime(phase, opens)].filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
      <button type="button" className="swj-x" aria-label="Close" onClick={() => setPick(null)}><X size={16} aria-hidden="true" /></button></div>
    <form onSubmit={e => { e.preventDefault(); void addNew(phase); }}>
      <input value={newName} maxLength={80} autoFocus placeholder="Job name" aria-label="Job name" disabled={busy} onChange={e => { setNewName(e.target.value); setProblem(""); }} />
      <div className="category-tabs swj-when" role="group" aria-label="How long">
        <button type="button" aria-pressed={!everyDay} onClick={() => setEveryDay(false)}>Just tonight</button>
        <button type="button" aria-pressed={everyDay} onClick={() => setEveryDay(true)}>Every day</button>
      </div>
      <p className="swj-note">{everyDay ? `Saved in Setup under ${PHASE_TITLES.find(([p]) => p === phase)![1]}. It comes back every night.` : "Tonight only. It isn’t saved in Setup."}</p>
      {everyDay && <><p className="swj-sub">For</p>
        <div className="category-tabs swj-when" role="group" aria-label="For">
          <button type="button" aria-pressed={newRole === "server"} onClick={() => setNewRole("server")}>Servers</button>
          <button type="button" aria-pressed={newRole === "sa"} onClick={() => setNewRole("sa")}>S.A.s</button>
        </div></>}
      <p className="swj-sub">Give it to</p>
      {grouped(p => personRow(p, newFor === p.user_id, () => pickFor(p.user_id), "radio", false))}
      {othersBlock(id => newFor === id, pickFor, "radio", false, "")}
      {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
      <button type="submit" className="btn swj-done" disabled={busy || !newName.trim() || !newFor}>{newFor ? `Add and give to ${short(newFor)}` : "Add the job"}</button>
    </form>
  </div>;

  // Hand out, and Undo: Undo takes back only what Hand out gave that's still as it gave it and not started.
  const stillHanded = handed.filter(g => sidework.holders(g.key).some(h => h.user_id === g.user_id && !h.done && !h.stepsDone));
  async function handOut() {
    if (busy) return;
    setBusy(true); setSaved(""); setOops("");
    const given = await sidework.handOut();
    setBusy(false);
    setHanded(given);
    const n = new Set(given.map(g => g.key)).size;
    if (!n) setOops("Nobody on tonight can take the jobs that are left. Give them by hand.");
    else setSaved(sent ? `${n} ${n === 1 ? "job" : "jobs"} handed out. Everyone sees theirs on their phone.` : `${n} ${n === 1 ? "job" : "jobs"} handed out. Look them over, then send.`);
  }
  async function undo() {
    if (busy) return;
    setBusy(true); setSaved(""); setOops("");
    let n = 0;
    for (const g of stillHanded) {
      const c = cards.find(x => x.key === g.key);
      if (c) { await sidework.toggle(c, g.user_id); n++; }
    }
    setBusy(false);
    setHanded([]);
    setSaved(`Undone. ${n} ${n === 1 ? "job is" : "jobs are"} free again.`);
  }

  // With someone picked in On tonight, tapping a free job gives it straight to them (no picker).
  async function giveFocused(c: BoardJob) {
    if (!focus || busy) return;
    setBusy(true); setSaved(""); setOops("");
    await sidework.toggle(c, focus);
    setBusy(false);
    setSaved(`${c.title} → ${short(focus)}`);
  }

  const chips = (c: BoardJob) => {
    const hs = sidework.holders(c.key);
    const shown = hs.slice(0, 2);
    return <span className="swj-chips">{shown.map(h => <span key={h.user_id} className="swj-who">{person(h.user_id) && badge(person(h.user_id)!)}<span data-no-translate>{short(h.user_id)}</span></span>)}
      {hs.length > 2 && <span className="swj-who">{`+${hs.length - 2}`}</span>}</span>;
  };
  // One job: jobs nobody has carry a red dot and a +; given ones are a quiet line with who has it.
  const row = (c: BoardJob) => {
    const {hs, done, started, late} = stateOf(c);
    const free = !hs.length;
    const open = !!pick && "key" in pick && pick.key === c.key;
    const mine = !!focus && hs.some(h => h.user_id === focus);
    const own = ownTime(c.phase, opens, c.dueBy);
    const detail = sent && !free ? detailOf(c) : [c.oneOff ? "Just tonight" : "", own].filter(Boolean).join(" · ");
    return <div key={c.key} className={`swj-job swk-job${free ? " free" : ""}${focus && !free && !mine ? " dim" : ""}${mine ? " mine" : ""}${open ? " has-pick" : ""}`}>
      {free ? <span className="swk-dot" aria-hidden="true" />
        : sent ? <span className={`swj-state${done ? " done" : late ? " late" : started ? " started" : ""}`} aria-label={done ? "Done" : late ? "Late" : started ? "Started" : "Not started"}>{done && <Check size={12} strokeWidth={3} aria-hidden="true" />}</span>
        : <span className="swk-dot given" aria-hidden="true" />}
      <button type="button" className="swj-open" aria-haspopup={free && focus ? undefined : "dialog"} aria-expanded={free && focus ? undefined : open} onClick={() => free && focus ? void giveFocused(c) : open ? setPick(null) : openPick({key: c.key})}>
        <span className="min-w-0 flex-1"><b data-no-translate>{c.title}</b>{detail && <small className={late ? "late" : ""}>{detail}</small>}</span>
        {free ? <span className="swk-plus" aria-label={focus ? `Give to ${short(focus)}` : "Give to…"}><Plus size={14} aria-hidden="true" /></span> : sent && late ? <span className="today-pill no">Late</span> : chips(c)}
      </button>
      {open && picker(c)}
    </div>;
  };

  // Everyone on tonight, by role, each with how many jobs they have; anyone else working who has a job too.
  const groups = ([["Servers", servers], ["S.A.s", sas], ["Runners", runners], ["Also on side work", extras], ["Also on tonight", others.filter(p => jobsOf(p.user_id).length)]] as [string, OnShift[]][])
    .filter(([, list]) => list.length);
  const nobody = everyone.filter(p => !jobsOf(p.user_id).length);
  const mate = (p: OnShift) => {
    const mine = jobsOf(p.user_id), n = mine.length;
    const doneN = mine.filter(c => sidework.holders(c.key).find(h => h.user_id === p.user_id)?.done).length;
    const label = [nameOf(p), where(p)].filter(Boolean).join(" · ");
    return <button key={p.user_id} type="button" className={`swk-mate${n ? "" : " zero"}`} aria-pressed={focus === p.user_id} title={label} aria-label={`${label}: ${n} ${n === 1 ? "job" : "jobs"}`}
      onClick={() => setFocus(f => f === p.user_id ? null : p.user_id)}>
      {badge(p) ?? <span className="swk-init" aria-hidden="true">{nameOf(p).slice(0, 1)}</span>}
      <span data-no-translate>{short(p.user_id)}</span>{closerTag(p.user_id)}
      <span className="swk-n" data-no-translate>{sent && n ? `${doneN}/${n}` : n}</span>
    </button>;
  };
  const focused = focus ? person(focus) : undefined;

  // The line at the top: how far side work is, who has nothing, Hand out and Undo.
  const given = cards.length - free.length;
  const opening = cards.filter(c => c.phase === "opening");
  const openingDone = opening.filter(c => stateOf(c).done).length;
  const lateN = sent ? cards.filter(c => stateOf(c).late).length : 0;
  const countdown = today ? doorsOpenIn(opens, now) : "";
  // Only the jobs someone on tonight can take: an S.A. job waits for an S.A., a server job for a server.
  const canTake = (c: BoardJob) => c.who === "both" ? servers.length + sas.length > 0 : c.who === "sa" ? sas.length > 0 : servers.length > 0;
  const handable = free.filter(c => !c.oneOff && canTake(c)).length;
  const status = <div className="swb-card swk-status">
    <div className="swk-status-row">
      <div className="min-w-0">
        <b>{countdown || (sent ? "Side work is out" : "Side work")}</b>
        <p>
          <span>{sent ? `${given} of ${cards.length} given` : `${given} of ${cards.length} given · not sent yet`}</span>
          {sent && opening.length > 0 && <span>{` · `}<span>{`Opening: ${openingDone} of ${opening.length} done`}</span></span>}
          {lateN > 0 && <span className="swk-bad">{` · `}<span>{`${lateN} late`}</span></span>}
          {nobody.length > 0 && <span className="swk-bad">{` · `}<span>{`${nobody.length} ${nobody.length === 1 ? "person has" : "people have"} no jobs`}</span></span>}
        </p>
      </div>
      <div className="swk-actions">
        {stillHanded.length > 0 && <button type="button" className="btn secondary" disabled={busy} onClick={() => void undo()}><Undo2 size={14} aria-hidden="true" /><span>{`Undo hand out (${new Set(stillHanded.map(g => g.key)).size})`}</span></button>}
        {handable > 0 && <button type="button" className={sendShowing ? "btn secondary" : "btn"} disabled={busy} onClick={() => void handOut()}>{busy ? "Working…" : `Hand out ${handable} ${handable === 1 ? "job" : "jobs"}`}</button>}
      </div>
    </div>
    <div className="msw-bar"><i style={{width: `${cards.length ? Math.round(given / cards.length * 100) : 0}%`}} /></div>
  </div>;

  const cols = {"--swk-cols": PHASE_TITLES.map(([phase]) => shut.includes(phase) ? "56px" : "minmax(0,1fr)").join(" ")} as CSSProperties;
  return <section className="swb swk" aria-label="Side work">
    {pick && <div className="swj-backdrop" onClick={() => setPick(null)} aria-hidden="true" />}
    <Notice text={saved} />
    <Notice text={oops} error />
    {status}
    <div className="swb-card swk-team">
      <p className="swk-team-head"><b>{`On tonight · ${everyone.length + others.filter(p => jobsOf(p.user_id).length).length}`}</b><span>Tap someone to see their jobs</span></p>
      {groups.map(([title, list]) => {
        const none = list.filter(p => !jobsOf(p.user_id).length).length;
        return <div key={title} className="swk-group">
          <p className="swk-role"><b>{title}</b><span>{` · ${list.length}`}</span>{none > 0 && <span className="swk-bad">{` · `}<span>{`${none} with no jobs`}</span></span>}</p>
          <div className="swk-mates">{byFloor(list).map(mate)}</div>
        </div>;
      })}
      {focused ? <p className="swk-legend"><span>Showing </span><b data-no-translate>{nameOf(focused)}</b><span>. Tap a red job to give it to them. Tap their name again to see everyone.</span></p>
        : nobody.length > 0 && <p className="swk-legend">The number is how many jobs each person has. Red means no jobs yet.</p>}
    </div>
    <div className="swk-cols" style={cols}>
      {PHASE_TITLES.map(([phase, title]) => {
        const list = cards.filter(c => c.phase === phase);
        const done = list.filter(c => sidework.holders(c.key).length).length;
        const closed = shut.includes(phase);
        const isNow = sent && current === phase && list.some(c => !stateOf(c).done);
        const making = !!pick && "phase" in pick && pick.phase === phase;
        const sorted = [...list.filter(c => !sidework.holders(c.key).length), ...list.filter(c => sidework.holders(c.key).length)];
        return <div key={phase} className={`swj-group swk-col${closed ? " closed" : ""}${isNow ? " now" : ""}`}>
          <button type="button" className="swk-head" aria-expanded={!closed} onClick={() => setShut(s => closed ? s.filter(x => x !== phase) : [...s, phase])}>
            <span className="swk-title"><b>{isNow ? `${title} · now` : title}</b><small>{phaseTime(phase, opens)}</small></span>
            <span className={`swk-count${list.length && done === list.length ? " full" : ""}`} data-no-translate>{list.length && done === list.length && <Check size={12} strokeWidth={3} aria-hidden="true" />}{`${done}/${list.length}`}<ChevronRight size={14} aria-hidden="true" className="swk-chev" /></span>
          </button>
          {!closed && <>
            {list.length ? sorted.map(row) : <p className="muted text-xs swj-empty">No jobs for this part yet.</p>}
            <div className={`swj-new${making ? " has-pick" : ""}`}>
              <button type="button" className="swj-add" onClick={() => making ? setPick(null) : openPick({phase})}><Plus size={14} aria-hidden="true" />New job</button>
              {making && newJob(phase)}
            </div>
          </>}
        </div>;
      })}
    </div>
  </section>;
}
