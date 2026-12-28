"use client";
// Accepting the terms of use (101). New accounts tick a box when they sign up; that choice travels with the
// account and is saved the first time they come in. Anyone who hasn't accepted the current version sees this
// screen once. Off until the texts are published (lib/legal.ts), and never for the demo's borrowed accounts.
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { LEGAL_LIVE, VERSION } from "@/lib/legal";

export function TermsLinks() {
  return <><a href="/terms" target="_blank" rel="noreferrer">Terms of use</a><span> · </span><a href="/privacy" target="_blank" rel="noreferrer">Privacy policy</a></>;
}

// The box on the sign-up form.
export function AcceptBox() {
  if (!LEGAL_LIVE) return null;
  return <div className="accept-box">
    <label className="check-row"><input type="checkbox" name="accept-terms" required /><span>I accept the terms of use and have read the privacy policy.</span></label>
    <p><TermsLinks /></p>
  </div>;
}
export const acceptedAtSignup = () => LEGAL_LIVE ? {terms_version: VERSION} : {};

export function AcceptTerms({user}: {user: User}) {
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const signedUpWith = user.user_metadata?.terms_version;
  useEffect(() => {
    if (!LEGAL_LIVE || !supabase || user.is_anonymous) return;
    const db = supabase;
    let live = true;
    void (async () => {
      const {data, error: failed} = await db.from("legal_acceptances").select("version").eq("user_id", user.id).eq("version", VERSION).maybeSingle();
      // Can't tell (offline, or 101 isn't running yet): never lock anyone out of their shift for this.
      if (failed || data || !live) return;
      if (signedUpWith === VERSION && !(await db.rpc("accept_legal", {terms_version: VERSION})).error) return;
      if (live) setAsk(true);
    })();
    return () => { live = false; };
  }, [user.id, user.is_anonymous, signedUpWith]);

  async function accept() {
    if (!supabase || busy) return;
    setBusy(true); setError("");
    const {error: failed} = await supabase.rpc("accept_legal", {terms_version: VERSION});
    setBusy(false);
    if (failed) setError("That couldn't be saved. Check your connection and try again."); else setAsk(false);
  }
  if (!ask) return null;
  return <div className="confirm-scrim accept-scrim">
    <div className="confirm-card" role="dialog" aria-modal="true" aria-labelledby="accept-title">
      <h2 id="accept-title">Before you continue</h2>
      <p className="muted">Please read and accept how HEAT works and how we take care of your information.</p>
      <p className="account-links"><TermsLinks /></p>
      {error && <p className="account-error" role="alert">{error}</p>}
      <div className="confirm-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void supabase?.auth.signOut()}>Sign out</button>
        <button type="button" className="btn" autoFocus disabled={busy} onClick={() => void accept()}>{busy ? "Saving…" : "I accept"}</button>
      </div>
    </div>
  </div>;
}
