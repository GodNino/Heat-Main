"use client";
// Tonight's side work, person by person (Dec 2026, mockup night-approve). HEAT has already filled it in: a line for
// everyone on tonight with what they do before service, during it and after close. At the top, one button: Approve
// and post. Until then the team sees nothing.
//
// Tap a job to change it: a check marks the ones somebody has, and two people can share one. Runners start empty: "Give a job"
// is there if the manager wants. Jobs nobody has are listed above the table; tap one to give it. Before and After
// are jobs to finish, so once posted each shows how far it is. During is a reminder for the whole shift: it never
// has a check, isn't late and isn't counted.
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Check, Plus, X } from "lucide-react";
import type { OnShift, Phase, Role } from "@/lib/sidework-plan";
import { PHASE_TITLES, doorsOpenIn, isLate, ownTime, phaseTime } from "@/lib/sidework-times";
import type { BoardJob, TonightSidework } from "./floor-sections";
import { Notice } from "./ui";

// What's open: a person's part of the shift (key: the job being changed, none to give one more), or a free job.
type Pick = {user: string; phase: Phase; key?: string; making?: boolean} | {job: string} | null;
type Group = {title: string; note?: string; list: OnShift[]};
// On a phone, beside each job.
const LABELS: Record<Phase, string> = {opening: "Before", during: "During", closing: "Closing"};
const NOTES: Record<Phase, string> = {opening: "", during: "Reminder, all shift", closing: "Before going home"};

