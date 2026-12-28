"use client";
// Settings → Your account: the email you sign in with, the terms and privacy links (once published), and
// deleting your account. The owner also downloads everything the restaurant has in HEAT, as spreadsheets and
// files in one .zip (lib/restaurant-export.ts, migration 102).
import { ArrowLeft, Download } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { LEGAL_LIVE } from "@/lib/legal";
import type { Restaurant } from "@/lib/menu";
import { EXPORT_PARTS, PAGE, filesIn, readMe, toCsv, type ExportFile, type ExportRow } from "@/lib/restaurant-export";
import { Field, Notice, PasswordInput, ScreenHeader } from "./ui";
import { listReportFiles } from "./report-files";

const NEEDS_102 = /restaurant_export|delete_my_account|schema cache/;

export function AccountScreen({user, restaurant, isOwner, ownsAny, onBack}: {user: User; restaurant?: Restaurant; isOwner: boolean; ownsAny: boolean; onBack: () => void}) {
  return <section className="account mx-auto max-w-2xl">
    <button type="button" className="btn secondary back-btn" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Home</button>
    <ScreenHeader eyebrow="Settings" title="Your account" />
    <div className="panel account-card">
      <h2>Sign-in email</h2>
      <p data-no-translate>{user.email}</p>
      {LEGAL_LIVE && <p className="account-links"><a href="/terms" target="_blank" rel="noreferrer">Terms of use</a><a href="/privacy" target="_blank" rel="noreferrer">Privacy policy</a></p>}
    </div>
    {isOwner && restaurant && !restaurant.is_demo && <DownloadEverything key={restaurant.id} restaurant={restaurant} />}
    <DeleteAccount user={user} ownsAny={ownsAny} />
  </section>;
}

function DownloadEverything({restaurant}: {restaurant: Restaurant}) {
  const [withFiles, setWithFiles] = useState(true);
  const [step, setStep] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  async function download() {
    if (!supabase || step) return;
    const db = supabase;
    setError(""); setMessage(""); setStep("Getting your records…");
    try {
      const data = new Map<string, ExportRow[]>();
      const missing: string[] = [];
      for (const {part, file} of EXPORT_PARTS) {
        const rows: ExportRow[] = [];
        for (let skip = 0; ; skip += PAGE) {
          const page = await db.rpc("restaurant_export", {rid: restaurant.id, part, skip});
          if (!alive.current) return;
          if (page.error) {
            if (NEEDS_102.test(page.error.message)) throw new Error("The download needs database update 102. Ask HEAT to run it.");
            missing.push(file); break;
          }
          rows.push(...(page.data as ExportRow[]));
          if ((page.data as ExportRow[]).length < PAGE) break;
        }
        data.set(part, rows);
      }
      if (missing.length === EXPORT_PARTS.length) throw new Error("Nothing could be downloaded. Check your connection and try again.");

      const names = new Map<string, string>();
      for (const row of data.get("team") ?? []) names.set(String(row.user_id).toLowerCase(), String(row.name || "Someone"));
      const me = (await db.auth.getUser()).data.user;
      if (me && !names.has(me.id)) names.set(me.id, String(me.user_metadata?.display_name || me.email || "Owner"));

      const {default: JSZip} = await import("jszip");
      const zip = new JSZip();
      for (const {part, file} of EXPORT_PARTS) if (data.get(part)?.length) zip.file(`${file}.csv`, toCsv(data.get(part)!, names));

      if (withFiles) {
        const files: ExportFile[] = filesIn(data);
        for (const report of data.get("shift_reports") ?? []) {
          for (const f of await listReportFiles(restaurant.id, String(report.id)).catch(() => [])) files.push({bucket: "report-files", path: f.path, as: `report-files/${report.service_date} ${f.path.split("/").pop()}`});
          if (!alive.current) return;
        }
        for (let i = 0; i < files.length; i += 4) {
          setStep(`Getting photos and files: ${i} of ${files.length}`);
          await Promise.all(files.slice(i, i + 4).map(async f => {
            const got = await db.storage.from(f.bucket).download(f.path).catch(() => null);
            if (got?.data) zip.file(f.as, got.data); else missing.push(f.as);
          }));
          if (!alive.current) return;
        }
      }
      setStep("Preparing the file…");
      const day = new Date().toLocaleDateString("en-CA");
      const videos = (data.get("menu_items") ?? []).filter(row => row.video_path).length;
      zip.file("READ ME.txt", readMe(restaurant.name, day, missing, withFiles, videos));
      const url = URL.createObjectURL(await zip.generateAsync({type: "blob", compression: "DEFLATE"}));
      const link = document.createElement("a");
      link.href = url; link.download = `HEAT ${restaurant.name.replace(/[\\/:*?"<>|]+/g, "-")} ${day}.zip`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (missing.length) setError("The file downloaded, but some things are missing. READ ME.txt lists them. Try again to get them.");
      else setMessage("Downloaded");
    } catch (e) {
      setError(e instanceof Error ? e.message : "The download didn't finish. Try again.");
    } finally { if (alive.current) setStep(""); }
  }

  return <div className="panel account-card">
    <Notice text={error} error /><Notice text={message} />
    <h2>Your restaurant&apos;s data</h2>
    <p>Menu, team, schedules, side work, events, reports and group chats, as spreadsheets you can open anywhere. Private chats are not included.</p>
    <label className="check-row"><input type="checkbox" checked={withFiles} disabled={!!step} onChange={e => setWithFiles(e.target.checked)} /><span>Include photos and files (dish videos are not included)</span></label>
    <button type="button" className="btn" disabled={!!step} onClick={() => void download()}><Download size={14} aria-hidden="true" />{step ? "Downloading…" : "Download everything"}</button>
    {step && <p className="account-step" role="status">{step}</p>}
  </div>;
}

