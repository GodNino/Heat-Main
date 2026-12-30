"use client";
// The top of the night, the same on Side work and on Floor plan: is it ready, what's missing (each with a button that
// fixes it) and the one main button. Approve and post sends the side work and the floor plan together; until then the
// team sees nothing (mockup night-look, Dec 2026).
import { useEffect, useState, type ReactNode } from "react";
import type { OnShift, Phase, Role } from "@/lib/sidework-plan";
import { doorsOpenIn, isLate } from "@/lib/sidework-times";
import type { TonightSidework } from "./floor-sections";

export type Need = {key: string; text: string; act?: {label: string; run: () => void}};

/** What side work still needs: a role with nothing for a part of the shift in Setup, and jobs nobody has. */
export function sideworkNeeds(sidework: TonightSidework, servers: OnShift[], sas: OnShift[], onOpenSetup: (() => void) | undefined, onHandOut: () => void): Need[] {
  const {cards} = sidework;
  if (!cards.length || !sidework.upcoming) return [];
  const empty = ([["server", "Servers", servers], ["sa", "S.A.s", sas]] as [Role, string, OnShift[]][]).filter(([, , list]) => list.length)
    .flatMap(([role, title]) => (["opening", "closing"] as Phase[]).filter(phase => !cards.some(c => c.phase === phase && !c.oneOff && c.who.includes(role)))
      .map(phase => ({key: `${role}-${phase}`, text: `${title} have no ${phase === "opening" ? "before service" : "closing"} jobs`, act: onOpenSetup && {label: "Add them", run: onOpenSetup}})));
  const free = cards.filter(c => !sidework.holders(c.key).length);
  const canTake = free.filter(c => !c.oneOff && c.takers.length).length;
  return [...empty, ...(free.length ? [{key: "free", text: free.length === 1 ? "1 job isn’t taken yet" : `${free.length} jobs aren’t taken yet`, act: canTake ? {label: "Hand out for me", run: onHandOut} : undefined}] : [])];
}

export function NightBox({sidework, needs, sectionsWaiting, sectionsPosted, filled, today, busy, quiet, onApprove, onSendFloor, onUndo}: {
  sidework?: TonightSidework; needs: Need[];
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

  // Every job taken off, to give them from zero.
  const zero = !!sidework && sidework.upcoming && !sent && !waiting && sidework.changed && sidework.cards.length > 0;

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
    : zero ? <span>Tap a job to give it to somebody. The team sees nothing until you approve.</span>
    : sectionsWaiting ? <span>The team sees nothing until you post it.</span>
    : sectionsPosted ? <span>{`Posted at ${sectionsPosted}`}</span> : null;
  return <section className="nb" aria-label="Ready to post">
    <div className="nb-top">
      <div className="nb-text"><h2 className="nb-title">{title}</h2>{under && <p className="nb-under">{under}</p>}</div>
      <div className="nb-actions">
        {filled && <button type="button" className="btn secondary" disabled={busy} onClick={onUndo}>Undo</button>}
        {!filled && sidework?.changed && (sidework.undoClear ? <button type="button" className="btn secondary" disabled={busy} onClick={sidework.undoClear}>Undo</button>
          : <button type="button" className="btn secondary" disabled={busy} onClick={sidework.startOver}>Back to HEAT’s plan</button>)}
        {!quiet && (waiting ? <button type="button" className="btn" disabled={busy} onClick={onApprove}>{busy ? "Posting…" : "Approve and post"}</button>
          : sectionsWaiting ? <button type="button" className={zero ? "btn secondary" : "btn"} disabled={busy} onClick={onSendFloor}>{busy ? "Posting…" : "Post the floor plan"}</button> : null)}
      </div>
    </div>
    {needs.length > 0 && <ul className="nb-needs">{needs.map(n => <li key={n.key}><span className="nb-mark" aria-hidden="true">!</span><b>{n.text}</b>
      {n.act && <button type="button" className="btn secondary" disabled={busy} onClick={n.act.run}>{n.act.label}</button>}</li>)}</ul>}
  </section>;
}