export function SideworkBoard({sidework, servers, sas, runners = [], extras = [], others = [], badge, where, rank = () => 99, closerTag, nameOf, today, sections = 0, sending = false, onApprove, onOpenSetup}: {
  sidework: TonightSidework; servers: OnShift[]; sas: OnShift[]; runners?: OnShift[]; extras?: OnShift[]; others?: OnShift[];
  // rank: the person's section (99 when none), to list people down the floor.
  badge: (p: OnShift) => ReactNode; where: (p: OnShift) => string; rank?: (p: OnShift) => number; closerTag: (id: string) => ReactNode;
  nameOf: (p: {name: string}) => string; today: boolean;
  // Sections drawn but not sent yet: approving sends them too.
  sections?: number; sending?: boolean; onApprove: () => void; onOpenSetup?: () => void;
}) {
  const [pick, setPick] = useState<Pick>(null);
  const [newName, setNewName] = useState("");
  // New job: kept in Setup every day (with who it's for), or just tonight.
  const [everyDay, setEveryDay] = useState(false);
  const [newRole, setNewRole] = useState<Role>("server");
  // "Someone else on tonight" opened.
  const [showOthers, setShowOthers] = useState(false);
  const [problem, setProblem] = useState("");
  // Someone already started or finished this job: taking it off asks first (082).
  const [confirm, setConfirm] = useState<{key: string; user: string; done: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick]);

  const all = [...servers, ...sas, ...runners, ...extras, ...others];
  const person = (id: string) => all.find(p => p.user_id === id);
  const short = (id: string) => nameOf(person(id) ?? {name: ""}).split(" ")[0];
  const {cards, opens, sent} = sidework;
  const holds = (c: BoardJob, id: string) => sidework.holders(c.key).find(h => h.user_id === id);
  const mine = (id: string, phase: Phase) => cards.filter(c => c.phase === phase && holds(c, id));
  const titleOf = (phase: Phase) => PHASE_TITLES.find(([p]) => p === phase)![1];
  const free = cards.filter(c => !sidework.holders(c.key).length);
  const started = (c: BoardJob, id: string) => { const h = holds(c, id); return sent && c.phase !== "during" && !!h && (h.done || h.stepsDone > 0); };

  const open = (next: Pick) => { setProblem(""); setConfirm(null); setNewName(""); setEveryDay(false); setSaved("");
    if (next && "user" in next) setNewRole(servers.some(p => p.user_id === next.user) ? "server" : "sa");
    setPick(next); };
  const run = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setProblem(""); try { await work(); } finally { setBusy(false); } };

  // Give `next` to this person, in place of `from` when changing a job. People can share a job, so whoever already
  // has it keeps it (Gaby, Dec 29); if nobody is left with the old one, it goes to Not taken yet.
  const choose = (user: string, next: BoardJob, from?: BoardJob) => run(async () => {
    await sidework.toggle(next, user);
    if (from) await sidework.toggle(from, user);
    setPick(null);
  });
  const takeOff = (c: BoardJob, user: string, sure = false) => run(async () => {
    const h = holds(c, user);
    if (started(c, user) && !sure) { setConfirm({key: c.key, user, done: !!h?.done}); return; }
    await sidework.toggle(c, user, sure);
    setConfirm(null); setPick(null);
  });
  const addNew = (user: string, phase: Phase) => run(async () => {
    if (!newName.trim()) return;
    const said = await sidework.addJob(newName, phase, user, everyDay ? {role: newRole} : undefined);
    if (said) setProblem(said); else setPick(null);
  });

  const head = (title: ReactNode, sub: string[]) => <div className="swj-pick-head">{title}
    <span className="muted">{sub.filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
    <button type="button" className="swj-x" aria-label="Close" onClick={() => setPick(null)}><X size={16} aria-hidden="true" /></button></div>;
  const confirmBox = (c: BoardJob, user: string) => confirm?.key === c.key && confirm.user === user && <div className="swj-confirm" role="alert">
    <p><b data-no-translate>{short(user)}</b>{confirm.done ? " already finished this job. Remove it anyway?" : " already started this job. Remove it anyway?"}</p>
    <p className="swj-note">It comes off their list. History keeps it, marked removed by you.</p>
    <div className="swj-confirm-row"><button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirm(null)}>Keep it</button>
      <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void takeOff(c, user, true)}>{busy ? "Removing…" : "Remove"}</button></div>
  </div>;

  // One person, one part of the shift: change this job, or give one more.
  const jobPicker = (user: string, phase: Phase, key?: string, making?: boolean) => {
    const from = key ? cards.find(c => c.key === key) : undefined;
    const locked = !!from && started(from, user);
    const swapping = from && !locked ? from : undefined;
    const p = person(user);
    // Jobs for their role first, then the rest; jobs nobody has come before the others.
    const role = servers.some(x => x.user_id === user) ? "server" : sas.some(x => x.user_id === user) ? "sa" : null;
    const fits = (c: BoardJob) => !role || c.who === "both" || c.who === role;
    const list = cards.filter(c => c.phase === phase).sort((a, b) => Number(fits(b)) - Number(fits(a)));
    const untaken = list.filter(c => !sidework.holders(c.key).length), taken = list.filter(c => sidework.holders(c.key).length);
    // A check says somebody already has the job, and who. It can be given again: they share it.
    const choice = (c: BoardJob) => { const has = sidework.holders(c.key).map(h => h.user_id), own = has.includes(user);
      return <button key={c.key} type="button" className="swj-person sn-option" aria-pressed={own} disabled={busy || own} onClick={() => void choose(user, c, swapping)}>
        <span className={`sn-mark${has.length ? " on" : ""}`} aria-hidden="true">{has.length > 0 && <Check size={13} strokeWidth={3} />}</span>
        <span className="min-w-0 flex-1"><b data-no-translate>{c.title}</b>
          <small>{has.length ? <span data-no-translate>{has.map(short).join(", ")}</span> : <span className="sn-nobody">Nobody has it</span>}</small></span>
      </button>; };
    const name = <b data-no-translate>{from ? from.title : p ? nameOf(p) : ""}</b>;
    return <div className="swj-pick" role="dialog" aria-label={from ? `Change ${from.title}` : `Give ${short(user)} a job`}>
      {head(name, [...(from ? [short(user)] : []), titleOf(phase)])}
      {making ? <form onSubmit={e => { e.preventDefault(); void addNew(user, phase); }}>
        <input value={newName} maxLength={80} autoFocus placeholder="Job name" aria-label="Job name" disabled={busy} onChange={e => { setNewName(e.target.value); setProblem(""); }} />
        <div className="category-tabs swj-when" role="group" aria-label="How long">
          <button type="button" aria-pressed={!everyDay} onClick={() => setEveryDay(false)}>Just tonight</button>
          <button type="button" aria-pressed={everyDay} onClick={() => setEveryDay(true)}>Every day</button>
        </div>
        <p className="swj-note">{everyDay ? `Saved in Setup under ${titleOf(phase)}. It comes back every night.` : "Tonight only. It isn’t saved in Setup."}</p>
        {everyDay && phase !== "during" && <><p className="swj-sub">For</p>
          <div className="category-tabs swj-when" role="group" aria-label="For">
            <button type="button" aria-pressed={newRole === "server"} onClick={() => setNewRole("server")}>Servers</button>
            <button type="button" aria-pressed={newRole === "sa"} onClick={() => setNewRole("sa")}>S.A.s</button>
          </div></>}
        {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
        <button type="submit" className="btn swj-done" disabled={busy || !newName.trim()}>{`Add and give to ${short(user)}`}</button>
      </form> : <>
        {from && confirmBox(from, user)}
        <p className="swj-note">{swapping ? "Tap a job to change it. Two people can share one." : "Tap a job to give it. Two people can share one."}</p>
        {untaken.length > 0 && <><p className="swj-sub">Not taken yet</p>{untaken.map(choice)}</>}
        {taken.length > 0 && <><p className="swj-sub">Already taken</p>{taken.map(choice)}</>}
        <button type="button" className="swj-more" onClick={() => setPick({user, phase, key, making: true})}><Plus size={14} aria-hidden="true" /><span>New job</span></button>
        {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
        {from && <div className="sn-foot">
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void takeOff(from, user)}>Take it off</button>
          {!locked && <button type="button" className="btn secondary" disabled={busy} onClick={() => open({user, phase})}>Give one more</button>}
        </div>}
      </>}
    </div>;
  };
  // A job nobody has: who gets it.
  const byFloor = (list: OnShift[]) => [...list].sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)));
  const people: Group[] = [{title: "Servers", list: servers}, {title: "S.A.s", list: sas}, {title: "Runners", note: "only if you give them something", list: runners}, {title: "Also on side work", list: extras}].filter(g => g.list.length);
  const freePicker = (c: BoardJob) => {
    const before = sidework.lastWeek(c.key).filter(person).map(short);
    return <div className="swj-pick" role="dialog" aria-label={`Give ${c.title} to`}>
      {head(<b data-no-translate>{c.title}</b>, [titleOf(c.phase), phaseTime(c.phase, opens)])}
      {before.length > 0 && <p className="swj-sug">{`Last week: ${before.join(", ")}`}</p>}
      {people.map(g => <div key={g.title}><p className="swj-role">{g.title}</p>{byFloor(g.list).map(p => { const n = mine(p.user_id, c.phase);
        return <button key={p.user_id} type="button" className="swj-person" disabled={busy} onClick={() => void choose(p.user_id, c)}>
          <span className="swj-badge">{badge(p)}</span><span className="min-w-0 flex-1"><b data-no-translate>{nameOf(p)}</b>
            <small>{n.length ? <span data-no-translate>{n.map(x => x.title).join(", ")}</span> : <span className="sn-nobody">Nothing yet</span>}</small></span>
          <Plus size={16} className="muted" aria-hidden="true" /></button>; })}</div>)}
    </div>;
  };

  // A job in someone's cell: its name, and once posted how far it is. A reminder only has its name.
  const jobButton = (c: BoardJob, p: OnShift) => {
    const h = holds(c, p.user_id), reminder = c.phase === "during";
    const done = !!h?.done, late = sent && !reminder && isLate(c.phase, done, opens, now, today, c.dueBy);
    const detail = [c.oneOff ? "Just tonight" : "", sent && !reminder ? late ? "Late" : done ? "" : h?.stepsDone ? (c.steps ? `${h.stepsDone} of ${c.steps} steps` : "Started") : "" : "", done ? "" : ownTime(c.phase, opens, c.dueBy)].filter(Boolean);
    const isOpen = !!pick && "user" in pick && pick.user === p.user_id && pick.phase === c.phase && pick.key === c.key;
    const mates = reminder ? [] : sidework.holders(c.key).map(x => x.user_id).filter(id => id !== p.user_id).map(short);
    return <button key={c.key} type="button" className="sn-job" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => open(isOpen ? null : {user: p.user_id, phase: c.phase, key: c.key})}>
      {sent && !reminder && <span className={`swj-state${done ? " done" : late ? " late" : h?.stepsDone ? " started" : ""}`} aria-label={done ? "Done" : late ? "Late" : h?.stepsDone ? "Started" : "Not started"}>{done && <Check size={12} strokeWidth={3} aria-hidden="true" />}</span>}
      <span className="min-w-0"><span className="sn-title" data-no-translate>{c.title}</span>
        {detail.length > 0 && <small className={late ? "late" : ""}>{detail.map((d, i) => <span key={d}>{i > 0 && " · "}<span>{d}</span></span>)}</small>}
        {mates.length > 0 && <small><span>Shared with</span>{" "}<span data-no-translate>{mates.join(", ")}</span></small>}</span>
    </button>;
  };
  const line = (p: OnShift) => <div key={p.user_id} className="sn-row" role="row">
    <div className="sn-who" role="rowheader">
      <span className="sn-badge">{badge(p) ?? <span className="swk-init" aria-hidden="true">{nameOf(p).slice(0, 1)}</span>}</span>
      <span className="min-w-0"><b data-no-translate>{nameOf(p)}</b>{closerTag(p.user_id)}{where(p) && <small>{where(p)}</small>}</span>
    </div>
    {PHASE_TITLES.map(([phase, title]) => { const list = mine(p.user_id, phase);
      const isOpen = !!pick && "user" in pick && pick.user === p.user_id && pick.phase === phase;
      return <div key={phase} className="sn-cell" role="cell">
        <span className="sn-lab" aria-hidden="true">{LABELS[phase]}</span>
        <div className="sn-jobs">{list.map(c => jobButton(c, p))}
          {!list.length && (sidework.upcoming ? <button type="button" className="sn-give" aria-haspopup="dialog" aria-label={`Give ${short(p.user_id)} a job: ${title}`} onClick={() => open({user: p.user_id, phase})}><Plus size={12} aria-hidden="true" /><span>Give a job</span></button>
            : <span className="muted">-</span>)}</div>
        {isOpen && jobPicker(p.user_id, phase, pick.key, pick.making)}
      </div>; })}
  </div>;

  // The box at the top. Not posted: Approve and post. Posted: how it's going.
  const finish = cards.filter(c => c.phase !== "during" && sidework.holders(c.key).length);
  const isDone = (c: BoardJob) => sidework.holders(c.key).every(h => h.done);
  const tally = (phase: Phase) => { const list = finish.filter(c => c.phase === phase); return {n: list.length, done: list.filter(isDone).length}; };
  const before = tally("opening"), after = tally("closing");
  const lateN = sent ? finish.filter(c => isLate(c.phase, isDone(c), opens, now, today, c.dueBy)).length : 0;
  const canTake = (c: BoardJob) => c.who === "both" ? servers.length + sas.length > 0 : c.who === "sa" ? sas.length > 0 : servers.length > 0;
  const handable = free.filter(c => !c.oneOff && canTake(c)).length;
  const handOut = () => run(async () => { const n = new Set((await sidework.handOut()).map(g => g.key)).size; if (n) setSaved(`${n} ${n === 1 ? "job" : "jobs"} handed out.`); });
  const status = <div className={`swb-card swk-status sn-status${sidework.waiting ? " sn-ready" : ""}`}>
    <div className="swk-status-row">
      <div className="min-w-0">
        <b>{sent ? (today && doorsOpenIn(opens, now)) || "Side work is posted" : sidework.waiting ? today ? "Tonight’s side work is ready" : "The side work is ready" : sidework.upcoming ? "No side work yet" : "No side work was posted"}</b>
        {sent ? <p>{[...(before.n ? [`Before: ${before.done} of ${before.n} done`] : []), ...(after.n ? [`After: ${after.done} of ${after.n} done`] : [])].map((t, i) => <span key={t}>{i > 0 && " · "}<span>{t}</span></span>)}
            {lateN > 0 && <span className="swk-bad">{" · "}<span>{`${lateN} late`}</span></span>}</p>
          : sidework.waiting && <p><span>The team doesn’t see it until you approve.</span>{sections > 0 && <>{" "}<span>It sends your sections too.</span></>}</p>}
        {sidework.upcoming && free.length > 0 && <p className="swk-bad">{free.length === 1 ? "1 job isn’t taken yet" : `${free.length} jobs aren’t taken yet`}</p>}
      </div>
      <div className="swk-actions">
        {sidework.changed && <button type="button" className="btn secondary" disabled={busy || sending} onClick={() => { setPick(null); sidework.startOver(); }}>Start over</button>}
        {(sidework.changed || sent) && handable > 0 && sidework.upcoming && <button type="button" className="btn secondary" disabled={busy || sending} onClick={() => void handOut()}>{`Hand out ${handable} ${handable === 1 ? "job" : "jobs"}`}</button>}
        {sidework.waiting && <button type="button" className="btn" disabled={busy || sending} onClick={onApprove}>{sending ? "Posting…" : "Approve and post"}</button>}
      </div>
    </div>
  </div>;

  const noJobs = !cards.length;
  // A role with nothing after close (or before) in Setup can't be given any: say so where it shows.
  const missing = noJobs ? [] : ([["server", "Servers", servers], ["sa", "S.A.s", sas]] as [Role, string, OnShift[]][]).filter(([, , list]) => list.length)
    .flatMap(([role, title]) => (["opening", "closing"] as Phase[]).filter(phase => !cards.some(c => c.phase === phase && !c.oneOff && (c.who === role || c.who === "both")))
      .map(phase => `${title} have no ${phase === "opening" ? "before service" : "closing"} jobs in Setup yet.`));
  const alsoOn = others.filter(p => showOthers || cards.some(c => holds(c, p.user_id)));
  return <section className="swb swk sn" aria-label="Side work">
    {pick && <div className="swj-backdrop" onClick={() => setPick(null)} aria-hidden="true" />}
    <Notice text={saved} />
    {status}
    {noJobs ? <div className="swb-card"><p className="muted text-sm">There are no jobs in Setup yet. Write them once and HEAT hands them out every day.</p>
      {onOpenSetup && <div><button type="button" className="btn secondary" onClick={onOpenSetup}>Open Setup</button></div>}</div> : <>
      {(missing.length > 0 || (free.length > 0 && sidework.upcoming)) && <div className="swb-card sn-free">
        {missing.map(m => <p key={m} className="sn-missing"><span>{m}</span>{onOpenSetup && <button type="button" className="btn secondary" onClick={onOpenSetup}>Add them</button>}</p>)}
        {free.length > 0 && sidework.upcoming && <><div className="sn-free-head"><p className="section-chip">Not taken yet</p><span className="muted text-xs">Tap one to give it to somebody</span></div>
          <div className="sn-free-list">{free.map(c => { const isOpen = !!pick && "job" in pick && pick.job === c.key;
            return <Fragment key={c.key}><button type="button" className="fs-chip" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => open(isOpen ? null : {job: c.key})}>
              <span data-no-translate>{c.title}</span><small>{titleOf(c.phase)}</small></button>{isOpen && freePicker(c)}</Fragment>; })}</div></>}
      </div>}
      <div className="swb-card sn-table" role="table" aria-label="Side work by person">
        <div className="sn-row sn-head" role="row"><span role="columnheader">Who</span>
          {PHASE_TITLES.map(([phase, title]) => <span key={phase} role="columnheader"><b>{title}</b><small>{phase === "opening" ? phaseTime(phase, opens) : NOTES[phase]}</small></span>)}</div>
        {[...people, ...(alsoOn.length ? [{title: "Also on tonight", list: alsoOn}] : [])].map((g: Group) => <div key={g.title} role="rowgroup" className="sn-group">
          <p className="sn-role"><b>{g.title}</b>{g.note && <span>{g.note}</span>}</p>
          {byFloor(g.list).map(line)}
        </div>)}
        {others.length > alsoOn.length && sidework.upcoming && <button type="button" className="swj-more" onClick={() => setShowOthers(true)}><Plus size={14} aria-hidden="true" /><span>Someone else on tonight</span><span className="swj-more-n">{others.length - alsoOn.length}</span></button>}
      </div>
    </>}
  </section>;
}
