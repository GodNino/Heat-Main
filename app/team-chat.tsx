"use client";
// Team chat: HEAT's own chats instead of WhatsApp groups (migration 064).
//   * Group chats that managers control (083): every restaurant starts with Managers, FOH and BOH (new hires join
//     them by position), and a manager can make more, rename them, add or take out people, and delete them.
//     Managers can open every group. Plus direct messages between two people.
//   * Text, photos and voice notes. A manager can send a message as a notice (it reaches phones) and pin
//     messages; pinned ones stay past the 30 days after which messages go.
// New messages arrive live (Realtime) and, as a fallback, every 20 seconds.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowUp, Check, Download, ImageIcon, MessageSquare, Mic, Pencil, Pin, Plus, Search, Square, Trash2, Users, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { shrinkPhoto } from "./photos";
import { notify } from "./notifications";
import { Notice } from "./ui";
import { RequestCard, requestPreview } from "./chat-request";
import { useLiveTable } from "./live";
import type { ShiftChange } from "@/lib/schedule";
import { settlePage } from "./settle-page";

type Msg = {id: string; channel: string; user_id: string; kind: "text" | "photo" | "voice" | "request"; change_id?: string | null; body: string; media_path: string | null; duration_s: number | null; is_notice: boolean; pinned: boolean; created_at: string};
type Overview = {channel: string; last_at: string | null; last_user: string | null; last_kind: string | null; last_body: string | null; unread: number};
type Person = {user_id: string; name: string; role: string};
type Group = {id: string; channel: string; name: string; auto_side: string | null};
type Teammate = {user_id: string; in_group: boolean; is_manager: boolean; kitchen: boolean};
// The group editor: a new group (id null) or one being changed.
type Editing = {id: string | null; channel: string | null; name: string; autoSide: string | null; team: Teammate[]; picked: Set<string>};

