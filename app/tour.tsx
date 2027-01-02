"use client";
// The guided tour. It opens once for every new account — demo visitor, trial or live restaurant —
// and can be skipped at any step or replayed from "Take the tour" in the sidebar. It walks the side
// menu from top to bottom and shows each person only the screens they can open.
//
// Each step can move the app to a screen and point at one thing on it. The highlight never blocks
// the page: someone who wants to try "Add menu item" right there can, and Next still works after.
// The highlight covers everything the step talks about and the card goes around it, never on top
// (lib/tour-place.ts). A step whose target isn't there (an empty library) points at the whole screen, and
// one about the side menu, folded away on a phone, points at the button that opens it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { User } from "@supabase/supabase-js";
import { cardWidths, placeTour, type Box, type Place } from "@/lib/tour-place";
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

const SCREEN = ".workspace-main > section";

/** What the step points at: the first of its targets that is on the page, all of its matches together. */
function findTarget(step: TourStep, settled: boolean): {box: Box; els: HTMLElement[]; menu: boolean} | null {
  const wanted = [step.target ?? []].flat();
  const menu = wanted.some(selector => selector.startsWith("#workspace-navigation"));
  const spare = menu ? [".nav-toggle"] : settled && step.view ? [SCREEN] : [];
  for (const selector of [...wanted, ...spare]) {
    const els = [...document.querySelectorAll<HTMLElement>(selector)].filter(el => el.offsetWidth > 0 && el.offsetHeight > 0);
    if (!els.length) continue;
    const all = els.map(el => el.getBoundingClientRect());
    const top = Math.min(...all.map(r => r.top)), left = Math.min(...all.map(r => r.left));
    return {els, menu: menu && selector !== ".nav-toggle", box: {top, left, width: Math.max(...all.map(r => r.right)) - left, height: Math.max(...all.map(r => r.bottom)) - top}};
  }
  return null;
}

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
  const [place, setPlace] = useState<Place | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const close = useCallback(() => {
    write(placeKey(user, kind), last ? "" : step.title);
    void rememberTourSeen(user, kind);
    onClose();
  }, [onClose, user, kind, last, step.title]);

  // Put the highlight and the card where they belong on this screen, now. The card is measured at both of its
  // widths, because the place it gets depends on how tall it comes out.
  const arrange = useCallback((settled: boolean) => {
    const el = card.current;
    if (!el) return null;
    const found = step.target || step.view ? findTarget(step, settled) : null;
    const W = window.innerWidth, H = window.innerHeight, widths = cardWidths({width: W, height: H});
    const measure = (width: number, side: string) => {el.style.width = `${width}px`; el.dataset.side = side; return {width, height: el.offsetHeight};};
    const inBar = found?.els[0].closest(".app-header");
    let next: Place;
    if (found) next = placeTour({
      screen: {width: W, height: H}, target: found.box, menu: found.menu,
      header: inBar ? 0 : Math.max(0, document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0),
      beside: measure(widths.beside, "beside"), dock: measure(widths.dock, "dock"),
    });
    else {
      const size = measure(widths.middle, "middle");
      next = {side: "middle", spot: null, card: {width: size.width, left: (W - size.width) / 2, top: Math.max(16, (H - size.height) / 2)}};
    }
    el.style.width = `${next.card.width}px`; el.dataset.side = next.side;
    setPlace(now => JSON.stringify(now) === JSON.stringify(next) ? now : next);
    return found && {...found, side: next.side};
  }, [step]);

  // Move the app to the step's screen, open the tab it talks about, and bring its target into view. Screens load
  // their data first, so it keeps looking, and scrolls again while the target is still growing, unless the person
  // has already taken over. After that the highlight just follows its target.
  useEffect(() => {
    if (step.view) onGo(step.view);
    const started = Date.now();
    let pressed = !step.press, theirs = false, shown = "";
    const look = () => {
      const age = Date.now() - started;
      if (!pressed) {
        const tab = document.querySelector<HTMLElement>(step.press!);
        if (tab) {pressed = true; if (tab.getAttribute("aria-pressed") !== "true") tab.click();}
      }
      const found = arrange(age > 1500);
      if (!found || theirs || age > 3000) return;
      const key = `${found.els[0].className} ${Math.round(found.box.height)}`;
      if (key === shown) return;
      shown = key;
      // To the middle of the screen; when that leaves no room for the card around it, up to the top, under the bar
      // if the bar stays.
      const el = found.els[0], bar = document.querySelector<HTMLElement>(".app-header");
      const to = (block: ScrollLogicalPosition) => {el.scrollIntoView({block, behavior: "instant" as ScrollBehavior}); return arrange(age > 1500);};
      if (found.menu) el.scrollTop = 0;
      if (found.box.height < window.innerHeight * .45 && to("center")?.side !== "dock") return;
      const margin = el.style.scrollMarginTop;
      el.style.scrollMarginTop = `${10 + (bar && /sticky|fixed/.test(getComputedStyle(bar).position) ? bar.offsetHeight : 0)}px`;
      to("start");
      el.style.scrollMarginTop = margin;
    };
    const follow = () => {arrange(Date.now() - started > 1500);};
    const takeOver = (event: Event) => {if (!card.current?.contains(event.target as Node)) theirs = true;};
    const first = window.setTimeout(look, 60), timer = window.setInterval(look, 250);
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, true);
    for (const kind of ["wheel", "touchstart", "pointerdown"]) window.addEventListener(kind, takeOver, {passive: true});
    return () => {
      window.clearTimeout(first); window.clearInterval(timer);
      window.removeEventListener("resize", follow); window.removeEventListener("scroll", follow, true);
      for (const kind of ["wheel", "touchstart", "pointerdown"]) window.removeEventListener(kind, takeOver);
    };
    // Each step moves the app once; onGo changing identity on re-render must not move it again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index]);
  useLayoutEffect(() => { arrange(false); }, [arrange]);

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

  return <div className="tour-layer" role="presentation">
    {place?.spot ? <div className="tour-spotlight" style={place.spot} /> : <div className="tour-backdrop" />}
    <div ref={card} className="tour-card" data-side={place?.side} style={place?.card ?? {visibility: "hidden"}} role="dialog" aria-modal="false" aria-labelledby="tour-title" aria-describedby="tour-body" tabIndex={-1}>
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
