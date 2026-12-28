"use client";
// The small pieces every screen uses. They live here rather than in page.tsx so a screen
// can be its own file without importing the page back — which would be a circular import.
import { createPortal } from "react-dom";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactElement, type ReactNode } from "react";

// A saved message is a small pill in the middle that fades by itself (globals.css). An error is a bar under the top
// bar, the same place on every screen, and stays until its x is tapped (Gaby, Dec 28). Inside a pop-up it shows in the pop-up.
export const ERROR_SLOT = "error-slot";
export function Notice({ text, error = false }: { text: string; error?: boolean }) {
  // The message that has been put away.
  const [gone, setGone] = useState("");
  const here = useRef<HTMLSpanElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [inPopup, setInPopup] = useState(false);
  const showing = !!text && gone !== text;
  useEffect(() => {
    if (!text) setGone("");
  }, [text]);
  useEffect(() => {
    if (!text || error) return;
    const id = window.setTimeout(() => setGone(text), 3300);
    return () => window.clearTimeout(id);
  }, [text, error]);
  useLayoutEffect(() => {
    if (!error || !showing) return;
    const popup = !!here.current?.closest('[aria-modal="true"]');
    setInPopup(popup);
    setSlot(popup ? null : document.getElementById(ERROR_SLOT));
  }, [error, showing]);
  // In a pop-up the button that failed can be far below the message: bring the message into view.
  useEffect(() => {
    if (error && showing && inPopup) here.current?.nextElementSibling?.scrollIntoView({ block: "nearest" });
  }, [error, showing, inPopup, text]);
  if (!showing) return null;
  if (!error) return <p role="status" className="notice good">
    <span className="notice-check" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
    </span>
    {text}
  </p>;
  const bar = <div role="alert" className="notice bad">
    <span className="notice-check" aria-hidden="true">!</span>
    <span className="notice-text">{text}</span>
    <button type="button" className="notice-x" aria-label="Close message" onClick={() => setGone(text)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
    </button>
  </div>;
  return <><span ref={here} hidden />{slot ? createPortal(bar, slot) : bar}</>;
}

// The small (i) beside a label. What it explains stays hidden until it is tapped.
export function InfoButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className="count-info-btn" style={{ width: 24, height: 24, flexShrink: 0 }} aria-label="What is this?" title="What is this?" aria-expanded={open} onClick={onClick}>
      <span className="count-info-i" aria-hidden="true">i</span>
    </button>
  );
}

// A line of content (a label, a tick-box sentence) with an (i) after it that opens a short note below.
export function InfoRow({ info, className, children }: { info: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={className}>
      <div className="flex items-center gap-2">{children}<InfoButton open={open} onClick={() => setOpen(value => !value)} /></div>
      {open ? <p className="count-info-text">{info}</p> : null}
    </div>
  );
}

export function Field({
  label,
  info,
  children,
}: {
  label: string;
  // A short explanation, kept behind an (i) beside the label.
  info?: ReactNode;
  children: ReactElement<{ id?: string }>;
}) {
  return (
    <div className="field">
      {info
        ? <InfoRow info={info} className="mb-2"><label htmlFor={children.props.id} style={{ margin: 0 }}>{label}</label></InfoRow>
        : <label htmlFor={children.props.id}>{label}</label>}
      {children}
    </div>
  );
}

// The top of a screen: what kind of screen it is, what it is called, what it is for, and
// the one action it offers. Written once so the library, the allergy check and the words
// tab cannot drift apart again — they each used to spell this out in their own markup.
// `quiet` keeps the header for screen readers while hiding it, which the library does for
// employees: they get the same screen without the manager framing around it.
// The side-menu group of the screen on show (Today, Team, Menu & training), set by the workspace. When set, it is
// the small line above every screen title, so people always know where they are.
export const PageGroup = createContext("");

// For screens that draw their own title: the same small line, the group when the workspace sets one.
export function PageEyebrow({children}: {children: ReactNode}) {
  const group = useContext(PageGroup);
  return <p className="eyebrow muted">{group || children}</p>;
}

