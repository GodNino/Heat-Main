"use client";
// A cover or swap request as a card in the private chat (098, docs/mockups/chat-solicitudes.html). The database
// posts the card when someone asks a coworker; the card reads the request itself (shift_change_list), so it
// always shows where it stands. Whoever was asked answers on it (the same answer as in Schedule › My shifts),
// and whoever asked can cancel it while nobody has answered.
import { Check } from "lucide-react";
import { formatHours, shiftLabel, type ShiftChange } from "@/lib/schedule";
import { translateText } from "@/lib/i18n-es";
import { currentLang } from "./language";

const dayHeading = (iso: string) => new Date(iso).toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric"});
const whenOf = (starts: string, ends: string) => `${dayHeading(starts)} · ${shiftLabel({starts_at: starts, ends_at: ends})}`;
const first = (name: string | null | undefined) => (name || "").trim().split(/\s+/)[0] || "Team member";

/** The line in the chat list for a request card: its body says which kind it is (098). The list line is not
 *  translated on the page (it carries what people wrote), so this one says it in Spanish itself. */
export function requestPreview(body: string | null) {
  const text = body === "swap" ? "Request: swap shifts" : "Request: cover a shift";
  return currentLang() === "es" ? translateText(text) ?? text : text;
}

/** What a request card says under the shift, once there's nothing left to answer. tone: wait, ok or off. */
export function requestStatus(change: Pick<ShiftChange, "status" | "requester_name" | "taker_name">, mine: boolean): {text: string; tone: "wait" | "ok" | "off"} | null {
  const asker = first(change.requester_name), taker = first(change.taker_name);
  switch (change.status) {
    case "asked": return mine ? {text: "Waiting for their answer", tone: "wait"} : null;
    case "pending": return {text: mine ? `${taker} said yes · Waiting for the manager` : "You said yes · Waiting for the manager", tone: "wait"};
    case "approved": return {text: "Approved · It's on the schedule", tone: "ok"};
    case "denied": return {text: "Not approved by the manager", tone: "off"};
    case "declined": return {text: mine ? `${taker} said no` : "You said no", tone: "off"};
    case "cancelled": return {text: mine ? "You cancelled it" : `Cancelled by ${asker}`, tone: "off"};
    default: return null;
  }
}

export function RequestCard({kind, change, mine, time, busy, primary, onAnswer, onCancel}: {
  // kind: from the message, for a request no longer listed (decided more than two weeks ago).
  kind: string; change: ShiftChange | undefined; mine: boolean; time: string; busy: boolean;
  // The newest request still waiting for this person: its Yes is the screen's one main button.
  primary: boolean;
  onAnswer: (accept: boolean) => void; onCancel: () => void;
}) {
  const swap = (change?.kind ?? kind) === "swap";
  const top = <div className="tc-req-top"><span className="tc-req-chip">{swap ? "Swap" : "Cover a shift"}</span><span className="tc-time">{time}</span></div>;
  if (!change) return <div className="tc-req">{top}<p className="tc-req-status off"><i aria-hidden="true" /><span>This request is no longer on the schedule.</span></p></div>;
  const asker = first(change.requester_name), taker = first(change.taker_name);
  const heading = mine ? (swap ? `You asked ${taker} to swap shifts` : `You asked ${taker} to cover your shift`)
    : (swap ? `${asker} wants to swap shifts with you` : `${asker} asks you to cover a shift`);
  const shift = (label: string, starts: string, ends: string, position: string | null) => <div className="tc-req-shift">
    <small>{label}</small><b>{whenOf(starts, ends)}</b>{position && <span>{position}</span>}</div>;
  // In a swap, the asker's shift goes to the coworker, and the coworker's to the asker.
  const shifts = swap && change.swap_starts && change.swap_ends
    ? mine ? <>{shift("You give", change.shift_starts, change.shift_ends, change.shift_position)}{shift("You work", change.swap_starts, change.swap_ends, change.swap_position)}</>
      : <>{shift("You work", change.shift_starts, change.shift_ends, change.shift_position)}{shift("You give", change.swap_starts, change.swap_ends, change.swap_position)}</>
    : shift(mine ? "Your shift" : "The shift", change.shift_starts, change.shift_ends, change.shift_position);
  const waiting = change.status === "asked";
  // Overtime, for whoever is looking: the coworker gets the asker's shift; in a swap the asker gets theirs.
  const hours = mine ? (swap && change.requester_overtime ? change.requester_hours : null) : change.taker_overtime ? change.taker_hours : null;
  const status = requestStatus(change, mine);
  return <div className="tc-req">
    {top}
    <h4 className="tc-req-title">{heading}</h4>
    <div className="tc-req-shifts">{shifts}</div>
    {change.note && <p className="tc-req-note" data-no-translate>{change.note}</p>}
    {(waiting || change.status === "pending") && hours != null && <p className="tc-req-warn">{`With this you'd have ${formatHours(Number(hours))} that week: overtime`}</p>}
    {waiting && !mine && <>
      <p className="tc-req-hint">{swap ? "The manager approves it after." : "You don't owe a shift back. The manager approves it after."}</p>
      <div className="tc-req-btns">
        <button type="button" className={`btn${primary ? "" : " secondary"}`} disabled={busy} onClick={onAnswer.bind(null, true)}>{swap ? "Swap shifts" : "I'll work it"}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={onAnswer.bind(null, false)}>No</button>
      </div>
    </>}
    {status && <p className={`tc-req-status ${status.tone}`}><i aria-hidden="true">{status.tone === "ok" && <Check size={11} />}</i><span>{status.text}</span></p>}
    {waiting && mine && <div className="tc-req-btns"><button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Cancel</button></div>}
  </div>;
}
