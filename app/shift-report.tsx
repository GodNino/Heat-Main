"use client";
// The end-of-shift report: what used to be a free-text message to the GM, operations manager,
// managers and owners. HEAT fills in what it already knows; the manager adds the night in a few taps,
// and submitting saves it here and emails it (see app/api/shift-report/route.ts).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Restaurant } from "@/lib/menu";
import { ISSUE_KINDS, MOODS, SERVICES, URGENT_KINDS, change, compTotal, hasItem, heatLines, issueTitle, joinShoutouts, money, serviceDate, serviceDay, splitShoutouts, toggleItem, weekBefore, type FromHeat, type IssueKind, type Mood, type ShiftReport } from "@/lib/shift-report";
import { chipsFor, readServices, servicesOn, serviceToReport, type ServiceSettings } from "@/lib/services";
import type { Organization } from "./locations";
import { shiftReportSheet } from "@/lib/sheets";
import { Field, Notice, PageEyebrow, SectionInfo } from "./ui";
import { notify } from "./notifications";
import { DownloadSheet } from "./sheet-download";
import { AttachFiles, ReportAttachments, listReportFiles, noFiles, removeReportFiles, saveReportFiles, type FileChanges, type StoredFile } from "./report-files";

type Tab = "tonight" | "past" | "recipients";

export function ShiftReports({restaurant, restaurants, brand, ownsBrand, canWrite, canManageRecipients, setMessage, initialTab}: {
  initialTab?: Tab;
  restaurant: Restaurant;
  restaurants: Restaurant[];
  brand?: Organization;
  ownsBrand: boolean;
  canWrite: boolean;
  canManageRecipients: boolean;
  setMessage: (text: string) => void;
}) {
  const [tab, setTab] = useState<Tab>(initialTab === "recipients" && canWrite ? "tonight" : initialTab ?? (canWrite ? "tonight" : "past"));
  const tabs: [Tab, string][] = [
    ...(canWrite ? [["tonight", "Tonight's report"] as [Tab, string]] : []),
    ["past", "Past reports"],
    // Whoever writes the report changes who gets it from beside the Submit button.
    ...(canManageRecipients && !canWrite ? [["recipients", "Who gets it"] as [Tab, string]] : []),
  ];
  return <section className={`mx-auto max-w-3xl${tab === "past" ? " report-wide" : ""}`}>
    <PageEyebrow>{`Shift report · ${restaurant.name}`}</PageEyebrow>
    <h1 className="mt-3 mb-5 text-2xl font-semibold">Shift report</h1>
    {tabs.length > 1 && <div className="category-tabs mb-5" role="group" aria-label="Shift report">
      {tabs.map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}
    </div>}
    {tab === "tonight" && <TonightReport restaurant={restaurant} canManageRecipients={canManageRecipients} setMessage={setMessage} onSent={() => setTab("past")} />}
    {tab === "past" && <PastReports restaurant={restaurant} restaurants={restaurants} brand={ownsBrand ? brand : undefined} canEdit={canWrite || canManageRecipients} canDeleteAny={canManageRecipients} canWrite={canWrite} setMessage={setMessage} />}
    {tab === "recipients" && <Recipients restaurant={restaurant} />}
  </section>;
}

const dayOf = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };

// What a manager types into a report: the same fields for tonight's and for correcting a past one.
type ReportValues = {label: string; mood: Mood | ""; covers: string; sales: string; issues: {kind: IssueKind; note: string; comp?: string}[]; low_stock: string; shoutouts: string; next_shift: string; notes: string};
const emptyReport = (label: string): ReportValues => ({label, mood: "", covers: "", sales: "", issues: [], low_stock: "", shoutouts: "", next_shift: "", notes: ""});
const valuesOf = (report: ShiftReport): ReportValues => ({
  label: report.label, mood: report.mood, covers: report.covers === null ? "" : String(report.covers), sales: report.sales === null ? "" : String(report.sales),
  issues: report.issues.map(i => ({kind: i.kind, note: i.note, comp: Number(i.comp) > 0 ? String(i.comp) : ""})), low_stock: report.low_stock, shoutouts: report.shoutouts, next_shift: report.next_shift, notes: report.notes,
});
const payload = (v: ReportValues) => ({
  label: v.label, mood: v.mood, covers: v.covers.trim(), sales: v.sales.trim(),
  // A comp only goes with a guest complaint, and only when it's a real amount.
  issues: v.issues.map(i => ({kind: i.kind, note: i.note.trim(), ...(i.kind === "complaint" && Number(i.comp) > 0 ? {comp: Math.round(Number(i.comp) * 100) / 100} : {})})),
  low_stock: v.low_stock.trim(), shoutouts: v.shoutouts.trim(), next_shift: v.next_shift.trim(), notes: v.notes.trim(),
});

// A box that folds to one line: its title, what's inside (or "Tap to add"), and a count.
// The summary comes in parts so each one can be translated on its own.
const firstLine = (text: string) => text.trim().split("\n")[0];
const listCount = (text: string) => text.split(/[,\n]/).map(part => part.trim()).filter(Boolean).length;
function FoldBox({id, title, summary, count, children}: {id: string; title: string; summary: string[]; count?: number; children: ReactNode}) {
  const [open, setOpen] = useState(false);
  return <div className={`panel dash-panel report-box${open ? " open" : ""}`}>
    <button type="button" className="report-box-head" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <span className="report-box-text">
        <b>{title}</b>
        <small>{summary.map((part, i) => <span key={i}>{i > 0 && " · "}<span>{part}</span></span>)}</small>
      </span>
      {!!count && <span className="report-box-count">{count}</span>}
      <ChevronDown size={18} aria-hidden="true" />
    </button>
    {open && <div id={id} className="report-box-body">{children}</div>}
  </div>;
}

// Urgent flags first, so an allergy incident or an injury is never one tap too far.
const FLAG_ORDER: IssueKind[] = [...URGENT_KINDS, ...(Object.keys(ISSUE_KINDS) as IssueKind[]).filter(kind => !URGENT_KINDS.includes(kind))];

