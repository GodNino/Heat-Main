"use client";
// The top of the night, the same on Side work and on Floor plan: is it ready, what's missing (each with a button that
// fixes it) and the one main button. Approve and post sends the side work and the floor plan together; until then the
// team sees nothing (mockup night-look, Dec 2026).
import { useEffect, useState, type ReactNode } from "react";
import { MessageSquare, X } from "lucide-react";
import type { OnShift, Phase, Role } from "@/lib/sidework-plan";
import { doorsOpenIn, isLate } from "@/lib/sidework-times";
import type { TonightSidework } from "./floor-sections";

export type Need = {key: string; text: string; act?: {label: string; run: () => void}};

/** What side work still needs: a role with nothing for a part of the shift in Setup, and jobs nobody has. */
export function sideworkNeeds(sidework: TonightSidework, servers: OnShift[], sas: OnShift[], onOpenSetup: (() => void) | undefined, onFill: () => void): Need[] {
  const {cards} = sidework;
  // Nobody has a job yet: everything is missing, so there is nothing to list.
  if (!cards.length || !sidework.upcoming || !(sidework.sent || sidework.waiting)) return [];
  const empty = ([["server", "Servers", servers], ["sa", "S.A.s", sas]] as [Role, string, OnShift[]][]).filter(([, , list]) => list.length)
    .flatMap(([role, title]) => (["opening", "closing"] as Phase[]).filter(phase => !cards.some(c => c.phase === phase && !c.oneOff && c.who.includes(role)))
      .map(phase => ({key: `${role}-${phase}`, text: `${title} have no ${phase === "opening" ? "before service" : "closing"} jobs`, act: onOpenSetup && {label: "Add them", run: onOpenSetup}})));
  const free = cards.filter(c => !sidework.holders(c.key).length);
  const canTake = free.filter(c => !c.oneOff && c.takers.length).length;
  return [...empty, ...(free.length ? [{key: "free", text: free.length === 1 ? "1 job isn’t taken yet" : `${free.length} jobs aren’t taken yet`, act: canTake ? {label: "Fill in the rest", run: onFill} : undefined}] : [])];
}

