"use client";
// Tonight's side work, job by job: the same three parts of the shift the team sees (Before service, by the
// time the jobs are due; During service; After close), each job once, with who has it or a blue "Give to…".
// "Give to…" opens the servers, S.A.s and runners on tonight (and anyone turned on in Team › Side work), grouped
// and in section order, with who had it a week ago; "Someone else on tonight" adds everyone else working (a host, a
// bartender) for that job tonight. "+ New job" gives a job typed by hand: just tonight, or every day (saved in Setup). On a computer everyone on tonight sits beside the jobs with how many they have; on a phone that's
// the "By person" switch. Once sent, the same board shows how far each job is: green done, blue started,
// red when an opening job is past its time.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Plus, X } from "lucide-react";
import type { OnShift, Phase, Role } from "@/lib/sidework-plan";
import { PHASE_TITLES, doorsOpenIn, isLate, ownTime, phaseNow, phaseTime } from "@/lib/sidework-times";
import type { BoardJob, TonightSidework } from "./floor-sections";

type Pick = {key: string} | {phase: Phase} | null;

export function SideworkBoard({sidework, servers, sas, runners = [], extras = [], others = [], badge, where, rank = () => 99, closerTag, nameOf, today}: {
  sidework: TonightSidework; servers: OnShift[]; sas: OnShift[]; runners?: OnShift[]; extras?: OnShift[]; others?: OnShift[];
  // rank: the person's section (99 when none), to list people down the floor.
  badge: (p: OnShift) => ReactNode; where: (p: OnShift) => string; rank?: (p: OnShift) => number; closerTag: (id: string) => ReactNode;
  nameOf: (p: {name: string}) => string; today: boolean;
}) {
  const [view, setView] = useState<"job" | "person">("job");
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
  const [openPerson, setOpenPerson] = useState<string | null>(null);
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
      {people.length ? grouped(p => personRow(p, holders.includes(p.user_id), () => void give(c, p.user_id), "checkbox", true))
        : !others.length && <p className="muted text-sm">Nobody is on the schedule for tonight yet.</p>}
      {othersBlock(id => holders.includes(id), id => void give(c, id), "checkbox", true, "Just for this job, tonight.")}
      {confirm?.key === c.key && <div className="swj-confirm" role="alert">
        <p><b data-no-translate>{short(confirm.user_id)}</b>{confirm.done ? " already finished this job. Remove it anyway?" : " already started this job. Remove it anyway?"}</p>
        <p className="swj-note">It comes off their list. History keeps it, marked removed by you.</p>
        <div className="swj-confirm-row"><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirm(null)}>Keep it</button>
          <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void remove(c)}>{busy ? "Removing…" : "Remove"}</button></div>
      </div>}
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

  const chips = (c: BoardJob) => {
    const hs = sidework.holders(c.key);
    if (!hs.length) return <span className="swj-give">Give to…</span>;
    const shown = hs.slice(0, 2);
    return <span className="swj-chips">{shown.map(h => <span key={h.user_id} className="swj-who">{person(h.user_id) && badge(person(h.user_id)!)}<span data-no-translate>{short(h.user_id)}</span></span>)}
      {hs.length > 2 && <span className="swj-who">{`+${hs.length - 2}`}</span>}</span>;
  };
  const row = (c: BoardJob) => {
    const {done, started, late} = stateOf(c);
    const open = !!pick && "key" in pick && pick.key === c.key;
    return <div key={c.key} className={`swj-job${open ? " has-pick" : ""}`}>
      {sent && <span className={`swj-state${done ? " done" : late ? " late" : started ? " started" : ""}`} aria-label={done ? "Done" : late ? "Late" : started ? "Started" : "Not started"}>{done && <Check size={12} strokeWidth={3} aria-hidden="true" />}</span>}
      <button type="button" className="swj-open" aria-haspopup="dialog" aria-expanded={open} onClick={() => open ? setPick(null) : openPick({key: c.key})}>
        <span className="min-w-0 flex-1"><b data-no-translate>{c.title}</b>{detailOf(c) && <small className={late ? "late" : ""}>{detailOf(c)}</small>}</span>
        {sent && late ? <span className="today-pill no">Late</span> : chips(c)}
      </button>
      {open && picker(c)}
    </div>;
  };

  // Everyone on tonight with how many jobs they have (and, once sent, how far they are).
  const teamList = [...everyone, ...others.filter(p => jobsOf(p.user_id).length)];
  const team = (expanded: boolean) => <div className={`swj-team${expanded ? " expanded" : ""}`}>
    {!expanded && <p className="swj-label"><span>{`On tonight · ${teamList.length}`}</span><span>Jobs</span></p>}
    {teamList.map(p => {
      const mine = jobsOf(p.user_id), isOpen = expanded || openPerson === p.user_id;
      const doneN = mine.filter(c => sidework.holders(c.key).find(h => h.user_id === p.user_id)?.done).length;
      return <div key={p.user_id} className={`swj-mate${mine.length ? "" : " none"}`}>
        <button type="button" className="swj-mate-head" aria-expanded={isOpen} onClick={() => !expanded && setOpenPerson(isOpen ? null : p.user_id)}>
          {badge(p)}<span className="min-w-0 flex-1"><b data-no-translate>{nameOf(p)}</b>{closerTag(p.user_id)}<small>{where(p)}</small></span>
          {!mine.length ? <span className="today-pill no">No jobs yet</span>
            : sent ? <span className={`today-pill ${doneN === mine.length ? "ok" : "go"}`}>{`${doneN} of ${mine.length} done`}</span>
            : <span className="swj-count">{mine.length}</span>}
        </button>
        {isOpen && mine.length > 0 && <div className="swj-mate-jobs">{PHASE_TITLES.map(([phase, title]) => {
          const list = mine.filter(c => c.phase === phase);
          return list.length ? <p key={phase}><span className="muted">{`${title}: `}</span>{list.map((c, i) => <span key={c.key}>{i > 0 && " · "}<button type="button" className="swj-inline" onClick={() => openPick({key: c.key})} data-no-translate>{c.title}</button></span>)}</p> : null;
        })}</div>}
      </div>;
    })}
  </div>;

  // The line above the jobs: what's still free before sending; the doors and the opening's progress after.
  const opening = cards.filter(c => c.phase === "opening");
  const openingDone = opening.filter(c => stateOf(c).done).length;
  const lateN = cards.filter(c => stateOf(c).late).length;
  const countdown = today ? doorsOpenIn(opens, now) : "";
  const summary = sent
    ? <div className="msw-banner"><b>{countdown || "Side work is out"}</b><span>{[opening.length ? `Opening: ${openingDone} of ${opening.length} done` : "", lateN ? `${lateN} late` : ""].filter(Boolean).join(" · ")}</span></div>
    : <div className="swj-summary">
      <p className="swj-label"><span>Side work</span>{free.length > 0 ? <span className="swj-free">{`${free.length} not given`}</span> : <span className="swj-all">All given</span>}</p>
      <div className="msw-bar"><i style={{width: `${cards.length ? Math.round((cards.length - free.length) / cards.length * 100) : 0}%`}} /></div>
      <small>{`${cards.length - free.length} of ${cards.length} given · not sent yet`}</small>
    </div>;

  return <section className="swb" aria-label="Side work">
    {pick && <div className="swj-backdrop" onClick={() => setPick(null)} aria-hidden="true" />}
    <div className="category-tabs swj-switch" role="group" aria-label="Show">
      <button type="button" aria-pressed={view === "job"} onClick={() => setView("job")}>By job</button>
      <button type="button" aria-pressed={view === "person"} onClick={() => setView("person")}>By person</button>
    </div>
    <div className={`swj-layout${view === "person" ? " by-person" : ""}`}>
      <div className="swj-groups">
        {PHASE_TITLES.map(([phase, title]) => {
          const list = cards.filter(c => c.phase === phase);
          const isNow = sent && current === phase && list.some(c => !stateOf(c).done);
          const making = !!pick && "phase" in pick && pick.phase === phase;
          return <div key={phase} className={`swj-group${isNow ? " now" : ""}`}>
            <p className="swj-head"><b>{isNow ? `${title} · now` : title}</b><span>{phaseTime(phase, opens)}</span></p>
            {list.length ? list.map(row) : <p className="muted text-xs swj-empty">No jobs for this part yet.</p>}
            <div className={`swj-new${making ? " has-pick" : ""}`}>
              <button type="button" className="swj-add" onClick={() => making ? setPick(null) : openPick({phase})}><Plus size={14} aria-hidden="true" />New job</button>
              {making && newJob(phase)}
            </div>
          </div>;
        })}
      </div>
      <aside className="swj-side">
        {summary}
        {team(false)}
      </aside>
      <div className="swj-people">{summary}{team(true)}</div>
    </div>
  </section>;
}