// "▲ 14% vs last Thu (162)": the line under covers and sales, when last week has the same service.
function Compare({now, before, unit, extra}: {now: string; before: number | null | undefined; unit: (n: number) => string; extra?: string}) {
  const value = Number(now);
  const moved = now.trim() && value > 0 ? change(value, before) : null;
  if (!moved && !extra) return null;
  return <p className="report-compare">
    {extra}{extra && moved ? " · " : ""}
    {moved && <><b className={moved.pct >= 0 ? "up" : "down"}>{moved.text}</b>{` vs last week (${unit(before!)})`}</>}
  </p>;
}

function ReportForm({initial, choices, before, after, files, busy, error, submitText, footer, sendTo, onSubmit, onCancel, onChange, status, lastWeek, lowStock = [], people = []}: {
  // The services to offer; left out (correcting a past report), all of them.
  choices?: readonly string[];
  initial: ReportValues; before?: ReactNode; after?: ReactNode; files?: ReactNode; busy: boolean; error: string; submitText: (label: string) => string; footer?: string;
  // Who the report goes to, shown next to the button.
  sendTo?: ReactNode;
  onSubmit: (values: ReportValues) => void; onCancel?: () => void;
  // Every change, so the screen can keep a draft on this device.
  onChange?: (values: ReportValues) => void;
  // A line above the form: when the draft was saved, or when the report was sent.
  status?: ReactNode;
  // The same day last week, to put tonight's numbers in context.
  lastWeek?: ShiftReport[];
  // Suggestions: what pre-shift marked low or 86'd, and who was on the floor.
  lowStock?: string[]; people?: string[];
}) {
  const [v, setV] = useState<ReportValues>(initial);
  const set = (change: Partial<ReportValues>) => setV(current => ({...current, ...change}));
  useEffect(() => { onChange?.(v); }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  // A flag is on once: tapping it again takes it off while it's still empty, or goes to its note.
  const flag = (kind: IssueKind) => {
    const at = v.issues.findIndex(issue => issue.kind === kind);
    if (at < 0) return set({issues: [...v.issues, {kind, note: "", comp: ""}]});
    if (!v.issues[at].note.trim() && !v.issues[at].comp) return set({issues: v.issues.filter((_, i) => i !== at)});
    document.getElementById(`report-issue-${at}`)?.focus();
  };
  const setIssue = (index: number, change: Partial<ReportValues["issues"][number]>) => set({issues: v.issues.map((item, i) => i === index ? {...item, ...change} : item)});
  const offered: readonly string[] = choices ?? SERVICES;
  const services = offered.includes(v.label) ? offered : [v.label, ...offered];
  const last = lastWeek?.find(report => report.label === v.label);
  const covers = Number(v.covers), sales = Number(v.sales);
  const perCover = covers > 0 && sales > 0 ? `${money(sales / covers)} a cover` : undefined;
  // Shout-outs: names from who was on the floor (plus any already in the text), and the why.
  const roster = [...new Set([...people, ...splitShoutouts(initial.shoutouts, people).names])];
  const shout = splitShoutouts(v.shoutouts, roster);
  const [whyText, setWhyText] = useState(shout.why);
  const setWhy = (why: string) => { setWhyText(why); setV(current => ({...current, shoutouts: joinShoutouts(splitShoutouts(current.shoutouts, roster).names, why)})); };
  const toggleName = (name: string) => setV(current => {
    const names = splitShoutouts(current.shoutouts, roster).names;
    return {...current, shoutouts: joinShoutouts(names.includes(name) ? names.filter(n => n !== name) : [...names, name], whyText)};
  });
  const [moreOpen, setMoreOpen] = useState(initial.notes !== "");
  return <form className="report-form" onSubmit={event => {event.preventDefault(); onSubmit(v);}}>
    {status && <div className="report-status" role="status">{status}</div>}
    {before}
    <div className="panel dash-panel">
      <p className="report-label">How did the night go? <span className="report-req">Required</span></p>
      <div className="report-mood" role="radiogroup" aria-label="How did the night go?">
        {(Object.keys(MOODS) as Mood[]).map(key => <button key={key} type="button" role="radio" aria-checked={v.mood === key} aria-pressed={v.mood === key} onClick={() => set({mood: key})}>{MOODS[key]}</button>)}
      </div>
      <div className="report-service">
        <div className="category-tabs" role="radiogroup" aria-label="Service">{services.map(s => <button key={s} type="button" role="radio" aria-checked={v.label === s} aria-pressed={v.label === s} onClick={() => set({label: s})}>{s}</button>)}</div>
      </div>
      <div className="report-row report-row-2">
        <div>
          <Field label="Covers"><input id="report-covers" type="number" inputMode="numeric" min={0} max={100000} placeholder="e.g. 180" value={v.covers} onChange={e => set({covers: e.target.value})} /></Field>
          <Compare now={v.covers} before={last?.covers} unit={n => String(n)} />
        </div>
        <div>
          <Field label="Sales (optional)"><input id="report-sales" type="number" inputMode="decimal" min={0} step="0.01" placeholder="e.g. 14250" value={v.sales} onChange={e => set({sales: e.target.value})} /></Field>
          <Compare now={v.sales} before={last?.sales === null || last?.sales === undefined ? null : Number(last.sales)} unit={n => money(n) ?? ""} extra={perCover} />
        </div>
      </div>
    </div>

    <div className="panel dash-panel">
      <SectionInfo heading="Anything to flag?">Tap what happened and add a line. Allergy incidents and injuries mark the report urgent.</SectionInfo>
      <div className="report-chips report-flags">{FLAG_ORDER.map(kind => {
        const on = v.issues.some(issue => issue.kind === kind);
        const urgent = URGENT_KINDS.includes(kind);
        return <button key={kind} type="button" className={`btn secondary${on ? " report-flag-on" : ""}${urgent ? " report-flag-urgent" : ""}`} aria-pressed={on} onClick={() => flag(kind)}>
          {on ? <Check size={14} /> : <Plus size={14} />}<span>{ISSUE_KINDS[kind]}</span>{urgent && <small>Urgent</small>}
        </button>;
      })}</div>
      {v.issues.map((issue, index) => <div key={index} className="report-issue">
        <div className="flex items-center gap-2">
          <b className="text-sm">{ISSUE_KINDS[issue.kind]}</b>
          {URGENT_KINDS.includes(issue.kind) && <span className="report-urgent">Urgent</span>}
          <button type="button" className="ml-auto muted" aria-label={`Remove ${ISSUE_KINDS[issue.kind]}`} onClick={() => set({issues: v.issues.filter((_, i) => i !== index)})}><X size={16} /></button>
        </div>
        <textarea id={`report-issue-${index}`} aria-label={`${ISSUE_KINDS[issue.kind]}: what happened`} rows={2} maxLength={1000} value={issue.note} placeholder="What happened, and what you did about it"
          onChange={e => setIssue(index, {note: e.target.value})} />
        {issue.kind === "complaint" && <label className="report-comp"><span>Comped ($)</span>
          <input type="number" inputMode="decimal" min={0} step="0.01" placeholder="$ 0" value={issue.comp ?? ""} onChange={e => setIssue(index, {comp: e.target.value})} /></label>}
      </div>)}
    </div>

    <FoldBox id="report-box-low" title="Low stock / to order" count={listCount(v.low_stock)}
      summary={v.low_stock.trim() ? [firstLine(v.low_stock)] : ["Tap to add", ...(lowStock.length ? [`${lowStock.length} from pre-shift`] : [])]}>
      {lowStock.length > 0 && <div className="report-chips report-suggest">{lowStock.map(item => { const on = hasItem(v.low_stock, item); return <button key={item} type="button" className={`report-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => setV(current => ({...current, low_stock: toggleItem(current.low_stock, item)}))}>{on ? <Check size={13} /> : <Plus size={13} />}{item}</button>; })}</div>}
      <textarea id="report-low" aria-label="Low stock / to order" rows={2} maxLength={1000} placeholder="e.g. Uni, yuzu, Albariño" value={v.low_stock} onChange={e => set({low_stock: e.target.value})} />
    </FoldBox>

    <FoldBox id="report-box-shout" title="Shout-outs" count={shout.names.length}
      summary={v.shoutouts.trim() ? [firstLine(v.shoutouts)] : ["Tap to add", ...(roster.length ? [`${roster.length} ${roster.length === 1 ? "person" : "people"} worked tonight`] : [])]}>
      {roster.length > 0 && <div className="report-chips report-suggest">{roster.map(name => { const on = shout.names.includes(name); return <button key={name} type="button" className={`report-chip${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggleName(name)}>{on ? <Check size={13} /> : <Plus size={13} />}{name}</button>; })}</div>}
      <textarea id="report-shout" aria-label="Shout-outs" rows={2} maxLength={900} placeholder={roster.length ? (shout.names.length ? "Why (optional)" : "Tap a name, or write who did great") : "Who did great today"}
        value={roster.length ? whyText : v.shoutouts} onChange={e => roster.length ? setWhy(e.target.value) : set({shoutouts: e.target.value})} />
    </FoldBox>

    <FoldBox id="report-box-next" title="For the next shift"
      summary={v.next_shift.trim() ? [firstLine(v.next_shift)] : v.notes.trim() ? [firstLine(v.notes)] : ["Tap to add"]}>
      <textarea id="report-next" aria-label="For the next shift" rows={3} maxLength={1000} placeholder="What the opening manager needs to know" value={v.next_shift} onChange={e => set({next_shift: e.target.value})} />
      <div className="report-folds"><div className="report-fold">
        <button type="button" className="report-fold-head" aria-expanded={moreOpen} aria-controls="report-notes" onClick={() => setMoreOpen(o => !o)}><span>Anything else</span><ChevronDown size={18} aria-hidden="true" /></button>
        {moreOpen && <textarea id="report-notes" aria-label="Anything else" rows={4} maxLength={4000} placeholder="Write it the way you always have" value={v.notes} onChange={e => set({notes: e.target.value})} />}
      </div></div>
    </FoldBox>

    {after}

    {files}

    <div className="report-bar">
      <Notice text={error} error />
      {sendTo && <div className="report-sendto">{sendTo}</div>}
      <div className="flex gap-2">
        <button className="btn flex-1" disabled={busy}>{busy ? "Saving…" : submitText(v.label)}</button>
        {onCancel && <button type="button" className="btn secondary" disabled={busy} onClick={onCancel}>Cancel</button>}
      </div>
      {footer && <p className="muted text-center text-xs">{footer}</p>}
    </div>
  </form>;
}

// HEAT's lines, short enough for a folded box: "86'd: Toro, Uni · Checklists 18 of 20 · 5 on the floor".
function heatSummary(from: FromHeat) {
  const parts: string[] = [];
  const out = from.eighty_six ?? [];
  if (out.length) parts.push(`86'd or low: ${out.slice(0, 2).map(e => e.name).join(", ")}${out.length > 2 ? ` +${out.length - 2}` : ""}`);
  if (from.checklists?.total) parts.push(`Checklists ${from.checklists.done} of ${from.checklists.total}`);
  if (from.on_floor?.length) parts.push(`${from.on_floor.length} on the floor`);
  return parts.length ? parts : ["Nothing recorded today"];
}

// The time of day on this device: "11:42 PM".
const clock = (at: number | string) => new Date(at).toLocaleTimeString("en-US", {hour: "numeric", minute: "2-digit"});
type Draft = {at: number; values: ReportValues};

// The same day last week, every service, for the numbers' context.
function useLastWeek(restaurantId: string, day: string) {
  const [reports, setReports] = useState<ShiftReport[]>([]);
  useEffect(() => {
    let live = true;
    void supabase!.from("shift_reports").select("*").eq("restaurant_id", restaurantId).eq("service_date", weekBefore(day))
      .then(({data}) => { if (live) setReports((data ?? []) as ShiftReport[]); });
    return () => {live = false;};
  }, [restaurantId, day]);
  return reports;
}

function TonightReport({restaurant, canManageRecipients, setMessage, onSent}: {restaurant: Restaurant; canManageRecipients: boolean; setMessage: (text: string) => void; onSent: () => void}) {
  const [draft, setDraft] = useState<FromHeat | null>(null);
  const [draftError, setDraftError] = useState("");
  const [day] = useState(serviceDate);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the form opens with: the draft kept on this device, or tonight's sent report, whichever is newer.
  const draftKey = `heat-report-draft:${restaurant.id}:${day}`;
  const [initial, setInitial] = useState<ReportValues | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [sentLabel, setSentLabel] = useState("");
  // Attachments (084): what tonight's sent report already has, and the changes in the form.
  const [sentId, setSentId] = useState<string | null>(null);
  const [sentFiles, setSentFiles] = useState<StoredFile[]>([]);
  const [files, setFiles] = useState<FileChanges>(noFiles);
  const [formKey, setFormKey] = useState(0);
  const [extra, setExtra] = useState(0);
  const [showRecipients, setShowRecipients] = useState(false);
  const [serviceRules, setServiceRules] = useState<ServiceSettings>({});
  const lastWeek = useLastWeek(restaurant.id, day);
  const opened = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void supabase!.rpc("shift_report_draft", {rid: restaurant.id, day}).then(({data, error}) => {
      if (!live) return;
      if (error) setDraftError(error.message); else setDraft(data as FromHeat);
    });
    return () => {live = false;};
  }, [restaurant.id, day]);
  // The extra addresses on top of the managers, for "Goes to …" by the button.
  useEffect(() => {
    let live = true;
    void supabase!.from("shift_report_recipients").select("email", {count: "exact", head: true}).eq("restaurant_id", restaurant.id)
      .then(({count}) => { if (live) setExtra(count ?? 0); });
    return () => {live = false;};
  }, [restaurant.id, showRecipients]);
  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase!.from("shift_reports").select("*").eq("restaurant_id", restaurant.id).eq("service_date", day)
        .order("submitted_at", {ascending: false}).limit(1),
      // The services set in Schedule > Settings, the same ones the dashboard uses. Can't be read: the usual week.
      supabase!.from("schedule_settings").select("*").eq("restaurant_id", restaurant.id).maybeSingle(),
    ]).then(([{data}, saved]) => {
        if (!live) return;
        const rules: ServiceSettings = {services: readServices(saved.data?.services), dinner_starts: saved.data?.dinner_starts ?? null};
        setServiceRules(rules);
        const sent = (data?.[0] as ShiftReport | undefined) ?? null;
        const sentTime = sent ? Date.parse(sent.updated_at ?? sent.submitted_at) : 0;
        let kept: Draft | null = null;
        try { kept = JSON.parse(localStorage.getItem(draftKey) ?? "null") as Draft | null; } catch {}
        const start = kept && kept.at > sentTime ? kept.values : sent ? valuesOf(sent) : emptyReport(serviceToReport(dayOf(day), new Date(), rules));
        opened.current = JSON.stringify(start);
        setSentAt(sent ? (sent.updated_at ?? sent.submitted_at) : null);
        setSentLabel(sent?.label ?? "");
        setSentId(sent?.id ?? null);
        if (sent) void listReportFiles(restaurant.id, sent.id).then(found => { if (live) { setSentFiles(found); setFiles({kept: found, added: []}); } });
        setSavedAt(kept && kept.at > sentTime ? kept.at : null);
        setInitial(start);
      });
    return () => {live = false;};
  }, [restaurant.id, day, draftKey]);
  // Keep what's typed on this device, a moment after the last change, so a locked phone loses nothing.
  const keep = (values: ReportValues) => {
    clearTimeout(timer.current);
    if (JSON.stringify(values) === opened.current) return;
    timer.current = setTimeout(() => {
      const at = Date.now();
      try { localStorage.setItem(draftKey, JSON.stringify({at, values} satisfies Draft)); setSavedAt(at); } catch {}
    }, 600);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  async function submit(v: ReportValues) {
    if (!v.mood) return setError("Choose how the night went.");
    setBusy(true); setError("");
    try {
      const saved = await supabase!.rpc("submit_shift_report", {rid: restaurant.id, report: {service_date: day, ...payload(v)}});
      if (saved.error) throw new Error(saved.error.message);
      const reportId = saved.data as string;
      // Attachments go up once the report exists. If one fails, the report is still saved.
      const failed = await saveReportFiles(restaurant.id, reportId, reportId === sentId ? sentFiles : [], reportId === sentId ? files : {kept: [], added: files.added});
      const nowFiles = await listReportFiles(restaurant.id, reportId);
      setSentId(reportId); setSentFiles(nowFiles); setFiles({kept: nowFiles, added: []});
      const missed = failed ? ` ${failed === 1 ? "1 attachment" : `${failed} attachments`} didn't upload. Add ${failed === 1 ? "it" : "them"} again from Past reports.` : "";
      clearTimeout(timer.current);
      try { localStorage.removeItem(draftKey); } catch {}
      // An allergy incident or an injury reaches managers' phones right away, not just their inbox.
      if (v.issues.some(issue => URGENT_KINDS.includes(issue.kind))) notify("urgent_report", saved.data as string);
      // Saving is what matters; the email is a courtesy on top. If it fails, the report is still here.
      const {data: session} = await supabase!.auth.getSession();
      const sent = await fetch("/api/shift-report", {
        method: "POST",
        headers: {"Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token ?? ""}`},
        body: JSON.stringify({reportId: saved.data}),
      }).then(r => r.json()).catch(() => null) as {sent?: number; configured?: boolean; error?: string} | null;
      setMessage((sent?.sent
        ? `Report saved and emailed to ${sent.sent} ${sent.sent === 1 ? "person" : "people"}.`
        : sent?.configured === false
          ? "Report saved. Email isn't set up yet, so it's here in Past reports for now."
          : `Report saved, but the email didn't go out${sent?.error ? `: ${sent.error}` : ""}. It's in Past reports.`) + missed);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The report could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  // Brunch and dinner each get their own report: after one is sent, the next service starts a fresh one.
  const another = () => {
    clearTimeout(timer.current);
    try { localStorage.removeItem(draftKey); } catch {}
    const fresh = emptyReport(servicesOn(dayOf(day), serviceRules).map(s => s.name as string).find(s => s !== sentLabel) ?? SERVICES.find(s => s !== sentLabel) ?? "");
    opened.current = JSON.stringify(fresh);
    setInitial(fresh); setSentAt(null); setSavedAt(null); setSentLabel(""); setSentId(null); setSentFiles([]); setFiles(noFiles()); setFormKey(k => k + 1);
  };
  const known = draft ? heatLines(draft) : [];
  const line = sentAt && savedAt ? `${sentLabel} sent at ${clock(sentAt)} · changes saved on this device at ${clock(savedAt)}, not sent yet`
    : sentAt ? `${sentLabel} sent at ${clock(sentAt)}. Change anything and send again to replace it.`
    : savedAt ? `Draft saved on this device at ${clock(savedAt)}`
    : null;
  const status = line && <>
    <span>{line}</span>
    {sentAt && <button type="button" className="btn secondary" onClick={another}>Report another service</button>}
  </>;
  if (!initial) return <p className="muted" role="status">Loading…</p>;
  const lowStock = (draft?.eighty_six ?? []).map(item => item.name);
  return <ReportForm key={formKey} choices={[...chipsFor(dayOf(day), serviceRules), "All day"]} initial={initial} busy={busy} error={error} onSubmit={v => void submit(v)} onChange={keep} status={status}
    submitText={() => sentAt ? "Send again" : "Submit report"}
    lastWeek={lastWeek} lowStock={[...new Set(lowStock)]} people={draft?.on_floor ?? []}
    files={<AttachFiles value={files} onChange={setFiles} />}
    sendTo={<>
      <span>{extra ? `Goes to ${restaurant.name}'s managers and ${extra} more` : `Goes to ${restaurant.name}'s managers`}</span>
      {canManageRecipients && <button type="button" className="report-link" aria-expanded={showRecipients} onClick={() => setShowRecipients(open => !open)}>{showRecipients ? "Done" : "Change"}</button>}
    </>}
    after={<>
      {showRecipients && <Recipients restaurant={restaurant} />}
      <FoldBox id="report-box-heat" title="From HEAT tonight" summary={draftError ? ["Couldn't load"] : !draft ? ["Loading…"] : heatSummary(draft)}>
        <p className="muted text-sm">Added to the report for you from tonight's pre-shift, checklists and quizzes. Nothing to type.</p>
        {draftError ? <p className="muted mt-3">{draftError}</p>
          : !draft ? <p className="muted mt-3" role="status">Loading…</p>
          : known.length ? <ul className="report-lines">{known.map(line => <li key={line}>{line}</li>)}</ul>
          : <p className="muted mt-3">No pre-shift, checklists or quizzes recorded today.</p>}
      </FoldBox>
    </>} />;
}

// "Oct 21, 10:14 AM": when a report was last changed.
const stamp = (iso: string) => new Date(iso).toLocaleString("en-US", {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});

// A computer screen: the list on the left and the open report on the right.
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return wide;
}

// The last seven nights at a glance: covers each day, how each service went, urgent ones marked.
function WeekStrip({reports, onPick}: {reports: ShiftReport[]; onPick: (report: ShiftReport) => void}) {
  const today = serviceDate();
  const days = [6, 5, 4, 3, 2, 1, 0].map(n => weekBefore(today, n));
  const byDay = days.map(day => reports.filter(report => report.service_date === day).sort((a, b) => SERVICES.indexOf(a.label as typeof SERVICES[number]) - SERVICES.indexOf(b.label as typeof SERVICES[number])));
  const coversOf = (list: ShiftReport[]) => list.reduce((sum, report) => sum + (report.covers ?? 0), 0);
  const most = Math.max(1, ...byDay.map(coversOf));
  const week = byDay.flat();
  // A week without reports is only dashes: leave the room to the reports below.
  if (!week.length) return null;
  const covers = coversOf(week), sales = week.reduce((sum, report) => sum + (Number(report.sales) || 0), 0), comps = week.reduce((sum, report) => sum + compTotal(report), 0);
  const label = (day: string) => { const [y, m, d] = day.split("-").map(Number); return [new Date(y, m - 1, d).toLocaleDateString("en-US", {weekday: "short"}), String(d)]; };
  return <div className="panel dash-panel report-week">
    <div className="report-week-head">
      <p className="report-label">Last 7 days</p>
      {week.length > 0 && <p className="report-week-sum">
        <span>{`${covers} covers`}</span>{sales > 0 && <> · <span>{money(sales)}</span></>}{comps > 0 && <> · <span>{`${money(comps)} in comps`}</span></>}
      </p>}
    </div>
    <div className="report-week-days">{days.map((day, i) => {
      const list = byDay[i];
      const n = coversOf(list);
      const [weekday, date] = label(day);
      return <button key={day} type="button" className="report-day" disabled={!list.length} onClick={() => list[0] && onPick(list[0])}
        aria-label={`${serviceDay(day)}: ${list.length ? list.map(r => `${r.label}, ${MOODS[r.mood]}${r.urgent ? ", urgent" : ""}`).join("; ") : "no report"}`}>
        <b>{list.length ? (n || "·") : "—"}</b>
        <span className="report-day-bar"><i style={{height: `${list.length ? Math.max(6, n / most * 100) : 4}%`}} /></span>
        <span className="report-day-dots" aria-hidden="true">{list.map(r => <i key={r.id} className={`mood-${r.mood}${r.urgent ? " urgent" : ""}`} />)}</span>
        <small aria-hidden="true"><span>{weekday}</span> {date}</small>
      </button>;
    })}</div>
  </div>;
}

function PastReports({restaurant, restaurants, brand, canEdit, canDeleteAny, canWrite, setMessage}: {
  restaurant: Restaurant; restaurants: Restaurant[]; brand?: Organization; canEdit: boolean; canDeleteAny: boolean; canWrite: boolean; setMessage: (text: string) => void;
}) {
  const [scope, setScope] = useState<"location" | "brand">("location");
  const [reports, setReports] = useState<ShiftReport[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "urgent" | "comps">("all");
  const [me, setMe] = useState("");
  const [reload, setReload] = useState(0);
  const wide = useWide();
  useEffect(() => { void supabase!.auth.getUser().then(({data}) => setMe(data.user?.id ?? "")); }, []);
  useEffect(() => {
    let live = true;
    setReports(null); setError("");
    const query = scope === "brand" && brand
      ? supabase!.rpc("brand_shift_reports", {oid: brand.id, days: 30})
      : supabase!.from("shift_reports").select("*").eq("restaurant_id", restaurant.id).order("service_date", {ascending: false}).order("submitted_at", {ascending: false}).limit(30);
    void query.then(({data, error}) => {
      if (!live) return;
      if (error) setError(error.message); else setReports((data ?? []) as ShiftReport[]);
    });
    return () => {live = false;};
  }, [restaurant.id, scope, brand, reload]);
  const nameOf = (id: string) => restaurants.find(r => r.id === id)?.name ?? "";
  const shown = (reports ?? []).filter(report => filter === "urgent" ? report.urgent : filter === "comps" ? compTotal(report) > 0 : true);
  // On a computer one report is always open beside the list.
  const current = wide ? shown.find(report => report.id === open) ?? shown[0] : null;
  const lastWeekOf = (report: ShiftReport) => reports?.find(r => r.restaurant_id === report.restaurant_id && r.label === report.label && r.service_date === weekBefore(report.service_date));
  const pick = (report: ShiftReport) => { setFilter("all"); setOpen(report.id); setEditing(null); if (!wide) setTimeout(() => document.getElementById(`report-${report.id}`)?.scrollIntoView({block: "start", behavior: "smooth"}), 50); };
  const body = (report: ShiftReport) => <ReportBody report={report} lastWeek={lastWeekOf(report)} restaurantName={nameOf(report.restaurant_id) || restaurant.name}
    canEdit={report.restaurant_id === restaurant.id && canEdit} canDelete={report.restaurant_id === restaurant.id && (canDeleteAny || (canWrite && report.submitted_by === me))}
    onEdit={() => setEditing(report.id)}
    onDeleted={() => {setOpen(null);setMessage("Report deleted.");setReload(n => n + 1);}} />;
  const edit = (report: ShiftReport) => <EditReport report={report} onCancel={() => setEditing(null)} onSaved={message => {setEditing(null);setMessage(message);setReload(n => n + 1);}} />;
  const urgentCount = (reports ?? []).filter(report => report.urgent).length;
  const compCount = (reports ?? []).filter(report => compTotal(report) > 0).length;
  return <div>
    {brand && <div className="category-tabs mb-4" role="group" aria-label="Which reports">
      <button type="button" aria-pressed={scope === "location"} onClick={() => setScope("location")}>{restaurant.name}</button>
      <button type="button" aria-pressed={scope === "brand"} onClick={() => setScope("brand")}>All {brand.name} locations</button>
    </div>}
    {error ? <p className="panel p-5 muted">{error.includes("shift_report") ? "Shift reports need database update 038." : error}</p>
      : !reports ? <p className="muted" role="status">Loading…</p>
      : !reports.length ? <p className="panel p-5 muted">No reports yet. The first one appears here after tonight's service.</p>
      : <>
        <WeekStrip reports={reports} onPick={pick} />
        <div className={wide ? "report-split" : undefined}>
          <div>
            {(urgentCount > 0 || compCount > 0) && <div className="report-chips report-filters" role="radiogroup" aria-label="Which reports">
              {([["all", "All"], ...(urgentCount ? [["urgent", "Urgent"]] : []), ...(compCount ? [["comps", "With comps"]] : [])] as [typeof filter, string][]).map(([key, text]) =>
                <button key={key} type="button" role="radio" aria-checked={filter === key} className={`report-chip${filter === key ? " on" : ""}`} onClick={() => setFilter(key)}>{text}</button>)}
            </div>}
            {!shown.length ? <p className="panel p-5 muted">No reports like that in the last 30.</p>
              : <ul className="report-list">{shown.map(report => {
              const expanded = wide ? current?.id === report.id : open === report.id;
              const comps = compTotal(report);
              const facts = [MOODS[report.mood], report.covers !== null ? `${report.covers} covers` : "", money(report.sales) ?? "", report.issues.length ? `${report.issues.length} ${report.issues.length === 1 ? "issue" : "issues"}` : ""].filter(Boolean);
              if (!wide && editing === report.id) return <li key={report.id}>{edit(report)}</li>;
              return <li key={report.id} id={`report-${report.id}`} className={`panel report-card${wide && expanded ? " selected" : ""}`}>
                <button type="button" className="report-head" aria-expanded={expanded} onClick={() => { setEditing(null); setOpen(!wide && expanded ? null : report.id); }}>
                  <span className="min-w-0 flex-1">
                    <b>{serviceDay(report.service_date)} · {report.label}{scope === "brand" ? ` · ${nameOf(report.restaurant_id)}` : ""}</b>
                    <small>{facts.join(" · ")}</small>
                  </span>
                  {comps > 0 && <span className="report-comp-tag">{`${money(comps)} comp`}</span>}
                  {report.urgent && <span className="report-urgent">Urgent</span>}
                </button>
                {!wide && expanded && body(report)}
              </li>;
            })}</ul>}
          </div>
          {wide && current && <div className="panel report-detail">
            {editing === current.id ? edit(current) : <>
              <div className="report-detail-head">
                <h2>{serviceDay(current.service_date)} · {current.label}{scope === "brand" ? ` · ${nameOf(current.restaurant_id)}` : ""}</h2>
                <span className={`report-mood-tag mood-${current.mood}`}>{MOODS[current.mood]}</span>
                {current.urgent && <span className="report-urgent">Urgent</span>}
              </div>
              {body(current)}
            </>}
          </div>}
        </div>
      </>}
  </div>;
}

// The night's numbers, each next to the same service a week before.
function Tiles({report, lastWeek}: {report: ShiftReport; lastWeek?: ShiftReport}) {
  const sales = report.sales === null || report.sales === "" ? null : Number(report.sales);
  const lastSales = lastWeek?.sales === null || lastWeek?.sales === undefined || lastWeek.sales === "" ? null : Number(lastWeek.sales);
  const per = (s: number | null, c: number | null) => s && c ? s / c : null;
  const comps = compTotal(report);
  const tiles: {label: string; value: string; moved: ReturnType<typeof change>; note?: string}[] = [];
  if (report.covers !== null) tiles.push({label: "Covers", value: String(report.covers), moved: change(report.covers, lastWeek?.covers)});
  if (sales !== null) tiles.push({label: "Sales", value: money(sales) ?? "", moved: change(sales, lastSales)});
  const p = per(sales, report.covers), lastP = per(lastSales, lastWeek?.covers ?? null);
  if (p) tiles.push({label: "Per cover", value: money(p) ?? "", moved: change(p, lastP)});
  if (comps > 0) tiles.push({label: "Comps", value: money(comps) ?? "", moved: null});
  if (!tiles.length) return null;
  return <div>
    <div className="report-tiles">{tiles.map(tile => <div key={tile.label} className="report-tile">
      <span>{tile.label}</span>
      <b>{tile.value}</b>
      {tile.moved && <small className={tile.moved.pct >= 0 ? "up" : "down"}>{tile.moved.text}</small>}
    </div>)}</div>
    {tiles.some(tile => tile.moved) && <p className="report-tiles-note">Arrows compare with the same service a week before.</p>}
  </div>;
}

function ReportBody({report, lastWeek, restaurantName, canEdit, canDelete, onEdit, onDeleted}: {
  report: ShiftReport; lastWeek?: ShiftReport; restaurantName: string; canEdit: boolean; canDelete: boolean; onEdit: () => void; onDeleted: () => void;
}) {
  const [names, setNames] = useState<{written_by: string; changed_by: string | null} | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    void supabase!.rpc("shift_report_names", {report_id: report.id}).then(({data}) => {
      if (live) setNames(((data ?? []) as {written_by: string; changed_by: string | null}[])[0] ?? null);
    });
    return () => {live = false;};
  }, [report.id, report.updated_at]);
  async function remove() {
    setBusy(true); setError("");
    // Its attachments go with it (kept only as long as the report).
    await removeReportFiles(report.restaurant_id, report.id).catch(() => undefined);
    const {error} = await supabase!.rpc("delete_shift_report", {report_id: report.id});
    setBusy(false);
    if (error) return setError(error.message.includes("delete_shift_report") ? "Deleting reports needs database update 046." : error.message);
    onDeleted();
  }
  const print = async () => shiftReportSheet({
    serviceDate: report.service_date, day: serviceDay(report.service_date), label: report.label, urgent: report.urgent,
    mood: MOODS[report.mood], covers: report.covers === null ? "" : String(report.covers), sales: money(report.sales) ?? "",
    issues: report.issues.map(i => ({kind: issueTitle(i), note: i.note, urgent: URGENT_KINDS.includes(i.kind)})),
    fromHeat: heatLines(report.from_heat), lowStock: report.low_stock, shoutouts: report.shoutouts, nextShift: report.next_shift, notes: report.notes,
    writtenBy: names?.written_by ?? "Team member", changedBy: names?.changed_by ?? null, changedAt: report.updated_at ? stamp(report.updated_at) : null,
    updated: report.updated_at ?? report.submitted_at,
  }, {restaurant: restaurantName});
  const sections: [string, string[]][] = [
    ["Issues", report.issues.map(i => `${issueTitle(i)}: ${i.note || "no details"}`)],
    ["From HEAT", heatLines(report.from_heat)],
    ["Low stock / to order", report.low_stock ? [report.low_stock] : []],
    ["Shout-outs", report.shoutouts ? [report.shoutouts] : []],
    ["For the next shift", report.next_shift ? [report.next_shift] : []],
    ["Notes", report.notes ? [report.notes] : []],
  ];
  const filled = sections.filter(([, lines]) => lines.length);
  return <div className="report-body">
    <Tiles report={report} lastWeek={lastWeek} />
    {names && <p className="muted text-xs">{`Written by ${names.written_by}`}{names.changed_by && report.updated_at ? ` · ${`Last changed by ${names.changed_by}, ${stamp(report.updated_at)}`}` : ""}</p>}
    {filled.length ? filled.map(([title, lines]) => <div key={title}>
      <p className="eyebrow muted">{title}</p>
      <ul className="report-lines">{lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
    </div>) : <p className="muted text-sm">Nothing else was added to this report.</p>}
    <ReportAttachments restaurantId={report.restaurant_id} reportId={report.id} refresh={report.updated_at} />
    <div className="report-actions">
      <DownloadSheet variant="button" buttonLabel="Print" busyLabel="Preparing the report" label="Download this report to print" build={print} />
      {canEdit && <button type="button" className="btn secondary" onClick={onEdit}><Pencil size={15} />Edit</button>}
      {canDelete && !confirming && <button type="button" className="btn secondary" onClick={() => setConfirming(true)}><Trash2 size={15} />Delete</button>}
    </div>
    {confirming && <div className="report-confirm" role="alert">
      <p className="text-sm">Delete this report for good? It can't be brought back.</p>
      <div className="mt-2 flex gap-2">
        <button type="button" className="btn" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Yes, delete"}</button>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirming(false)}>Keep</button>
      </div>
    </div>}
    {error && <p role="alert" className="verdict-bad mt-2 text-sm">{error}</p>}
  </div>;
}

// Correcting a past report. What HEAT recorded at the time stays as it was.
function EditReport({report, onCancel, onSaved}: {report: ShiftReport; onCancel: () => void; onSaved: (message: string) => void}) {
  const lastWeek = useLastWeek(report.restaurant_id, report.service_date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [before, setBefore] = useState<StoredFile[]>([]);
  const [files, setFiles] = useState<FileChanges>(noFiles);
  useEffect(() => {
    let live = true;
    void listReportFiles(report.restaurant_id, report.id).then(found => { if (live) { setBefore(found); setFiles({kept: found, added: []}); } });
    return () => { live = false; };
  }, [report.restaurant_id, report.id]);
  async function save(v: ReportValues) {
    if (!v.mood) return setError("Choose how the night went.");
    setBusy(true); setError("");
    const {data, error} = await supabase!.rpc("update_shift_report", {report_id: report.id, report: payload(v)});
    if (error) { setBusy(false); return setError(error.message.includes("update_shift_report") ? "Editing reports needs database update 046." : error.message); }
    const failed = await saveReportFiles(report.restaurant_id, report.id, before, files);
    setBusy(false);
    // Newly urgent: managers' phones hear about it now, as they would have on the night.
    if (data && !report.urgent) notify("urgent_report", report.id);
    onSaved(failed ? `Report updated, but ${failed === 1 ? "1 attachment" : `${failed} attachments`} didn't upload. Try again.` : "Report updated. It now shows you as the last to change it.");
  }
  return <div className="report-edit">
    <p className="eyebrow muted mb-2">{`Editing · ${serviceDay(report.service_date)} · ${report.label}`}</p>
    <ReportForm initial={valuesOf(report)} lastWeek={lastWeek} people={report.from_heat.on_floor ?? []} busy={busy} error={error} onSubmit={v => void save(v)} onCancel={onCancel} submitText={() => "Save changes"}
      files={<AttachFiles value={files} onChange={setFiles} />}
      footer="What HEAT recorded that night (86 list, checklists, who was on the floor) stays as it was." />
  </div>;
}

function Recipients({restaurant}: {restaurant: Restaurant}) {
  const [emails, setEmails] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const load = async () => {
    const {data, error} = await supabase!.from("shift_report_recipients").select("email").eq("restaurant_id", restaurant.id).order("email");
    if (error) setError(error.message); else setEmails((data ?? []).map(r => r.email as string));
  };
  useEffect(() => {void load();}, [restaurant.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  async function add() {
    const input = box.current;
    if (!input || adding || !input.reportValidity()) return;
    const email = input.value.trim().toLowerCase();
    setError(""); setAdding(true);
    const {error} = await supabase!.from("shift_report_recipients").insert({restaurant_id: restaurant.id, email});
    setAdding(false);
    if (error) return setError(error.code === "23505" ? "That address is already on the list." : error.code === "23514" ? "That doesn't look like an email address." : error.message);
    input.value = "";
    await load();
  }
  async function remove(email: string) {
    const {error} = await supabase!.from("shift_report_recipients").delete().eq("restaurant_id", restaurant.id).eq("email", email);
    if (error) setError(error.message); else await load();
  }
  return <div className="panel dash-panel">
    <SectionInfo heading="Who gets the report">Everyone who manages {restaurant.name} in HEAT gets it automatically: the owner, the brand owner, and anyone with Pre-shift or Team access. Add anyone else here, like an owner who doesn't use HEAT.</SectionInfo>
    <Notice text={error} error />
    {emails && emails.length > 0 && <ul className="report-recipients">{emails.map(email => <li key={email}>
      <span className="min-w-0 flex-1">{email}</span>
      <button type="button" className="muted" aria-label={`Remove ${email}`} onClick={() => void remove(email)}><X size={16} /></button>
    </li>)}</ul>}
    {/* Not a form: this sits inside the report's own form, and a form inside a form can't be sent. The box's
        empty form="" keeps it out of the report, so Return adds the address and never submits the night. */}
    <div className="mt-4 flex items-center gap-2">
      <label htmlFor="report-recipient" className="sr-only">Email address</label>
      <input ref={box} id="report-recipient" form="" type="email" required maxLength={254} placeholder="name@restaurant.com"
        onKeyDown={event => {if (event.key === "Enter") {event.preventDefault(); void add();}}} />
      <button type="button" className="btn" disabled={adding} onClick={() => void add()}>Add</button>
    </div>
  </div>;
}

// On the manager's home: what the last shift left for this one. Shown for two days, then it's old news.
export function LastShiftNote({restaurantId, onOpen}: {restaurantId: string; onOpen: () => void}) {
  const [report, setReport] = useState<Pick<ShiftReport, "service_date" | "label" | "next_shift" | "urgent"> | null>(null);
  useEffect(() => {
    let live = true;
    const since = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    void supabase!.from("shift_reports").select("service_date,label,next_shift,urgent").eq("restaurant_id", restaurantId)
      .gte("service_date", since).neq("next_shift", "").order("service_date", {ascending: false}).order("submitted_at", {ascending: false}).limit(1)
      .then(({data}) => {if (live) setReport((data?.[0] as typeof report) ?? null);});
    return () => {live = false;};
  }, [restaurantId]);
  if (!report) return null;
  return <button type="button" className="panel report-handover" onClick={onOpen}>
    <span className="eyebrow muted">From the last shift · {serviceDay(report.service_date)} {report.label}{report.urgent ? " · Urgent report" : ""}</span>
    <span className="mt-1 block text-sm">{report.next_shift}</span>
  </button>;
}
