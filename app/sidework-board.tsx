"use client";
// Tonight's side work, person by person (Dec 2026, mockups night-approve and night-look). HEAT has already filled it in: a
// line for everyone on tonight with what they do before service, during it and after close, and their section's colour
// down the side. The box above (app/night-box.tsx) approves and posts it; until then the team sees nothing.
//
// Tap a job to change it: a check marks the ones somebody has, and two people can share one. A job everybody in a role
// has is said once, beside the role. An empty part of the shift has a small +. Jobs nobody has are listed above the
// table; tap one to give it. Before and After are jobs to finish, so once posted each shows how far it is. During is a
// reminder for the whole shift: it never has a check, isn't late and isn't counted.
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check, Plus, X } from "lucide-react";
import { positionKey, type OnShift, type Phase } from "@/lib/sidework-plan";
import { PHASE_TITLES, isLate, ownTime, phaseTime } from "@/lib/sidework-times";
import type { BoardJob, TonightSidework } from "./floor-sections";

// What's open: a person's part of the shift (key: the job being changed, none to give one more), or a free job.
type Pick = {user: string; phase: Phase; key?: string; making?: boolean} | {job: string} | {all: string; group: string} | null;
type Group = {title: string; note?: string; list: OnShift[]};
// On a phone, beside each job.
const LABELS: Record<Phase, string> = {opening: "Before", during: "During", closing: "After"};
const HEADS: Record<Phase, string> = {opening: "Before service", during: "During service", closing: "After close"};
const NOTES: Record<Phase, string> = {opening: "", during: "all shift", closing: "before going home"};
const EVERYBODY: Record<Phase, string> = {opening: "Everybody, before:", during: "Everybody, during:", closing: "Everybody, after close:"};