function DeleteAccount({user, ownsAny}: {user: User; ownsAny: boolean}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { if (!busy) { setOpen(false); setError(""); } };

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    setBusy(true); setError("");
    // The password again, so a phone left unlocked can't delete someone's account.
    const check = await supabase.auth.signInWithPassword({email: user.email ?? "", password});
    if (check.error) { setBusy(false); setError(/invalid/i.test(check.error.message) ? "That password isn't right. Try again." : check.error.message); return; }
    const gone = await supabase.rpc("delete_my_account");
    if (gone.error) { setBusy(false); setError(NEEDS_102.test(gone.error.message) ? "Deleting accounts needs database update 102. Ask HEAT to run it."
      : /own a restaurant/.test(gone.error.message) ? gone.error.message : "Your account couldn't be deleted. Try again, or write to HEAT."); return; }
    await supabase.auth.signOut({scope: "local"}).catch(() => null);
    window.location.href = "/app?account=deleted";
  }

  return <div className="panel account-card">
    <h2>Delete your account</h2>
    {ownsAny ? <p>You own a restaurant on HEAT. Write to HEAT to close it first, so your team isn&apos;t left without it.</p> : <>
      <p>Your sign-in, messages, availability and practice are deleted for good. Your restaurant keeps past shifts and quiz results with your name, because it may need them by law.</p>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>Delete my account</button>
    </>}
    {open && <div className="confirm-scrim" onClick={close} onKeyDown={e => { if (e.key === "Escape") close(); }}>
      <form className="confirm-card account-confirm" role="dialog" aria-modal="true" aria-labelledby="delete-account-title" onClick={e => e.stopPropagation()} onSubmit={remove}>
        <h2 id="delete-account-title">Delete your account?</h2>
        <p className="muted">This can&apos;t be undone. If you have shifts coming up, tell your manager: they stay on the schedule until someone changes them.</p>
        <Field label="Your password"><PasswordInput id="delete-password" name="password" autoComplete="current-password" required autoFocus maxLength={128} /></Field>
        {error && <p className="account-error" role="alert">{error}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="btn secondary account-delete" disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </form>
    </div>}
  </div>;
}