export function ScreenHeader({
  eyebrow,
  title,
  description,
  info,
  action,
  quiet = false,
  inlineAction = false,
  embedded = false,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  // Explanatory text that hides behind a small "i" beside the title, instead of sitting
  // open under it. Give this or description, not both.
  info?: ReactNode;
  action?: ReactNode;
  quiet?: boolean;
  // A wide labelled button cannot sit beside the title on a phone, so it drops below it.
  // A small icon always fits, and belongs on the right where it has always been.
  inlineAction?: boolean;
  // Inside the Binder (app/binder.tsx), which already shows the title, the (i) and the chips: only the action stays.
  embedded?: boolean;
}) {
  const [infoOpen, setInfoOpen] = useState(false);
  const group = useContext(PageGroup);
  if (embedded) return action ? <div className="binder-actions">{action}</div> : null;
  return (
    <div className={quiet ? "sr-only" : `mb-5 flex items-start justify-between gap-5${inlineAction ? "" : " flex-wrap"}`}>
      <div className={inlineAction ? "min-w-0" : undefined}>
        <p className="eyebrow muted mb-3">{group || eyebrow}</p>
        {info ? (
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight md:text-2xl">{title}</h1>
            <button type="button" className="count-info-btn" aria-label="What is this screen for?" title="What is this screen for?" aria-expanded={infoOpen} onClick={() => setInfoOpen(value => !value)}>
              <span className="count-info-i" aria-hidden="true">i</span>
            </button>
          </div>
        ) : (
          <h1 className="text-2xl font-semibold tracking-tight md:text-2xl">{title}</h1>
        )}
        {info && infoOpen ? <p className="count-info-text" style={{ marginBottom: 16 }}>{info}</p> : null}
        {description ? <p className="muted mt-3">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

// A small "i" button that shows the counting rules once, instead of repeating
// the same fine print under every set of numbers.
export function CountInfo({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="count-info">
      <button type="button" className="count-info-btn" aria-label="How this is counted" title="How this is counted" aria-expanded={open} onClick={() => setOpen(value => !value)}>
        <span className="count-info-i" aria-hidden="true">i</span>
      </button>
      {open ? <p className="count-info-text">{children}</p> : null}
    </div>
  );
}

// A small section heading with its explanation hidden behind an "i" beside it.
export function SectionInfo({ heading, headingClassName = "eyebrow muted", children }: { heading: ReactNode; headingClassName?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <div className="flex items-center gap-3">
        <h2 className={headingClassName}>{heading}</h2>
        <button type="button" className="count-info-btn" aria-label="What is this?" title="What is this?" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          <span className="count-info-i" aria-hidden="true">i</span>
        </button>
      </div>
      {open ? <p className="count-info-text">{children}</p> : null}
    </div>
  );
}

// The ring used for progress on Home: a thin track, a round-ended arc and the percent in the middle.
// Sizes and colors live in globals.css (.progress-ring).
export function ProgressRing({percent, label}: {percent: number; label: string}) {
  const done = Math.max(0, Math.min(100, percent));
  return <div className="progress-ring" role="img" aria-label={label}><svg viewBox="0 0 46 46" aria-hidden="true"><circle className="progress-ring-track" cx="23" cy="23" r="19"/>{done > 0 && <circle className="progress-ring-arc" cx="23" cy="23" r="19" strokeDasharray={119.38} strokeDashoffset={119.38 * (1 - done / 100)}/>}</svg><span aria-hidden="true">{Math.round(percent)}%</span></div>;
}

// A row of figures on ONE card, with no box around each. A box looks like a button; these are only
// numbers to read, so nothing in here looks tappable. `notes` is the one thing worth saying about
// them: neutral, "pass" (a green dot) or "fail" (a red dot).
export type Stat = {value: string; label: string; alert?: boolean; note?: string | null};
export type StatNote = {text: ReactNode; tone?: "pass" | "fail"};
export function Stats({items, notes = [], title, aside}: {items: Stat[]; notes?: StatNote[]; title?: string; aside?: string}) {
  return (
    <div className="panel dash-stats">
      {title && <div className="dt-head"><h2 className="dash-title">{title}</h2>{aside && <small>{aside}</small>}</div>}
      <ul className="dash-stats-row">
        {items.map(item => <li key={item.label} className={item.alert ? "alert" : ""}><b>{item.value}</b><span>{item.label}</span>{item.note && <small>{item.note}</small>}</li>)}
      </ul>
      {notes.length > 0 && <div className="dash-stats-notes">
        {notes.map((note, index) => <p key={index} className={note.tone ?? ""}>{note.tone && <i aria-hidden="true" />}{note.text}</p>)}
      </div>}
    </div>
  );
}

// A password box with an eye button that shows what was typed, so a typo can be caught before
// signing in. It starts hidden, and goes back to hidden when the form is sent.
export function PasswordInput({ id, ...rest }: InputHTMLAttributes<HTMLInputElement> & { id: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="password-box">
      <input id={id} {...rest} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" className="password-eye" aria-controls={id} aria-pressed={shown}
        aria-label={shown ? "Hide password" : "Show password"} title={shown ? "Hide password" : "Show password"}
        onClick={() => setShown(value => !value)}>
        {shown
          ? <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18" /><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" /><path d="M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6" /></svg>
          : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>}
      </button>
    </span>
  );
}