export function NightBox({view, nameOf, onFillJobs, sidework, needs, sectionsWaiting, sectionsPosted, filled, today, busy, quiet, onApprove, onSendFloor, onUndo}: {
  view: "sidework" | "sections"; nameOf: (id: string) => string; onFillJobs: () => void; sidework?: TonightSidework; needs: Need[];
  // The floor plan is drawn and not posted yet; or when it was posted ("4:12 PM"), or "".
  sectionsWaiting: boolean; sectionsPosted: string;
  // HEAT just filled in this many sections (0: it didn't); the sentence says what's still missing.
  filled: {n: number; left: string} | null;
  // quiet: something else on the screen has the main button (a section being drawn).
  today: boolean; busy: boolean; quiet: boolean; onApprove: () => void; onSendFloor: () => void; onUndo: () => void;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setNow(new Date()), 30000); return () => window.clearInterval(t); }, []);
  const sent = !!sidework?.sent, waiting = !!sidework?.waiting;
  // Once posted: how it's going. During is a reminder, so it isn't counted.
  const finish = sidework ? sidework.cards.filter(c => c.phase !== "during" && sidework.holders(c.key).length) : [];
  const isDone = (key: string) => sidework!.holders(key).every(h => h.done);
  const tally = (phase: Phase, word: string) => { const list = finish.filter(c => c.phase === phase); return list.length ? [`${word}: ${list.filter(c => isDone(c.key)).length} of ${list.length} done`] : []; };
  const late = sent ? finish.filter(c => isLate(c.phase, isDone(c.key), sidework!.opens, now, today, c.dueBy)).length : 0;

  // How every night starts on Side work: nobody has a job. The floor plan's own line and button are in its tab.
  const zero = view === "sidework" && !!sidework && sidework.upcoming && !sent && !waiting && sidework.cards.length > 0;
  const missing = zero ? [] : needs;
  // What the team wrote for the manager on their jobs tonight, said here so it isn't only in History.
  const notes = view === "sidework" && sidework && sent ? sidework.cards.flatMap(c => sidework.holders(c.key).filter(h => h.note).map(h => ({key: `${c.key}-${h.user_id}`, who: h.user_id, job: c.title, text: h.note}))) : [];
  // Clear all jobs on a night that's posted: the team has them, so it asks first. What somebody started stays with them.
  const [clearing, setClearing] = useState(false), [taking, setTaking] = useState(false);
  const canClear = view === "sidework" && !!sidework && sidework.upcoming && sidework.cards.some(c => sidework.holders(c.key).length);
  const begun = sidework ? sidework.cards.filter(c => sidework.holders(c.key).some(h => h.done || h.stepsDone > 0)).length : 0;
  const clear = async () => { setTaking(true); try { if (await sidework!.clearAll()) setClearing(false); } finally { setTaking(false); } };
  useEffect(() => {
    if (!clearing) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setClearing(false); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [clearing]);

  const count = needs.length === 1 ? "1 thing to look at before you post." : `${needs.length} things to look at before you post.`;
  const title = filled ? filled.n === 1 ? "HEAT filled in 1 section" : `HEAT filled in ${filled.n} sections`
    : sent ? (today && doorsOpenIn(sidework!.opens, now)) || "Side work is posted"
    : waiting ? needs.length ? "Almost ready" : "Ready to post"
    : zero ? "Nobody has a job yet"
    : sectionsWaiting ? "The floor plan is ready"
    : sectionsPosted ? "The floor plan is posted"
    : sidework && !sidework.upcoming ? "No side work was posted" : "Nothing to post yet";
  const under: ReactNode = filled ? <><span>Change anything you want.</span>{filled.left && <>{" "}<span>{filled.left}</span></>}</>
    : sent ? <>{[...tally("opening", "Before"), ...tally("closing", "After")].map(t => <span key={t}><span>{t}</span>{" · "}</span>)}
        {late > 0 && <><span className="nb-late">{`${late} late`}</span>{" · "}</>}<span>{`Posted at ${sidework!.postedAt}`}</span></>
    : waiting ? <span>{needs.length ? count : sectionsWaiting ? "It posts the side work and the floor plan together." : "The team sees nothing until you approve."}</span>
    : zero ? <span>Tap + to give jobs, or let HEAT fill them in. The team sees nothing until you approve.</span>
    : sectionsWaiting ? <span>The team sees nothing until you post it.</span>
    : sectionsPosted ? <span>{`Posted at ${sectionsPosted}`}</span> : null;
  return <section className="nb" aria-label="Ready to post">
    <div className="nb-top">
      <div className="nb-text"><h2 className="nb-title">{title}</h2>{under && <p className="nb-under">{under}</p>}</div>
      <div className="nb-actions">
        {filled && <button type="button" className="btn secondary" disabled={busy} onClick={onUndo}>Undo</button>}
        {!filled && zero && sidework?.undoClear && <button type="button" className="btn secondary" disabled={busy} onClick={sidework.undoClear}>Undo</button>}
        {!filled && canClear && <button type="button" className="btn secondary" aria-haspopup={sent ? "dialog" : undefined} disabled={busy || taking} onClick={() => sent ? setClearing(true) : void clear()}>Clear all jobs</button>}
        {!quiet && (waiting ? <button type="button" className="btn" disabled={busy} onClick={onApprove}>{busy ? "Posting…" : "Approve and post"}</button>
          : zero ? <button type="button" className="btn" disabled={busy} onClick={onFillJobs}>Fill in for me</button>
          : sectionsWaiting ? <button type="button" className="btn" disabled={busy} onClick={onSendFloor}>{busy ? "Posting…" : "Post the floor plan"}</button> : null)}
      </div>
    </div>
    {missing.length > 0 && <ul className="nb-needs">{missing.map(n => <li key={n.key}><span className="nb-mark" aria-hidden="true">!</span><b>{n.text}</b>
      {n.act && <button type="button" className="btn secondary" disabled={busy} onClick={n.act.run}>{n.act.label}</button>}</li>)}</ul>}
    {notes.length > 0 && <ul className="nb-needs nb-notes" aria-label="Notes from the team">{notes.map(n => <li key={n.key}><MessageSquare size={16} aria-hidden="true" />
      <div data-no-translate><b>{nameOf(n.who)}</b><span>{` · ${n.job}`}</span><p>{n.text}</p></div></li>)}</ul>}
    {clearing && <div className="swk"><div className="swj-backdrop" onClick={() => setClearing(false)} aria-hidden="true" />
      <div className="swj-pick" role="dialog" aria-label="Clear all jobs">
        <div className="swj-pick-head"><b>Clear all jobs?</b><button type="button" className="swj-x" aria-label="Close" onClick={() => setClearing(false)}><X size={16} aria-hidden="true" /></button></div>
        <p className="swj-note">The team already has them. They come off everybody’s phone and you give them out again.</p>
        {begun > 0 && <p className="swj-note">{begun === 1 ? "1 job somebody already started stays with them." : `${begun} jobs somebody already started stay with them.`}</p>}
        <div className="sn-foot"><button type="button" className="btn secondary" disabled={taking} onClick={() => setClearing(false)}>Keep them</button>
          <button type="button" className="btn secondary card-admin-danger" disabled={taking} onClick={() => void clear()}>{taking ? "Clearing…" : "Yes, clear all"}</button></div>
      </div></div>}
  </section>;
}
