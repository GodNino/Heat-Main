"use client";
// Before the app moved to /app, every email link came back to "/": invites, password resets,
// sign-up confirmations. Links already sitting in inboxes still do, and so does Supabase's Site URL
// until it is changed. Anything that looks like one of those is passed on to /app untouched.
// It also sends a signed-in home-screen open of "/" into the app (see below).
import { useEffect } from "react";

export function AuthForward() {
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const fromEmail = ["invite", "reset", "code", "start"].some(key => query.has(key))
      || ["access_token", "error_code", "type"].some(key => hash.has(key));
    if (fromEmail) { window.location.replace("/app" + window.location.search + window.location.hash); return; }
    // HEAT opened from a phone's home screen lands here when the icon was added before it pointed at /app
    // (app/manifest.ts, Dec 2026). Someone still signed in goes straight into the app instead of seeing the
    // website's "Sign in" button and thinking they were signed out. In a normal browser nothing changes.
    const homeScreen = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as Navigator & {standalone?: boolean}).standalone === true;
    let signedIn = false;
    try { signedIn = Object.keys(localStorage).some(key => /^sb-.+-auth-token$/.test(key) && !!localStorage.getItem(key)); } catch { /* storage blocked */ }
    if (homeScreen && signedIn) window.location.replace("/app");
  }, []);
  return null;
}
