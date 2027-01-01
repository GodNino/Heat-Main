"use client";
// The guided tour. It opens once for every new account — demo visitor, trial or live restaurant —
// and can be skipped at any step or replayed from "Take the tour" in the sidebar. It walks the side
// menu from top to bottom and shows each person only the screens they can open.
//
// Each step can move the app to a screen and point at one thing on it. The highlight never blocks
// the page: someone who wants to try "Add menu item" right there can, and Next still works after.
// A step whose target isn't on screen (a phone with the menu folded away, an empty library) simply
// shows its card in the middle instead.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { User } from "@supabase/supabase-js";
import { SANDBOX, tourSteps, type TourStep, type TourView } from "@/lib/tour-steps";

export type { TourView };

// Bump when the tour changes enough that everyone should see it again.
export const TOUR_VERSION = 4;

/** Which tour this person gets. Each is remembered on its own: someone invited as a manager starts with no access,
 *  sees the team tour, and gets the manager one when their access arrives. A sandbox has its own, too. */
export const tourKind = (manager: boolean, restaurantName: string) => `${SANDBOX.test(restaurantName) ? "sandbox-" : ""}${manager ? "manager" : "team"}`;

const seenKey = (user: User, kind: string) => `heat-tour-seen:${user.id}:${kind}`;
const placeKey = (user: User, kind: string) => `heat-tour-at:${user.id}:${kind}`;
const savedTours = (user: User) => (user.user_metadata?.heat_tours ?? {}) as Record<string, number>;
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch {} };

export function tourSeen(user: User, kind: string) {
  return Math.max(Number(savedTours(user)[kind] ?? 0), Number(read(seenKey(user, kind)) ?? 0)) >= TOUR_VERSION;
}

// Remembered on the account, so a skipped tour stays skipped on every device; and in the browser,
// so it stays skipped even if saving to the account fails.
async function rememberTourSeen(user: User, kind: string) {
  write(seenKey(user, kind), String(TOUR_VERSION));
  try { await supabase?.auth.updateUser({data: {heat_tours: {...savedTours(user), [kind]: TOUR_VERSION}}}); } catch {}
}

type Box = {top: number; left: number; width: number; height: number};

export function Tour({user, kind, steps, onGo, onClose, onFinishLink}: {
  user: User;
  kind: string;
  steps: TourStep[];
  onGo: (view: TourView) => void;
  onClose: () => void;
  onFinishLink?: (href: string) => void;
}) {
  // Someone who closes the tour to try something comes back to the same step.
  const [index, setIndex] = useState(() => Math.max(0, steps.findIndex(s => s.title === read(placeKey(user, kind)))));
  const [box, setBox] = useState<Box | null>(null);
  const [cardHeight, setCardHeight] = useState(220);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const close = useCallback(() => {
    write(placeKey(user, kind), last ? "" : step.title);
    void rememberTourSeen(user, kind);
    onClose();
  }, [onClose, user, kind, last, step.title]);

  // Move the app to the step's screen, then wait for its target to appear (screens load their data
  // first). Up to a second and a half; after that the card simply shows in the middle.
  useEffect(() => {
    if (step.view) onGo(step.view);
    setBox(null);
    if (!step.target) return;
    let tries = 0, timer = 0, live = true;
    const find = () => {
      if (!live) return;
      const el = document.querySelector<HTMLElement>(step.target!);
      const rect = el?.getBoundingClientRect();
      if (el && rect && rect.width > 0 && rect.height > 0) {
        el.scrollIntoView({block: "center", behavior: "instant" as ScrollBehavior});
        const r = el.getBoundingClientRect();
        setBox({top: r.top, left: r.left, width: r.width, height: r.height});
      } else if (++tries < 15) {
        timer = window.setTimeout(find, 100);
      }
    };
    timer = window.setTimeout(find, 60);
    return () => {live = false; window.clearTimeout(timer);};
    // Each step moves the app once; onGo changing identity on re-render must not move it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);

  // Keep the highlight on its target while the page scrolls, changes size or finishes loading and moves it.
  useEffect(() => {
    if (!step.target) return;
    const follow = () => {
      const r = document.querySelector<HTMLElement>(step.target!)?.getBoundingClientRect();
      if (r && r.width > 0) setBox(now => now && now.top === r.top && now.left === r.left && now.width === r.width && now.height === r.height ? now
        : {top: r.top, left: r.left, width: r.width, height: r.height});
    };
    const timer = window.setInterval(follow, 400);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    return () => {window.clearInterval(timer); window.removeEventListener("resize", follow); window.removeEventListener("scroll", follow, true);};
  }, [step.target]);

  useLayoutEffect(() => { if (card.current) setCardHeight(card.current.offsetHeight); }, [index, box]);
  // Only on a new step: someone trying the screen behind keeps their place while it moves.
  useEffect(() => { card.current?.focus(); }, [index]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight" && !last) setIndex(i => i + 1);
      if (event.key === "ArrowLeft" && index > 0) setIndex(i => i - 1);
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [close, index, last]);

  // Below the target when it fits, else above it, else beside it. Something taller than that keeps its top in
  // sight, with the card at the bottom of the screen. Centred when there is no target.
  const gap = 12, pad = 6;
  const width = typeof window === "undefined" ? 360 : Math.min(360, window.innerWidth - 32);
  let position: React.CSSProperties = {top: "50%", left: "50%", transform: "translate(-50%, -50%)"};
  if (box && typeof window !== "undefined") {
    const bottom = window.innerHeight - 16 - cardHeight;
    const below = box.top + box.height + pad + gap, above = box.top - pad - gap - cardHeight, beside = box.left + box.width + pad + gap;
    const fits = below <= bottom || above >= 16;
    const top = below <= bottom ? below : above >= 16 ? above : Math.max(16, bottom);
    const left = !fits && beside + width <= window.innerWidth - 16 ? beside : Math.min(Math.max(16, box.left), window.innerWidth - width - 16);
    position = {top, left};
  }

  return <div className="tour-layer" role="presentation">
    {box
      ? <div className="tour-spotlight" style={{top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2}} />
      : <div className="tour-backdrop" />}
    <div ref={card} className="tour-card" style={{...position, width}} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body" tabIndex={-1}>
      <p className="eyebrow muted">Tour · {index + 1} of {steps.length}</p>
      <h2 id="tour-title" className="mt-2 text-lg font-semibold">{step.title}</h2>
      <p id="tour-body" className="muted mt-2 text-sm">{step.body}</p>
      {step.tryIt && <p className="mt-3 text-sm"><b>Try it:</b> <span>{step.tryIt}</span></p>}
      <div className="tour-dots" aria-hidden="true">{steps.map((_, i) => <span key={i} className={i === index ? "on" : ""} />)}</div>
      <div className="tour-actions">
        {!last && <button type="button" className="tour-skip" onClick={close}>Skip tour</button>}
        <span className="ml-auto" />
        {index > 0 && <button type="button" className="btn secondary" onClick={() => setIndex(i => i - 1)}>Back</button>}
        {last && step.cta
          ? <button type="button" className="btn" onClick={() => {void rememberTourSeen(user, kind); onFinishLink?.(step.cta!.href);}}>{step.cta.label}</button>
          : <button type="button" className="btn" onClick={() => last ? close() : setIndex(i => i + 1)}>{last ? "Finish" : "Next"}</button>}
      </div>
      {last && step.cta && <button type="button" className="tour-skip mt-3" onClick={close}>Keep exploring the demo</button>}
    </div>
  </div>;
}