// The three groups every restaurant starts with (083) keep their short labels while their name is unchanged.
const STARTING: Record<string, {name: string; short: string}> = {
  managers: {name: "Managers", short: "MGR"}, foh: {name: "FOH", short: "FOH"}, boh: {name: "BOH", short: "BOH"},
};
const ORDER = ["managers", "foh", "boh"];
const JOINS: Record<string, string> = {foh: "New front-of-house hires join on their own.", boh: "New kitchen hires join on their own.", managers: "New managers join on their own."};
/** Up to three letters for a group's circle: "Opening crew" → "OC", "Sushi bar" → "SB", "Brunch" → "BRU". */
export function groupShort(channel: string, name: string): string {
  const start = STARTING[channel];
  if (start && start.name === name.trim()) return start.short;
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map(w => w[0]).join("").toUpperCase();
}
// Every column: change_id (a request card, 098) comes along once that update is in, and nothing breaks before it.
const COLS = "*";
export const dmKey = (a: string, b: string) => `dm:${[a, b].sort().join(":")}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, {hour: "numeric", minute: "2-digit"});
const dayOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, {weekday: "long", month: "short", day: "numeric"});

// The unread total, for the chat icon in the header.
export function useChatUnread(restaurantId: string | undefined, active: boolean) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!supabase || !restaurantId) return;
    let live = true;
    const load = () => void supabase!.rpc("chat_overview", {rid: restaurantId}).then(({data, error}) => {
      if (live && !error) setCount(((data ?? []) as Overview[]).reduce((n, c) => n + (c.unread || 0), 0));
    });
    load();
    const timer = window.setInterval(load, active ? 20000 : 60000);
    window.addEventListener("focus", load);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [restaurantId, active]);
  return count;
}

// start: a conversation to open straight away, from a tapped chat notification (Dec 2026).
export function TeamChat({restaurantId, userId, isManager, onUnread, start}: {restaurantId: string; userId: string; isManager: boolean; onUnread?: (n: number) => void; start?: string}) {
  const [people, setPeople] = useState<Person[]>([]);
  const [overview, setOverview] = useState<Overview[]>([]);
  const [open, setOpen] = useState<string | null>(start || null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [pinned, setPinned] = useState<Msg[]>([]);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState("");
  const [acting, setActing] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [groupList, setGroupList] = useState<Group[]>([]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState("");
  // The "+ New" menu (managers): New message or New group. Closes on a tap outside or Escape.
  const [newOpen, setNewOpen] = useState(false);
  const newRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!newOpen) return;
    const away = (e: Event) => { if (newRef.current && !newRef.current.contains(e.target as Node)) setNewOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setNewOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [newOpen]);
  // The photo open full screen, if any.
  const [viewing, setViewing] = useState<{url: string; caption: string} | null>(null);
  const [saving, setSaving] = useState(false);
  // Save photo: on a phone, the share sheet (Save Image puts it in Photos); elsewhere, a download (Gaby, Dec 16).
  async function savePhoto(url: string) {
    setSaving(true);
    try {
      const blob = await (await fetch(url)).blob();
      const name = `heat-photo-${new Date().toISOString().slice(0, 10)}.${blob.type.includes("png") ? "png" : "jpg"}`;
      const file = new File([blob], name, {type: blob.type || "image/jpeg"});
      // The green "Photo saved" pill, once the share sheet finishes (not if it is closed) or the download starts.
      const done = () => { setSaved(""); window.setTimeout(() => setSaved("Photo saved"), 0); };
      if (navigator.canShare?.({files: [file]})) { await navigator.share({files: [file]}).then(done, () => undefined); return; }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(file); link.download = name;
      document.body.appendChild(link); link.click(); link.remove(); done();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    } catch { setError("Couldn't save the photo. Try again."); }
    finally { setSaving(false); }
  }
  useEffect(() => {
    if (!viewing) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setViewing(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [viewing]);
  const [recording, setRecording] = useState<{started: number} | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const openRef = useRef<string | null>(null);
  openRef.current = open;
  // The cover and swap requests the open chat's cards show (098), by id, and the one being answered.
  const [changes, setChanges] = useState<Record<string, ShiftChange>>({});
  const [answering, setAnswering] = useState<string | null>(null);
  const hasRequests = msgs.some(m => m.kind === "request");
  const loadChanges = useCallback(async () => {
    if (!supabase) return;
    const {data, error} = await supabase.rpc("shift_change_list", {rid: restaurantId});
    if (!error) setChanges(Object.fromEntries(((data ?? []) as ShiftChange[]).map(c => [c.id, c])));
  }, [restaurantId]);
  useEffect(() => { if (hasRequests) void loadChanges(); }, [hasRequests, loadChanges]);
  // A card changes on its own when the request is answered, approved or cancelled (Realtime, 098; or the minute poll).
  const requestsOpen = useRef(false);
  requestsOpen.current = hasRequests;
  useLiveTable("shift_changes", restaurantId, () => { if (requestsOpen.current) void loadChanges(); });
  async function answerRequest(change: ShiftChange, call: "answer" | "cancel", accept = false) {
    if (!supabase) return;
    setAnswering(change.id); setError("");
    const res = call === "answer" ? await supabase.rpc("answer_shift_change", {change: change.id, accept}) : await supabase.rpc("cancel_shift_change", {change: change.id});
    setAnswering(null);
    if (res.error) { setError(res.error.message); return; }
    if (call === "answer") notify(accept ? "shift_change_pending" : "shift_change_declined", change.id);
    await loadChanges();
  }

  const explain = (e: unknown) => {
    const text = e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e);
    if (/chat_group|team_side/.test(text) && /PGRST20|42P01|42883|does not exist|schema cache/.test(text)) return "Chat groups need database update 083.";
    return /chat_|PGRST20|42P01|42883/.test(text) ? "The chat needs database update 064." : text;
  };
  const nameOf = useCallback((id: string | null) => people.find(p => p.user_id === id)?.name ?? "Team member", [people]);
  const roleOf = (id: string) => people.find(p => p.user_id === id)?.role ?? "";
  const groupOf = (ch: string) => groupList.find(g => g.channel === ch);
  const title = (ch: string) => ch.startsWith("dm:") ? nameOf(ch.split(":").slice(1).find(id => id !== userId) ?? null) : groupOf(ch)?.name ?? STARTING[ch]?.name ?? "Group";
  const shortOf = (ch: string) => groupShort(ch, title(ch));

  const loadOverview = useCallback(async () => {
    if (!supabase) return;
    const [res, groupRes] = await Promise.all([
      supabase.rpc("chat_overview", {rid: restaurantId}),
      supabase.from("chat_groups").select("id, channel, name, auto_side").eq("restaurant_id", restaurantId),
    ]);
    if (res.error) { setError(explain(res.error)); return; }
    if (groupRes.error) setError(explain(groupRes.error)); else setGroupList((groupRes.data ?? []) as Group[]);
    const rows = (res.data ?? []) as Overview[];
    setOverview(rows);
    onUnread?.(rows.reduce((n, c) => n + (c.channel === openRef.current ? 0 : c.unread || 0), 0));
  }, [restaurantId, onUnread]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("schedule_team", {rid: restaurantId}).then(({data}) => setPeople((data ?? []) as Person[]));
    void loadOverview();
  }, [restaurantId, loadOverview]);

  const markRead = useCallback(async (channel: string) => {
    await supabase?.from("chat_reads").upsert({restaurant_id: restaurantId, user_id: userId, channel, last_read_at: new Date().toISOString()}, {onConflict: "restaurant_id,user_id,channel"});
  }, [restaurantId, userId]);

  const loadChannel = useCallback(async (channel: string) => {
    if (!supabase) return;
    // A direct message you deleted for yourself shows only what came after (085).
    const cleared = channel.startsWith("dm:") ? (await supabase.from("chat_reads").select("cleared_at").eq("restaurant_id", restaurantId).eq("user_id", userId).eq("channel", channel).maybeSingle()).data?.cleared_at as string | null | undefined : null;
    let recentQuery = supabase.from("chat_messages").select(COLS).eq("restaurant_id", restaurantId).eq("channel", channel);
    if (cleared) recentQuery = recentQuery.gt("created_at", cleared);
    const [recent, pins] = await Promise.all([
      recentQuery.order("created_at", {ascending: false}).limit(150),
      supabase.from("chat_messages").select(COLS).eq("restaurant_id", restaurantId).eq("channel", channel).eq("pinned", true).order("created_at", {ascending: false}).limit(10),
    ]);
    if (recent.error) { setError(explain(recent.error)); return; }
    if (openRef.current !== channel) return;
    setMsgs(((recent.data ?? []) as Msg[]).reverse());
    setPinned((pins.data ?? []) as Msg[]);
    await markRead(channel);
    void loadOverview();
  }, [restaurantId, userId, markRead, loadOverview]);

  useEffect(() => { if (open) { setMsgs([]); setPinned([]); setActing(null); setNotice(false); setConfirmClear(false); void loadChannel(open); } }, [open, loadChannel]);

  // Live: new and deleted messages; a poll covers a dropped connection.
  useEffect(() => {
    if (!supabase) return;
    const sub = supabase.channel(`chat-${restaurantId}`)
      .on("postgres_changes", {event: "*", schema: "public", table: "chat_messages", filter: `restaurant_id=eq.${restaurantId}`}, payload => {
        const row = (payload.new ?? payload.old) as Partial<Msg>;
        if (row?.channel && row.channel === openRef.current) void loadChannel(row.channel); else void loadOverview();
      }).subscribe();
    const timer = window.setInterval(() => { if (openRef.current) void loadChannel(openRef.current); else void loadOverview(); }, 20000);
    return () => { void supabase!.removeChannel(sub); window.clearInterval(timer); };
  }, [restaurantId, loadChannel, loadOverview]);

  // Signed links for photos and voice notes.
  useEffect(() => {
    const missing = [...msgs, ...pinned].map(m => m.media_path).filter((p): p is string => !!p && !links[p]);
    if (!missing.length || !supabase) return;
    void supabase.storage.from("chat-media").createSignedUrls([...new Set(missing)], 3600).then(({data}) => {
      if (data) setLinks(l => ({...l, ...Object.fromEntries(data.filter(d => d.path && d.signedUrl).map(d => [d.path!, d.signedUrl as string]))}));
    });
  }, [msgs, pinned, links]);

  useEffect(() => { list.current?.scrollTo({top: list.current.scrollHeight}); }, [msgs.length, open]);
  // Request cards grow once their request loads; stay at the bottom then, unless the person scrolled up to read.
  const atBottom = useRef(true);
  useEffect(() => { if (atBottom.current) list.current?.scrollTo({top: list.current.scrollHeight}); }, [changes]);

  async function post(fields: Partial<Msg>) {
    if (!supabase || !open) return;
    setError("");
    const res = await supabase.from("chat_messages").insert({restaurant_id: restaurantId, channel: open, user_id: userId, is_notice: isManager && notice && !open.startsWith("dm:"), ...fields}).select("id, is_notice, channel").single();
    if (res.error) { setError(explain(res.error)); return false; }
    const made = res.data as {id: string; is_notice: boolean; channel: string};
    // Direct messages and notices reach phones; the rest show as unread.
    if (made.is_notice || made.channel.startsWith("dm:")) notify("chat_message", made.id);
    setNotice(false);
    await loadChannel(open);
    return true;
  }
  async function sendText(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    if (await post({kind: "text", body: text.slice(0, 2000)})) setDraft("");
    setBusy(false);
  }
  async function upload(file: Blob, ext: string, type: string) {
    const path = `${restaurantId}/${open}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase!.storage.from("chat-media").upload(path, file, {contentType: type, cacheControl: "31536000"});
    if (up.error) throw up.error;
    return path;
  }
  async function sendPhoto(file: File | undefined) {
    if (!file || !open || busy) return;
    setBusy(true); setError("");
    try {
      const shrunk = await shrinkPhoto(file);
      const ext = shrunk.type === "image/png" ? "png" : shrunk.type === "image/webp" ? "webp" : "jpg";
      const path = await upload(shrunk, ext, shrunk.type || "image/jpeg");
      await post({kind: "photo", media_path: path, body: draft.trim().slice(0, 2000)});
      setDraft("");
    } catch (e) { setError(explain(e)); }
    finally { setBusy(false); }
  }
  async function startVoice() {
    if (recording || busy) return;
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find(t => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";
      const rec = new MediaRecorder(stream, type ? {mimeType: type} : undefined);
      chunks.current = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
      recorder.current = rec;
      rec.start();
      setRecording({started: Date.now()});
      // At most two minutes.
      window.setTimeout(() => { if (recorder.current === rec && rec.state === "recording") void stopVoice(true); }, 120000);
    } catch { setError("The microphone isn't available. Allow it for HEAT in your browser or phone settings."); }
  }
  async function stopVoice(send: boolean) {
    const rec = recorder.current, started = recording?.started ?? Date.now();
    if (!rec) return;
    const done = new Promise<void>(resolve => { rec.onstop = () => resolve(); });
    rec.stop(); rec.stream.getTracks().forEach(t => t.stop());
    await done;
    recorder.current = null; setRecording(null);
    if (!send || !chunks.current.length) return;
    setBusy(true);
    try {
      const type = (rec.mimeType || "audio/webm").split(";")[0];
      const blob = new Blob(chunks.current, {type});
      const path = await upload(blob, type === "audio/mp4" ? "m4a" : "webm", type);
      await post({kind: "voice", media_path: path, duration_s: Math.min(600, Math.round((Date.now() - started) / 1000))});
    } catch (e) { setError(explain(e)); }
    finally { setBusy(false); }
  }
  async function setPin(m: Msg, on: boolean) {
    const res = await supabase!.rpc("chat_set_pinned", {message_id: m.id, on_off: on});
    if (res.error) setError(explain(res.error)); else { setActing(null); await loadChannel(m.channel); }
  }
  // Deletes the whole direct message conversation, for both people.
  // Delete for me (085): the conversation leaves your list; the other person keeps it.
  async function clearConversation(channel: string) {
    const now = new Date().toISOString();
    const res = await supabase!.from("chat_reads").upsert({restaurant_id: restaurantId, user_id: userId, channel, last_read_at: now, cleared_at: now}, {onConflict: "restaurant_id,user_id,channel"});
    if (res.error) { setError(explain(res.error)); return; }
    setConfirmClear(false); setOpen(null); await loadOverview();
  }
  async function remove(m: Msg) {
    const res = await supabase!.from("chat_messages").delete().eq("id", m.id);
    if (res.error) setError(explain(res.error)); else { setActing(null); await loadChannel(m.channel); }
  }

  function newMessage() { setEditing(null); setPicking(true); setOpen(null); setQuery(""); }

  // ── Groups (managers) ──
  async function editGroup(group: Group | null) {
    if (!supabase) return;
    setError(""); setSaved(""); setConfirmDelete(false); setQuery("");
    const res = await supabase.rpc("chat_group_people", {rid: restaurantId, gid: group?.id ?? null});
    if (res.error) { setError(explain(res.error)); return; }
    const team = (res.data ?? []) as Teammate[];
    setPicking(false);
    setEditing({id: group?.id ?? null, channel: group?.channel ?? null, name: group?.name ?? "", autoSide: group?.auto_side ?? null, team, picked: new Set(team.filter(t => t.in_group).map(t => t.user_id))});
  }
  function pick(ids: string[], on: boolean) {
    setEditing(e => { if (!e) return e; const picked = new Set(e.picked); ids.forEach(id => on ? picked.add(id) : picked.delete(id)); return {...e, picked}; });
  }
  async function saveGroup(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !editing || busy) return;
    const name = editing.name.trim();
    if (!name) { setError("Give the group a name."); return; }
    setBusy(true); setError("");
    const res = await supabase.rpc("chat_group_save", {rid: restaurantId, gid: editing.id, group_name: name, people: [...editing.picked]});
    setBusy(false);
    if (res.error) { setError(explain(res.error)); return; }
    setEditing(null);
    await loadOverview();
    setOpen(res.data as string);
    setSaved(`Saved “${name}”.`);
  }
  async function deleteGroup() {
    if (!supabase || !editing?.id || busy) return;
    setBusy(true); setError("");
    const res = await supabase.rpc("chat_group_delete", {rid: restaurantId, gid: editing.id});
    setBusy(false);
    if (res.error) { setError(explain(res.error)); return; }
    const name = editing.name;
    setEditing(null); setConfirmDelete(false); setOpen(null);
    await loadOverview();
    setSaved(`Deleted “${name}”.`);
  }
  const groupEditor = (ed: Editing) => {
    const named = ed.team.map(t => ({...t, name: nameOf(t.user_id), role: roleOf(t.user_id)}))
      .sort((a, b) => Number(b.is_manager) - Number(a.is_manager) || a.name.localeCompare(b.name));
    const shown = named.filter(t => !query.trim() || `${t.name} ${t.role}`.toLowerCase().includes(query.trim().toLowerCase()));
    const sides: [string, string[]][] = [
      ["FOH", named.filter(t => !t.kitchen && !t.is_manager).map(t => t.user_id)],
      ["BOH", named.filter(t => t.kitchen && !t.is_manager).map(t => t.user_id)],
      ["Managers", named.filter(t => t.is_manager).map(t => t.user_id)],
      ["Everyone", named.map(t => t.user_id)],
    ];
    const back = () => { setEditing(null); setConfirmDelete(false); setError(""); };
    return <section className="tc-chat" aria-label={ed.id ? "Edit group" : "New group"}>
      <div className="tc-head"><button type="button" className="btn secondary tc-back" onClick={back}><ArrowLeft size={16} aria-hidden="true" />{ed.channel && open === ed.channel ? <span data-no-translate>{ed.name || title(ed.channel)}</span> : "Chats"}</button><b>{ed.id ? "Edit group" : "New group"}</b></div>
      <form className="tc-edit" onSubmit={saveGroup}>
        <div className="tc-edit-body">
          <label className="tc-field"><span className="tc-label">Name</span>
            <input id="tc-group-name" className="tc-input" value={ed.name} maxLength={40} placeholder="e.g. Opening crew" autoComplete="off" onChange={e => { const name = e.target.value; setEditing(x => x && {...x, name}); }} /></label>
          <div className="tc-field"><span className="tc-label">Add a whole side</span>
            <div className="tc-sides">{sides.filter(([, ids]) => ids.length).map(([label, ids]) => <button key={label} type="button" className="btn secondary" onClick={() => pick(ids, true)}><Plus size={13} aria-hidden="true" />{label}</button>)}</div></div>
          <div className="tc-field"><span className="tc-label">People · {ed.picked.size}</span>
            <label className="tc-search tc-search-in"><Search size={16} aria-hidden="true" /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search the team" autoComplete="off" /></label>
            <div className="tc-people">
              {shown.map(t => { const on = ed.picked.has(t.user_id); return <button key={t.user_id} type="button" className="tc-person" aria-pressed={on} onClick={() => pick([t.user_id], !on)}>
                <span className="tc-av" aria-hidden="true" data-no-translate>{t.name.trim()[0]?.toUpperCase()}</span>
                <span className="tc-what"><b data-no-translate>{t.name}</b><small data-no-translate>{t.role}</small></span>
                <span className="tc-tick" aria-hidden="true">{on && <Check size={14} strokeWidth={3} />}</span>
              </button>; })}
              {!shown.length && <p className="tc-note">Nobody matches.</p>}
            </div>
            <p className="tc-hint">{ed.autoSide ? `${JOINS[ed.autoSide] ?? ""} ` : ""}Managers can open every group. Take someone out and they stop seeing the group and its messages.</p></div>
          {ed.id && !confirmDelete && <div><button type="button" className="btn secondary card-admin-danger" onClick={() => setConfirmDelete(true)}><Trash2 size={13} aria-hidden="true" />Delete group</button></div>}
          {ed.id && confirmDelete && <div className="tc-confirm tc-confirm-box" role="alert">
            <span>Delete “<span data-no-translate>{ed.name || title(ed.channel ?? "")}</span>”? Its messages, photos and voice notes go for everyone. This can't be undone.</span>
            <span className="tc-actions"><button type="button" className="btn secondary" onClick={() => setConfirmDelete(false)}>Keep</button>
              <button type="button" className="btn secondary card-admin-danger" disabled={busy} onClick={() => void deleteGroup()}><Trash2 size={13} aria-hidden="true" />Delete group</button></span>
          </div>}
          {error && <p className="notice tc-error" role="alert">{error}</p>}
        </div>
        <div className="tc-edit-foot"><button type="button" className="btn secondary" onClick={back}>Cancel</button><button type="submit" className="btn" disabled={busy || !ed.name.trim()}>{ed.id ? "Save" : "Create group"}</button></div>
      </form>
    </section>;
  };

  // On a phone, an open chat fills the space under the top bar and the page behind it can't move (Gaby, Dec 16:
  // the whole page slid and bounced). It follows the visible screen, so the message box sits on the keyboard.
  const opened = !!(open || picking || editing);
  useEffect(() => {
    const root = document.documentElement, vv = window.visualViewport;
    if (!opened || !window.matchMedia("(max-width: 760px)").matches) return;
    const fit = () => {
      settlePage();
      const offset = vv?.offsetTop ?? 0, visible = vv?.height ?? window.innerHeight;
      const head = document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
      const top = Math.max(head, offset, 0);
      root.style.setProperty("--tc-top", `${top}px`);
      root.style.setProperty("--tc-height", `${Math.max(240, offset + visible - top)}px`);
    };
    fit();
    root.classList.add("tc-phone-open");
    vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit); window.addEventListener("resize", fit);
    // The keyboard takes a moment to slide away after the box lets go.
    let later = 0;
    const left = () => { window.clearTimeout(later); later = window.setTimeout(fit, 350); };
    document.addEventListener("focusout", left);
    return () => {
      window.clearTimeout(later); document.removeEventListener("focusout", left);
      vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); window.removeEventListener("resize", fit);
      root.classList.remove("tc-phone-open"); root.style.removeProperty("--tc-top"); root.style.removeProperty("--tc-height");
    };
  }, [opened]);

  const rank = (ch: string) => { const i = ORDER.indexOf(ch); return i < 0 ? ORDER.length : i; };
  const groups = overview.filter(o => !o.channel.startsWith("dm:")).sort((a, b) => rank(a.channel) - rank(b.channel) || title(a.channel).localeCompare(title(b.channel)));
  const dms = overview.filter(o => o.channel.startsWith("dm:")).sort((a, b) => (b.last_at ?? "").localeCompare(a.last_at ?? ""));
  const preview = (o: Overview) => !o.last_at ? "No messages yet" : `${o.last_user === userId ? "You" : nameOf(o.last_user)}: ${o.last_kind === "photo" ? "Photo" : o.last_kind === "voice" ? "Voice note" : o.last_kind === "request" ? requestPreview(o.last_body) : o.last_body ?? ""}`;
  const others = useMemo(() => people.filter(p => p.user_id !== userId && (!query.trim() || `${p.name} ${p.role}`.toLowerCase().includes(query.trim().toLowerCase()))), [people, userId, query]);
  // Your own messages; in a direct message, any message (it's between the two of you, 065); a manager, any in a group chat.
  const canAct = (m: Msg) => m.user_id === userId || m.channel.startsWith("dm:") || (isManager && !m.channel.startsWith("dm:"));

  const row = (o: Overview) => <button key={o.channel} type="button" className="tc-ch" aria-current={open === o.channel} onClick={() => { setPicking(false); setEditing(null); setOpen(o.channel); }}>
    <span className={`tc-ico${o.channel.startsWith("dm:") ? " dm" : ""}`} data-no-translate>{o.channel.startsWith("dm:") ? title(o.channel).trim()[0]?.toUpperCase() : shortOf(o.channel)}</span>
    <span className="tc-what"><b data-no-translate={o.channel.startsWith("dm:") || groupOf(o.channel) ? true : undefined}>{title(o.channel)}</b><small data-no-translate>{preview(o)}</small></span>
    <span className="tc-meta">{o.last_at ? clock(o.last_at) : ""}{o.unread > 0 && open !== o.channel && <span className="tc-unread">{o.unread}</span>}</span>
  </button>;

  let lastDay = "";
  // Only the newest request still waiting on you gets the cobalt button (one primary per screen).
  const newestAsked = [...msgs].reverse().map(m => m.kind === "request" && m.change_id ? changes[m.change_id] : undefined)
    .find(c => c && c.status === "asked" && c.taker_id === userId)?.id;
  return <section className={`tc${open || picking || editing ? " opened" : ""}`} aria-label="Team chat">
    <aside className="tc-list" aria-label="Chats">
      <div className="tc-list-head"><h1>Chat</h1>
        {/* One "+ New": managers choose New message or New group; everyone else goes straight to a new message. */}
        <span className="tc-new" ref={newRef}>
          <button type="button" className="btn secondary" aria-haspopup={isManager ? "menu" : undefined} aria-expanded={isManager ? newOpen : undefined}
            onClick={() => isManager ? setNewOpen(o => !o) : newMessage()}><Plus size={14} aria-hidden="true" />New</button>
          {isManager && newOpen && <span className="tc-new-menu" role="menu" aria-label="New">
            <button type="button" role="menuitem" onClick={() => { setNewOpen(false); newMessage(); }}><MessageSquare size={16} aria-hidden="true" />New message</button>
            <button type="button" role="menuitem" onClick={() => { setNewOpen(false); void editGroup(null); }}><Users size={16} aria-hidden="true" />New group</button>
          </span>}
        </span></div>
      {error && !open && <p className="notice tc-error" role="alert">{error}</p>}
      {groups.length > 0 && <p className="tc-sub">Groups</p>}
      {groups.map(row)}
      {!groups.length && isManager && <p className="tc-note">No groups yet. Make one with New group.</p>}
      {dms.length > 0 && <p className="tc-sub">Direct messages</p>}
      {dms.map(row)}
      <p className="tc-note">Messages go after 30 days. Pinned messages stay.</p>
    </aside>

    <Notice text={saved} />
    {editing ? groupEditor(editing) : picking && !open ? <section className="tc-chat" aria-label="New message">
      <div className="tc-head"><button type="button" className="btn secondary tc-back" onClick={() => setPicking(false)}><ArrowLeft size={16} aria-hidden="true" />Chats</button><b>New message</b></div>
      <div className="tc-pick">
        <label className="tc-search"><Search size={16} aria-hidden="true" /><input id="tc-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search the team" autoComplete="off" /></label>
        {others.map(p => <button key={p.user_id} type="button" className="tc-ch" onClick={() => { setPicking(false); setOpen(dmKey(userId, p.user_id)); }}>
          <span className="tc-ico dm" data-no-translate>{p.name.trim()[0]?.toUpperCase()}</span>
          <span className="tc-what"><b data-no-translate>{p.name}</b><small data-no-translate>{p.role}</small></span>
        </button>)}
      </div>
    </section> : open ? <section className="tc-chat" aria-label={title(open)}>
      <div className="tc-head">
        <button type="button" className="btn secondary tc-back" onClick={() => { setOpen(null); void loadOverview(); }}><ArrowLeft size={16} aria-hidden="true" />Chats</button>
        <span className={`tc-ico${open.startsWith("dm:") ? " dm" : ""}`} data-no-translate>{open.startsWith("dm:") ? title(open).trim()[0]?.toUpperCase() : shortOf(open)}</span>
        <span className="tc-what"><b data-no-translate={open.startsWith("dm:") || groupOf(open) ? true : undefined}>{title(open)}</b><small>{open.startsWith("dm:") ? "Direct message" : "Group"}</small></span>
        {isManager && groupOf(open) && <button type="button" className="icon-chip tc-clear" aria-label="Edit group" title="Edit group" onClick={() => void editGroup(groupOf(open)!)}><Pencil size={14} /></button>}
        {open.startsWith("dm:") && msgs.length > 0 && !confirmClear && <button type="button" className="icon-chip tc-clear" aria-label="Delete conversation" title="Delete conversation" onClick={() => setConfirmClear(true)}><Trash2 size={14} /></button>}
      </div>
      {confirmClear && <div className="tc-confirm" role="alert">
        <span>{`Delete this conversation for you? ${title(open)} still has it.`}</span>
        <span className="tc-actions"><button type="button" className="btn secondary" onClick={() => setConfirmClear(false)}>Keep</button>
          <button type="button" className="btn secondary card-admin-danger" onClick={() => void clearConversation(open)}><Trash2 size={13} aria-hidden="true" />Delete for me</button></span>
      </div>}
      {pinned.length > 0 && <div className="tc-pins">{pinned.slice(0, 3).map(p => <p key={p.id}><Pin size={13} aria-hidden="true" /><span data-no-translate>{p.kind === "text" ? p.body : p.kind === "photo" ? (p.body || "Photo") : "Voice note"}</span></p>)}</div>}
      <div className="tc-msgs" ref={list} aria-live="polite" onScroll={e => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        {!msgs.length && <p className="tc-empty">No messages yet. Say hello.</p>}
        {msgs.map(m => {
          const day = dayOf(m.created_at), showDay = day !== lastDay; lastDay = day;
          const mine = m.user_id === userId, url = m.media_path ? links[m.media_path] : "";
          // A request card (098): the request itself, answered or cancelled right here.
          if (m.kind === "request") {
            const change = m.change_id ? changes[m.change_id] : undefined;
            return <div key={m.id}>
              {showDay && <p className="tc-day" data-no-translate><span>{day}</span></p>}
              <div className={`tc-msg tc-msg-req${mine ? " me" : ""}`}>
                {!mine && <span className="tc-av" aria-hidden="true" data-no-translate>{nameOf(m.user_id).trim()[0]?.toUpperCase()}</span>}
                <RequestCard kind={m.body} change={change} mine={mine} time={clock(m.created_at)} busy={answering === change?.id} primary={!!change && change.id === newestAsked}
                  onAnswer={accept => change && void answerRequest(change, "answer", accept)} onCancel={() => change && void answerRequest(change, "cancel")} />
              </div>
            </div>;
          }
          return <div key={m.id}>
            {showDay && <p className="tc-day" data-no-translate><span>{day}</span></p>}
            <div className={`tc-msg${mine ? " me" : ""}`}>
              {!mine && <span className="tc-av" aria-hidden="true" data-no-translate>{nameOf(m.user_id).trim()[0]?.toUpperCase()}</span>}
              <div className={`tc-bubble${m.is_notice ? " notice" : ""}${canAct(m) ? " can-act" : ""}`} title={canAct(m) ? "Tap for options" : undefined} onClick={() => canAct(m) ? setActing(a => a === m.id ? null : m.id) : undefined}>
                {m.is_notice && <span className="tc-kind">Notice</span>}
                {!mine && <p className="tc-from"><b data-no-translate>{nameOf(m.user_id)}</b><span data-no-translate>{roleOf(m.user_id)}</span></p>}
                {m.kind === "photo" && (url ? <button type="button" className="tc-photo-open" aria-label="See the photo full size" onClick={e => { e.stopPropagation(); setViewing({url, caption: m.body}); }}><img src={url} alt="Photo" className="tc-photo" /></button> : <span className="tc-loading">Photo</span>)}
                {m.kind === "voice" && (url ? <audio controls preload="none" src={url} className="tc-audio" /> : <span className="tc-loading">Voice note</span>)}
                {m.body && <p className="tc-text" data-no-translate>{m.body}</p>}
                <p className="tc-time">{clock(m.created_at)}{m.pinned ? " · " : ""}{m.pinned && <span>Pinned</span>}{m.kind === "voice" && m.duration_s ? ` · ${m.duration_s}s` : ""}</p>
                {acting === m.id && <div className="tc-actions" onClick={e => e.stopPropagation()}>
                  {isManager && !m.channel.startsWith("dm:") && <button type="button" className="btn secondary" onClick={() => void setPin(m, !m.pinned)}><Pin size={13} aria-hidden="true" />{m.pinned ? "Unpin" : "Pin"}</button>}
                  {canAct(m) && <button type="button" className="btn secondary" onClick={() => void remove(m)}><Trash2 size={13} aria-hidden="true" />Delete</button>}
                </div>}
              </div>
            </div>
          </div>;
        })}
      </div>
      {error && <p className="notice tc-error" role="alert">{error}</p>}
      <form className="tc-composer" onSubmit={sendText}>
        {recording ? <>
          <span className="tc-rec" role="status"><span className="tc-rec-dot" aria-hidden="true" />Recording…</span>
          <button type="button" className="btn secondary" onClick={() => void stopVoice(false)}><X size={14} aria-hidden="true" />Cancel</button>
          <button type="button" className="btn" onClick={() => void stopVoice(true)}><Square size={12} aria-hidden="true" />Send voice note</button>
        </> : <>
          {/* Photo and voice sit inside the message box, as thin grey icons. */}
          <span className="tc-box">
            <label className="tc-icon" title="Send a photo" aria-label="Send a photo"><ImageIcon size={19} strokeWidth={1.75} aria-hidden="true" /><input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={e => { void sendPhoto(e.target.files?.[0]); e.target.value = ""; }} /></label>
            <input id="tc-draft" className="tc-input" value={draft} maxLength={2000} onChange={e => setDraft(e.target.value)} placeholder="Write a message" autoComplete="off" />
            <button type="button" className="tc-icon" title="Record a voice note" aria-label="Record a voice note" disabled={busy} onClick={() => void startVoice()}><Mic size={19} strokeWidth={1.75} aria-hidden="true" /></button>
          </span>
          {isManager && !open.startsWith("dm:") && <button type="button" className="tc-notice-chip" aria-pressed={notice} onClick={() => setNotice(n => !n)} title="Notices reach everyone's phone">Notice</button>}
          <button type="submit" className="tc-send-round" aria-label="Send" title="Send" disabled={busy || !draft.trim()}><ArrowUp size={18} strokeWidth={2.25} aria-hidden="true" /></button>
        </>}
      </form>
    </section> : <section className="tc-chat tc-none" aria-label="No chat open"><p className="muted">Pick a chat, or start a direct message.</p></section>}
    {viewing && <div className="tc-viewer" role="dialog" aria-modal="true" aria-label="Photo" onClick={() => setViewing(null)}>
      <button type="button" className="tc-viewer-close" aria-label="Close the photo" autoFocus onClick={() => setViewing(null)}><X size={20} /></button>
      <img src={viewing.url} alt={viewing.caption || "Photo"} onClick={e => e.stopPropagation()} />
      {viewing.caption && <p className="tc-viewer-caption" data-no-translate onClick={e => e.stopPropagation()}>{viewing.caption}</p>}
      <button type="button" className="btn secondary tc-viewer-save" disabled={saving} onClick={e => { e.stopPropagation(); void savePhoto(viewing.url); }}><Download size={14} aria-hidden="true" />{saving ? "Saving…" : "Save photo"}</button>
    </div>}
  </section>;
}

