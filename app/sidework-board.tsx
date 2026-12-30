"use client";
// Tonight's side work, person by person (Dec 2026, mockups night-look and sidework-empty). Every night starts empty: a line
// for everyone on tonight, their section's colour down the side, and a + for each part of the shift. The manager gives the
// jobs, or asks HEAT to (Fill in for me, app/night-box.tsx). Until it's approved and posted the team sees nothing.
//
// Tapping + or a job opens the list for that person and part of the shift: every tap gives a job, and the list stays open.
// Tapping one they already have asks at the right of it before taking it off. Two people can share a job. A job everybody
// in a role has is said once, beside the role. Before and After are jobs to finish, so once posted each shows how far it
// is. During is a reminder for the whole shift: it never has a check, isn't late and isn't counted.
import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Check, MessageSquare, Plus, Trash2, X } from "lucide-react";
import { positionKey, type OnShift, type Phase } from "@/lib/sidework-plan";
import { PHASE_TITLES, isLate, ownTime, phaseTime } from "@/lib/sidework-times";
import type { BoardJob, TonightSidework } from "./floor-sections";

// What's open: a person's part of the shift (making: writing a new job), or a job everybody in a group has.
type Pick = {user: string; phase: Phase; making?: boolean} | {all: string; group: string} | null;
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
  // The job being taken off, with its buttons at the right.
  const [removing, setRemoving] = useState("");
  // "Someone else on tonight" opened.
  const [showOthers, setShowOthers] = useState(false);
  const [problem, setProblem] = useState("");
  // Someone already started or finished this job: taking it off asks first (082).
  const [confirm, setConfirm] = useState<{key: string; user: string; done: boolean} | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!pick) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPick(null); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [pick]);

  const all = [...servers, ...sas, ...runners, ...groups.flatMap(g => g.list), ...extras, ...others];
  const person = (id: string) => all.find(p => p.user_id === id);
  const short = (id: string) => nameOf(person(id) ?? {name: ""}).split(" ")[0];
  const {cards, opens, sent} = sidework;
  const holds = (c: BoardJob, id: string) => sidework.holders(c.key).find(h => h.user_id === id);
  const mine = (id: string, phase: Phase) => cards.filter(c => c.phase === phase && holds(c, id));
  const titleOf = (phase: Phase) => PHASE_TITLES.find(([p]) => p === phase)![1];
  const started = (c: BoardJob, id: string) => { const h = holds(c, id); return sent && c.phase !== "during" && !!h && (h.done || h.stepsDone > 0); };

  const open = (next: Pick) => { setProblem(""); setConfirm(null); setRemoving(""); setNewName(""); setEveryDay(false);
    if (next && "user" in next) setNewWho([servers.some(p => p.user_id === next.user) ? "server" : sas.some(p => p.user_id === next.user) ? "sa" : positionKey(person(next.user)?.shift_position ?? "")].filter(k => sidework.whoOptions.some(o => o.key === k)));
    setPick(next); };
  const run = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setProblem(""); try { await work(); } finally { setBusy(false); } };

  // Give a job; the list stays open for the next one. People can share a job, so whoever already has it keeps it.
  const give = (c: BoardJob, user: string) => run(async () => { setRemoving(""); await sidework.toggle(c, user); });
  const takeOff = (c: BoardJob, user: string, sure = false) => run(async () => {
    const h = holds(c, user);
    if (started(c, user) && !sure) { setConfirm({key: c.key, user, done: !!h?.done}); return; }
    await sidework.toggle(c, user, sure);
    setConfirm(null); setRemoving("");
  });
  const addNew = (user: string, phase: Phase) => run(async () => {
    if (!newName.trim()) return;
    const said = await sidework.addJob(newName, phase, user, everyDay ? {who: newWho} : undefined);
    if (said) setProblem(said); else open({user, phase});
  });

  const head = (title: ReactNode, sub: string[]) => <div className="swj-pick-head">{title}
    <span className="muted">{sub.filter(Boolean).map((part, i) => <span key={part}>{i > 0 && " · "}<span>{part}</span></span>)}</span>
    <button type="button" className="swj-x" aria-label="Close" onClick={() => setPick(null)}><X size={16} aria-hidden="true" /></button></div>;
  const confirmBox = (c: BoardJob, user: string) => confirm?.key === c.key && confirm.user === user && <div className="swj-confirm" role="alert">
    <p><b data-no-translate>{short(user)}</b>{confirm.done ? " already finished this job. Remove it anyway?" : " already started this job. Remove it anyway?"}</p>
    <p className="swj-note">It comes off their list. History keeps it, marked removed by you.</p>
    <div className="swj-confirm-row"><button type="button" className="btn secondary" disabled={busy} onClick={() => { setConfirm(null); setRemoving(""); }}>Keep it</button>
      <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void takeOff(c, user, true)}>{busy ? "Removing…" : "Remove"}</button></div>
  </div>;

  // One person, one part of the shift: every job there is, to give and take off with a tap.
  const jobPicker = (user: string, phase: Phase, making?: boolean) => {
    const p = person(user);
    // Jobs for their position first, then the rest. The order stays while the list is open.
    const list = cards.filter(c => c.phase === phase).sort((a, b) => Number(b.takers.includes(user)) - Number(a.takers.includes(user)));
    const count = mine(user, phase).length;
    const row = (c: BoardJob) => { const has = sidework.holders(c.key).map(h => h.user_id), own = has.includes(user), mates = has.filter(id => id !== user), asking = own && removing === c.key;
      return <Fragment key={c.key}><div className="sn-pickrow">
        <button type="button" className="sn-pickjob" aria-pressed={own} disabled={busy} onClick={() => { if (own) { setConfirm(null); setRemoving(asking ? "" : c.key); } else void give(c, user); }}>
          <span className={`sn-mark${own ? " on" : " off"}`} aria-hidden="true">{own && <Check size={13} strokeWidth={3} />}</span>
          <span className="min-w-0 flex-1"><b data-no-translate>{c.title}</b>
            {mates.length > 0 && <small>{own ? <><span>Shared with</span>{" "}<span data-no-translate>{mates.map(short).join(", ")}</span></> : <><span data-no-translate>{mates.map(short).join(", ")}</span>{" "}<span>{mates.length === 1 ? "has it" : "have it"}</span></>}</small>}</span>
        </button>
        {asking && <span className="sn-ask" role="group" aria-label="Take this job off?">
          <button type="button" className="sn-icon" aria-label="Keep it" title="Keep it" disabled={busy} onClick={() => { setRemoving(""); setConfirm(null); }}><Check size={14} aria-hidden="true" /></button>
          <button type="button" className="sn-icon danger" aria-label="Remove" title="Remove" disabled={busy} onClick={() => void takeOff(c, user)}><Trash2 size={14} aria-hidden="true" /></button></span>}
      </div>{confirmBox(c, user)}</Fragment>; };
    return <div className="swj-pick" role="dialog" aria-label={`Give ${short(user)} jobs`}>
      {head(<b data-no-translate>{p ? nameOf(p) : ""}</b>, [titleOf(phase)])}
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
        <p className="swj-note">Tap every job you want to give.</p>
        {list.map(row)}
        <button type="button" className="swj-more" onClick={() => setPick({user, phase, making: true})}><Plus size={14} aria-hidden="true" /><span>New job</span></button>
        {problem && <p className="tn-sw-err" role="alert">{problem}</p>}
        <div className="sn-pickfoot"><span className="muted">{count === 1 ? `1 job for ${short(user)}` : `${count} jobs for ${short(user)}`}</span><button type="button" className="btn" onClick={() => setPick(null)}>Done</button></div>
      </>}
    </div>;
  };
  const byFloor = (list: OnShift[]) => [...list].sort((a, b) => rank(a) - rank(b) || nameOf(a).localeCompare(nameOf(b)));
  const people: Group[] = [{title: "Servers", list: servers}, {title: "S.A.s", list: sas}, {title: "Runners", note: runners.some(p => cards.some(c => !c.oneOff && c.takers.includes(p.user_id))) ? undefined : "only if you give them something", list: runners}, ...groups, {title: "Also on side work", list: extras}].filter(g => g.list.length);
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
    const isOpen = !!pick && "user" in pick && pick.user === p.user_id && pick.phase === c.phase;
    const mates = reminder ? [] : sidework.holders(c.key).map(x => x.user_id).filter(id => id !== p.user_id).map(short);
    return <button key={c.key} type="button" className="sn-job" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => open(isOpen ? null : {user: p.user_id, phase: c.phase})}>
      {sent && !reminder && <span className={`swj-state${done ? " done" : late ? " late" : h?.stepsDone ? " started" : ""}`} aria-label={done ? "Done" : late ? "Late" : h?.stepsDone ? "Started" : "Not started"}>{done && <Check size={12} strokeWidth={3} aria-hidden="true" />}</span>}
      <span className="min-w-0"><span className="sn-title" data-no-translate>{c.title}</span>
        {detail.length > 0 && <small className={late ? "late" : ""}>{detail.map((d, i) => <span key={d}>{i > 0 && " · "}<span>{d}</span></span>)}</small>}
        {mates.length > 0 && <small><span>Shared with</span>{" "}<span data-no-translate>{mates.join(", ")}</span></small>}
        {h?.note && <small className="sn-note"><MessageSquare size={12} aria-hidden="true" /><span>Note</span></small>}</span>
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
        {isOpen && jobPicker(p.user_id, phase, pick.making)}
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

  const noJobs = !cards.length;
  const alsoOn = others.filter(p => showOthers || cards.some(c => holds(c, p.user_id)));
  return <section className="swb swk sn" aria-label="Side work">
    {pick && <div className="swj-backdrop" onClick={() => setPick(null)} aria-hidden="true" />}
    {noJobs ? <div className="swb-card"><p className="muted text-sm">There are no jobs in Setup yet. Write them once and they are here every day.</p>
      {onOpenSetup && <div><button type="button" className="btn secondary" onClick={onOpenSetup}>Open Setup</button></div>}</div> : <>
      <div className="swb-card sn-table" role="table" aria-label="Side work by person">
        <div className="sn-row sn-head" role="row"><span role="columnheader" aria-label="Who" />
          {PHASE_TITLES.map(([phase]) => <span key={phase} role="columnheader"><b>{HEADS[phase]}</b><small>{phase === "opening" ? phaseTime(phase, opens) : NOTES[phase]}</small></span>)}</div>
        {[...people, ...(alsoOn.length ? [{title: "Also on tonight", list: alsoOn}] : [])].map(group)}
        {others.length > alsoOn.length && sidework.upcoming && <button type="button" className="swj-more" onClick={() => setShowOthers(true)}><Plus size={14} aria-hidden="true" /><span>Someone else on tonight</span><span className="swj-more-n">{others.length - alsoOn.length}</span></button>}
      </div>
    </>}
  </section>;
}