export function SideworkBoard({sidework, servers, sas, runners = [], groups = [], extras = [], others = [], badge, bar, where, rank = () => 99, closes, tag, nameOf, today, onOpenSetup}: {
  sidework: TonightSidework; servers: OnShift[]; sas: OnShift[]; runners?: OnShift[]; groups?: Group[]; extras?: OnShift[]; others?: OnShift[];
  // bar: the colour of the person's section (a gradient for more than one, "" for none). rank: their section (99 when
  // none), to list people down the floor. tag: a new hire's training tag.
  badge: (p: OnShift) => ReactNode; bar: (p: OnShift) => string; where: (p: OnShift) => string; rank?: (p: OnShift) => number;
  closes: (id: string) => boolean; tag: (id: string) => ReactNode;
  nameOf: (p: {name: string}) => string; today: boolean; onOpenSetup?: () => void;
}) {
  const [pick, setPick] = useState<Pick>(null);
  const [newName, setNewName] = useState("");
  // New job: kept in Setup every day (with who it's for), or just tonight.
  const [everyDay, setEveryDay] = useState(false);
  const [newWho, setNewWho] = useState<string[]>([]);
  // "Clear all jobs" was tapped on a night that's already posted.
  const [clearing, setClearing] = useState(false);
  // "Someone else on tonight" opened.
  const [showOthers, setShowOthers] = useState(false);
  const [problem, setProblem] = useState("");
  // Someone already started or finished this job: taking it off asks first (082).
  const [confirm, setConfirm] = useState<{key: string; user: string; done: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!pick && !clearing) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setPick(null); setClearing(false); } };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick, clearing]);

  const all = [...servers, ...sas, ...runners, ...groups.flatMap(g => g.list), ...extras, ...others];
  const person = (id: string) => all.find(p => p.user_id === id);
  const short = (id: string) => nameOf(person(id) ?? {name: ""}).split(" ")[0];
  const {cards, opens, sent} = sidework;
  const holds = (c: BoardJob, id: string) => sidework.holders(c.key).find(h => h.user_id === id);
  const mine = (id: string, phase: Phase) => cards.filter(c => c.phase === phase && holds(c, id));
  const titleOf = (phase: Phase) => PHASE_TITLES.find(([p]) => p === phase)![1];
  const free = cards.filter(c => !sidework.holders(c.key).length);
  const started = (c: BoardJob, id: string) => { const h = holds(c, id); return sent && c.phase !== "during" && !!h && (h.done || h.stepsDone > 0); };

  const open = (next: Pick) => { setProblem(""); setConfirm(null); setNewName(""); setEveryDay(false);
    if (next && "user" in next) setNewWho([servers.some(p => p.user_id === next.user) ? "server" : sas.some(p => p.user_id === next.user) ? "sa" : positionKey(person(next.user)?.shift_position ?? "")].filter(k => sidework.whoOptions.some(o => o.key === k)));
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
    const said = await sidework.addJob(newName, phase, user, everyDay ? {who: newWho} : undefined);
    if (said) setProblem(said); else setPick(null);
  });

  const head = (title: ReactNode, sub: string[]) => <div className="swj-pick-head">{title}
    <span className="muted">{sub.filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
    <button type="button" className="swj-x" aria-label="Close" onClick={() => { setPick(null); setClearing(false); }}><X size={16} aria-hidden="true" /></button></div>;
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
    // Jobs for their position first, then the rest; jobs nobody has come before the others.
    const fits = (c: BoardJob) => c.takers.includes(user);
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
        {everyDay && <><p className="swj-sub">For</p>
          <div className="word-chips swj-when" role="group" aria-label="For">
            {sidework.whoOptions.map(o => <button key={o.key} type="button" className="word-chip" aria-pressed={newWho.includes(o.key)} onClick={() => { setProblem(""); setNewWho(w => w.includes(o.key) ? w.filter(k => k !== o.key) : sidework.whoOptions.map(x => x.key).filter(k => k === o.key || w.includes(k))); }}>{o.label}</button>)}
          </div></>}
        {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
        <button type="submit" className="btn swj-done" disabled={busy || !newName.trim() || (everyDay && !newWho.length)}>{`Add and give to ${short(user)}`}</button>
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
  const people: Group[] = [{title: "Servers", list: servers}, {title: "S.A.s", list: sas}, {title: "Runners", note: runners.some(p => cards.some(c => !c.oneOff && c.takers.includes(p.user_id))) ? undefined : "only if you give them something", list: runners}, ...groups, {title: "Also on side work", list: extras}].filter(g => g.list.length);
  const freePicker = (c: BoardJob) => {
    const before = sidework.lastWeek(c.key).filter(person).map(short);
    return <div className="swj-pick" role="dialog" aria-label={`Give ${c.title} to`}>
      {head(<b data-no-translate>{c.title}</b>, [titleOf(c.phase), phaseTime(c.phase, opens)])}
      {before.length > 0 && <p className="swj-sug">{`Last week: ${before.join(", ")}`}</p>}
      {/* Whoever the job is for comes first. */}
      {[...people].sort((a, b) => Number(b.list.some(p => c.takers.includes(p.user_id))) - Number(a.list.some(p => c.takers.includes(p.user_id)))).map(g => <div key={g.title}><p className="swj-role">{g.title}</p>{byFloor(g.list).map(p => { const n = mine(p.user_id, c.phase);
        return <button key={p.user_id} type="button" className="swj-person" disabled={busy} onClick={() => void choose(p.user_id, c)}>
          <span className="swj-badge">{badge(p)}</span><span className="min-w-0 flex-1"><b data-no-translate>{nameOf(p)}</b>
            <small>{n.length ? <span data-no-translate>{n.map(x => x.title).join(", ")}</span> : <span className="sn-nobody">Nothing yet</span>}</small></span>
          <Plus size={16} className="muted" aria-hidden="true" /></button>; })}</div>)}
    </div>;
  };

  // A job everybody in a role has: who has it, and a tap to take someone off or put them back.
  const allPicker = (c: BoardJob, g: Group) => <div className="swj-pick" role="dialog" aria-label={`Who has ${c.title}`}>
    {head(<b data-no-translate>{c.title}</b>, [titleOf(c.phase), phaseTime(c.phase, opens)])}
    {confirm?.key === c.key && confirmBox(c, confirm.user)}
    <p className="swj-note">Everybody has this job. Tap someone to take them off.</p>
    {byFloor(g.list).map(p => { const h = holds(c, p.user_id);
      return <button key={p.user_id} type="button" className="swj-person sn-option" aria-pressed={!!h} disabled={busy} onClick={() => void run(async () => {
        if (started(c, p.user_id)) setConfirm({key: c.key, user: p.user_id, done: !!h?.done}); else await sidework.toggle(c, p.user_id);
      })}>
        <span className={`sn-mark${h ? " on" : " off"}`} aria-hidden="true">{h && <Check size={13} strokeWidth={3} />}</span>
        <span className="min-w-0 flex-1"><b data-no-translate>{nameOf(p)}</b>{sent && h && c.phase !== "during" && <small>{h.done ? "Done" : h.stepsDone ? c.steps ? `${h.stepsDone} of ${c.steps} steps` : "Started" : "Not started"}</small>}</span>
      </button>; })}
  </div>;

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
  // The jobs everybody in a group has, said once beside the group's name.
  const sharedBy = (g: Group) => g.list.length < 2 ? [] : cards.filter(c => g.list.every(p => holds(c, p.user_id)));
  const line = (p: OnShift, shared: BoardJob[]) => { const place = where(p), color = bar(p);
    return <div key={p.user_id} className={`sn-row${color ? " sn-bar" : ""}`} role="row" style={color ? {"--sn-bar": color} as CSSProperties : undefined}>
    <div className="sn-who" role="rowheader">
      <span className="min-w-0"><b data-no-translate>{nameOf(p)}</b>{tag(p.user_id)}
        {(place || closes(p.user_id)) && <small>{place && <span>{place}</span>}{place && closes(p.user_id) && " · "}{closes(p.user_id) && <span>Closes</span>}</small>}</span>
    </div>
    {PHASE_TITLES.map(([phase, title]) => { const list = mine(p.user_id, phase).filter(c => !shared.includes(c));
      const isOpen = !!pick && "user" in pick && pick.user === p.user_id && pick.phase === phase;
      return <div key={phase} className="sn-cell" role="cell">
        <span className="sn-lab" aria-hidden="true">{LABELS[phase]}</span>
        <div className="sn-jobs">{list.map(c => jobButton(c, p))}
          {!list.length && (sidework.upcoming ? <button type="button" className="sn-plus" aria-haspopup="dialog" aria-label={`Give ${short(p.user_id)} a job: ${title}`} onClick={() => open({user: p.user_id, phase})}><Plus size={14} aria-hidden="true" /></button>
            : <span className="muted">-</span>)}</div>
        {isOpen && jobPicker(p.user_id, phase, pick.key, pick.making)}
      </div>; })}
  </div>; };
  const group = (g: Group) => { const shared = sharedBy(g);
    return <div key={g.title} role="rowgroup" className="sn-group">
      <div className="sn-role"><b>{g.title}</b>{g.note && <span>{g.note}</span>}
        {shared.map(c => { const isOpen = !!pick && "all" in pick && pick.all === c.key && pick.group === g.title;
          const ready = g.list.filter(p => holds(c, p.user_id)?.done).length, reminder = c.phase === "during";
          const late = sent && !reminder && isLate(c.phase, ready === g.list.length, opens, now, today, c.dueBy);
          return <Fragment key={c.key}><button type="button" className="sn-all" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => open(isOpen ? null : {all: c.key, group: g.title})}>
            <span>{EVERYBODY[c.phase]}</span>{" "}<b data-no-translate>{c.title}</b>{sent && !reminder && <small className={late ? "late" : ""}>{`${ready} of ${g.list.length} done`}</small>}</button></Fragment>; })}
        {pick && "all" in pick && pick.group === g.title && cards.filter(c => c.key === pick.all).map(c => <Fragment key={c.key}>{allPicker(c, g)}</Fragment>)}
      </div>
      {byFloor(g.list).map(p => line(p, shared))}
    </div>; };

  const freeChip = (c: BoardJob, part: boolean) => { const isOpen = !!pick && "job" in pick && pick.job === c.key;
    return <Fragment key={c.key}><button type="button" className="fs-chip" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => open(isOpen ? null : {job: c.key})}>
      <span data-no-translate>{c.title}</span>{part && <small>{titleOf(c.phase)}</small>}</button>{isOpen && freePicker(c)}</Fragment>; };
  // Already posted: the team has these jobs, so it asks first. What somebody started stays with them.
  const begun = cards.filter(c => sidework.holders(c.key).some(h => h.done || h.stepsDone > 0)).length;
  const clearBox = <div className="swj-pick" role="dialog" aria-label="Clear all jobs">
    {head(<b>Clear all jobs?</b>, [])}
    <p className="swj-note">The team already has them. They come off everybody’s phone and you give them out again.</p>
    {begun > 0 && <p className="swj-note">{begun === 1 ? "1 job somebody already started stays with them." : `${begun} jobs somebody already started stay with them.`}</p>}
    <div className="sn-foot"><button type="button" className="btn secondary" disabled={busy} onClick={() => setClearing(false)}>Keep them</button>
      <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void run(async () => { if (await sidework.clearAll()) setClearing(false); })}>{busy ? "Clearing…" : "Yes, clear all"}</button></div>
  </div>;
  const noJobs = !cards.length;
  const alsoOn = others.filter(p => showOthers || cards.some(c => holds(c, p.user_id)));
  return <section className="swb swk sn" aria-label="Side work">
    {(pick || clearing) && <div className="swj-backdrop" onClick={() => { setPick(null); setClearing(false); }} aria-hidden="true" />}
    {noJobs ? <div className="swb-card"><p className="muted text-sm">There are no jobs in Setup yet. Write them once and HEAT hands them out every day.</p>
      {onOpenSetup && <div><button type="button" className="btn secondary" onClick={onOpenSetup}>Open Setup</button></div>}</div> : <>
      {free.length > 0 && sidework.upcoming && <div className="swb-card sn-free">
        <div className="sn-free-head"><p className="section-chip">Not taken yet</p><span className="muted text-xs">Tap one to give it to somebody</span></div>
          {/* Many at once (after Clear all jobs): split by part of the shift, so each chip only needs its name. */}
          {free.length > 8 ? <div className="sn-free-parts">{PHASE_TITLES.map(([phase]) => ({phase, list: free.filter(c => c.phase === phase)})).filter(p => p.list.length).map(p => <div key={p.phase}>
            <p className="sn-free-part"><b>{HEADS[p.phase]}</b><span data-no-translate>{p.list.length}</span></p><div className="sn-free-list">{p.list.map(c => freeChip(c, false))}</div></div>)}</div>
            : <div className="sn-free-list">{free.map(c => freeChip(c, true))}</div>}
      </div>}
      <div className="swb-card sn-table" role="table" aria-label="Side work by person">
        <div className="sn-row sn-head" role="row"><span role="columnheader" aria-label="Who" className="sn-clear">
          {sidework.upcoming && cards.some(c => sidework.holders(c.key).length) && <button type="button" className="btn secondary" aria-haspopup={sent ? "dialog" : undefined} disabled={busy} onClick={() => sent ? setClearing(c => !c) : void run(async () => { await sidework.clearAll(); })}>Clear all jobs</button>}
          {clearing && clearBox}</span>
          {PHASE_TITLES.map(([phase]) => <span key={phase} role="columnheader"><b>{HEADS[phase]}</b><small>{phase === "opening" ? phaseTime(phase, opens) : NOTES[phase]}</small></span>)}</div>
        {[...people, ...(alsoOn.length ? [{title: "Also on tonight", list: alsoOn}] : [])].map(group)}
        {others.length > alsoOn.length && sidework.upcoming && <button type="button" className="swj-more" onClick={() => setShowOthers(true)}><Plus size={14} aria-hidden="true" /><span>Someone else on tonight</span><span className="swj-more-n">{others.length - alsoOn.length}</span></button>}
      </div>
    </>}
  </section>;
}