// "New messages" on Home (mockup docs/mockups/horario-chat-mejoras.html): unread direct messages, who wrote
// and their last line, newest first. Three at most, then a link to Chat. Nothing shows when all are read.
export function NewMessages({restaurantId, userId, onOpen}: {restaurantId: string; userId: string; onOpen: (channel?: string) => void}) {
  const [rows, setRows] = useState<Overview[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    const load = () => void supabase!.rpc("chat_overview", {rid: restaurantId}).then(({data, error}) => {
      if (live && !error) setRows(((data ?? []) as Overview[]).filter(o => o.channel.startsWith("dm:") && o.unread > 0 && o.last_at)
        .sort((a, b) => Date.parse(b.last_at!) - Date.parse(a.last_at!)));
    });
    load();
    void supabase.rpc("schedule_team", {rid: restaurantId}).then(({data}) => { if (live) setPeople((data ?? []) as Person[]); });
    const timer = window.setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => { live = false; window.clearInterval(timer); window.removeEventListener("focus", load); };
  }, [restaurantId]);
  if (!rows.length) return null;
  const nameOf = (ch: string) => { const id = ch.split(":").slice(1).find(x => x !== userId); return people.find(p => p.user_id === id)?.name || "Team member"; };
  const total = rows.reduce((n, o) => n + o.unread, 0);
  const when = (iso: string) => {
    const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const days = Math.round((day(new Date()) - day(new Date(iso))) / 86400000);
    return days <= 0 ? clock(iso) : days === 1 ? "Yesterday" : new Date(iso).toLocaleDateString("en-US", {weekday: "short"});
  };
  const initials = (name: string) => { const parts = name.trim().split(/\s+/).filter(Boolean); return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase(); };
  return <section className="nm" aria-label="New messages">
    <span className="section-chip">{`New messages · ${total}`}</span>
    <ul className="nm-list">
      {rows.slice(0, 3).map(o => { const name = nameOf(o.channel); return <li key={o.channel}><button type="button" onClick={() => onOpen(o.channel)}>
        <span className="nm-av" aria-hidden="true">{initials(name)}</span>
        <span className="nm-text"><b>{name}</b><small>{o.last_kind === "photo" ? "Photo" : o.last_kind === "voice" ? "Voice note" : o.last_kind === "request" ? requestPreview(o.last_body) : o.last_body ?? ""}</small></span>
        <span className="nm-meta"><small>{when(o.last_at!)}</small><span className="nm-dot" aria-label={o.unread === 1 ? "1 unread" : `${o.unread} unread`}>{o.unread}</span></span>
      </button></li>; })}
      {rows.length > 3 && <li><button type="button" className="nm-more" onClick={() => onOpen()}>See all in Chat<span aria-hidden="true"> ›</span></button></li>}
    </ul>
  </section>;
}
