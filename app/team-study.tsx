"use client";
// Dashboard › Training: assigned study for the whole team (087, Gaby, Dec 16).
// The overview lists everyone with something assigned, who is behind first: "1 of 5 · 2 overdue", tap to open
// them. "Assign study" ticks dishes once, then picks who: everyone in one or more positions, people ticked by
// name, or the whole team. Anyone who already passed a dish on its current quiz is skipped for it (the
// database decides), and only people who got something are notified.
import { useCallback, useEffect, useState } from "react";
import { DayPill } from "./day-pill";
import { daysAhead } from "@/lib/day-words";
import { ArrowLeft, Check, ChevronRight, X } from "lucide-react";
import type { MenuItem } from "@/lib/menu";
import { supabase } from "@/lib/supabase";
import { AssignDishes, type DishGroup, type PickedPages } from "./assign-dishes";
import { useStudyPages } from "./study-pages";
import { StudyBar, daysUntil, dueDate } from "./my-progress";
import { notify } from "./notifications";

type Row = {user_id: string; name: string; role: string; total: number; done: number; overdue: number; next_due: string | null};
type Person = {user_id: string; name: string; role: string; is_owner?: boolean};
type Who = "positions" | "people" | "everyone";
const NEW_DAYS = 30;

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";

export function TeamStudy({restaurantId, items, group, onOpenMember, onMessage}: {
  restaurantId: string; items: MenuItem[]; group: (list: MenuItem[]) => DishGroup[];
  onOpenMember: (id: string) => void; onMessage: (text: string) => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [order, setOrder] = useState<"behind" | "name">("behind");
  const [assigning, setAssigning] = useState(false);
  const [picked, setPicked] = useState<{ids: string[]; pages: PickedPages} | null>(null);
  const study = useStudyPages(restaurantId);
  const [round, setRound] = useState(0);
  const load = useCallback(async () => {
    if (!supabase) return;
    const r = await supabase.rpc("team_study_overview", {rid: restaurantId});
    if (r.error) { setError(/team_study_overview|PGRST202|42883/.test(r.error.message) ? "The study overview needs database update 087." : r.error.message); return; }
    setRows((r.data ?? []) as Row[]); setError("");
  }, [restaurantId]);
  useEffect(() => { void load(); }, [load]);

  // New on the menu: added in the last 30 days.
  const since = Date.now() - NEW_DAYS * 86400000;
  const oldIds = new Set(items.filter(i => new Date((i as {created_at?: string}).created_at ?? 0).getTime() < since).map(i => i.id));

  if (assigning) return <div>
    <button type="button" className="btn secondary mb-4" onClick={() => {setAssigning(false); setPicked(null);}}><ArrowLeft size={16} aria-hidden="true" />Training</button>
    <AssignDishes key={round} items={items} practiceIds={new Set()} quizzedIds={oldIds} scores={new Map()} assignedIds={new Set()} busy={false} group={group}
      newLabel="New on the menu" start={items.length > oldIds.size ? "new" : "all"} pages={study.pages} onAssign={async () => {}} onNext={(ids, pages) => setPicked({ids, pages})} />
    {picked && <WhoSheet restaurantId={restaurantId} ids={picked.ids} pages={picked.pages} names={[...picked.ids.map(id => items.find(i => i.id === id)?.name ?? ""), ...picked.pages.sops.map(id => study.pages.standard.find(p => p.id === id)?.name ?? ""), ...picked.pages.stories.map(id => study.pages.story.find(p => p.id === id)?.name ?? "")].filter(Boolean)} onClose={() => setPicked(null)}
      onDone={text => {setPicked(null); setAssigning(false); setRound(n => n + 1); onMessage(text); void load();}} />}
  </div>;

  const list = [...(rows ?? [])].sort((a, b) => order === "name" ? a.name.localeCompare(b.name) : b.overdue - a.overdue || a.done / a.total - b.done / b.total || a.name.localeCompare(b.name));
  const total = list.reduce((n, r) => n + r.total, 0), done = list.reduce((n, r) => n + r.done, 0), late = list.reduce((n, r) => n + r.overdue, 0);
  const line = (r: Row) => [`${r.done} of ${r.total}`, r.overdue ? `${r.overdue} overdue` : r.done < r.total && r.next_due ? `due ${dueDate(r.next_due)}` : ""].filter(Boolean).join(" · ");
  return <>
    <button type="button" className="btn mb-4" onClick={() => setAssigning(true)}>Assign study</button>
    {error ? <p className="panel dash-panel muted">{error}</p> : rows && rows.length > 0 && <section className="panel mp-card ts-card" aria-label="Assigned study">
      <div className="mp-head"><h2>Assigned study</h2></div>
      <p className="muted text-xs">{[`${done} of ${total} done`, late ? `${late} overdue` : ""].filter(Boolean).join(" · ")}</p>
      <div className="category-tabs ts-order" role="group" aria-label="Order">
        <button type="button" aria-pressed={order === "behind"} onClick={() => setOrder("behind")}>Behind first</button>
        <button type="button" aria-pressed={order === "name"} onClick={() => setOrder("name")}>By name</button>
      </div>
      <ul className="mp-list">{list.map(r => <li key={r.user_id}><button type="button" className="mp-row" onClick={() => onOpenMember(r.user_id)}>
        <span className="ts-av" aria-hidden="true" data-no-translate>{initials(r.name)}</span>
        <span className="mp-text"><b data-no-translate>{r.name}</b><StudyBar passed={r.done} total={r.total} small /><small>{line(r)}</small></span>
        {r.overdue ? <span className="mp-tag late">Overdue</span> : r.done === r.total ? <span className="mp-tag ok">All done</span> : null}
        <ChevronRight size={16} className="muted" aria-hidden="true" />
      </button></li>)}</ul>
    </section>}
  </>;
}

// Who studies these dishes: positions, people by name, or everyone. Then the due date and note, and one button.
function WhoSheet({restaurantId, ids, pages, names, onClose, onDone}: {restaurantId: string; ids: string[]; pages: PickedPages; names: string[]; onClose: () => void; onDone: (text: string) => void}) {
  const [team, setTeam] = useState<Person[] | null>(null);
  const [who, setWho] = useState<Who>("positions");
  const [roles, setRoles] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("team_learning_roster", {rid: restaurantId}).then(r => {
      if (r.error) { setError(r.error.message); return; }
      setTeam(((r.data ?? []) as Person[]).filter(p => !p.is_owner));
    });
  }, [restaurantId]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const people = team ?? [];
  const positions = [...new Set(people.map(p => p.role.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const countIn = (role: string) => people.filter(p => p.role.trim() === role).length;
  const targets = who === "everyone" ? people.map(p => p.user_id) : who === "positions" ? people.filter(p => roles.includes(p.role.trim())).map(p => p.user_id) : chosen;
  const toggle = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value];
  const shortList = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");

  async function assign() {
    if (!supabase || !targets.length) return;
    setBusy(true); setError("");
    const r = await supabase.rpc("assign_study_many", {rid: restaurantId, learner_ids: targets, mids: ids, sop_ids: pages.sops, story_ids: pages.stories, note: note.trim(), due: due || null});
    setBusy(false);
    if (r.error) { setError(/assign_study_many|PGRST202|42883/.test(r.error.message) ? "Assigning to many people needs database update 087." : r.error.message); return; }
    const got = ((r.data ?? []) as {user_id: string; added: number}[]).filter(x => x.added > 0);
    for (const x of got) notify("study_assigned", restaurantId, x.user_id);
    const skipped = targets.length - got.length;
    onDone([got.length === 1 ? "Assigned to 1 person." : `Assigned to ${got.length} people.`, skipped ? (skipped === 1 ? "1 person had already passed them." : `${skipped} people had already passed them.`) : ""].filter(Boolean).join(" "));
  }

  const choice = (key: Who, title: string, sub: string) => <label className={`ts-choice${who === key ? " on" : ""}`}>
    <input type="radio" name="ts-who" checked={who === key} onChange={() => setWho(key)} /><span className="mp-text"><b>{title}</b><small>{sub}</small></span>
  </label>;
  return <div className="sched-sheet" role="dialog" aria-modal="true" aria-labelledby="ts-title">
    <div className="panel ms-sheet ts-sheet">
      <div className="ms-sheet-head">
        <span className="min-w-0 flex-1"><h2 id="ts-title">{pages.sops.length + pages.stories.length ? `Who studies these ${names.length}?` : ids.length === 1 ? "Who studies this dish?" : `Who studies these ${ids.length} dishes?`}</h2><small data-no-translate>{shortList}</small></span>
        <button type="button" className="ms-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </div>
      {!team ? <p className="muted" role="status">{error || "Loading the team…"}</p> : <>
        <div className="ts-choices" role="radiogroup" aria-label="Who">
          {choice("positions", "Everyone working as…", "Pick one or more positions")}
          {who === "positions" && <div className="ts-chips">{positions.length ? positions.map(role => <button key={role} type="button" className="word-chip" aria-pressed={roles.includes(role)} onClick={() => setRoles(r => toggle(r, role))}>{roles.includes(role) && <Check size={14} strokeWidth={3} aria-hidden="true" />}{`${role} · ${countIn(role)}`}</button>) : <p className="muted text-xs">Nobody has a position yet. Set them in Team.</p>}</div>}
          {choice("people", "Choose people", "Tick names from the team")}
          {who === "people" && <ul className="ts-people">{people.map(p => <li key={p.user_id}><label className="ad-row">
            <input type="checkbox" className="ad-check" checked={chosen.includes(p.user_id)} onChange={() => setChosen(c => toggle(c, p.user_id))} />
            <span className="ad-box" aria-hidden="true">{chosen.includes(p.user_id) && <Check size={14} strokeWidth={3} />}</span>
            <b data-no-translate>{p.name}</b><span className="ad-tag">{p.role || "No position"}</span>
          </label></li>)}</ul>}
          {choice("everyone", "The whole team", people.length === 1 ? "1 person" : `${people.length} people`)}
        </div>
        <div className="ts-extras">
          <label>Due date (optional)<DayPill label="Due date (optional)" value={due} blank="No due date" choices={daysAhead(due, 120)} onChange={setDue} /></label>
          <label>Note (optional)<input maxLength={200} value={note} onChange={e => setNote(e.target.value)} /></label>
        </div>
        {due && daysUntil(due) < 0 && <p className="muted text-xs">That day has passed: it will show as overdue.</p>}
        {error && <p role="alert" className="text-sm" style={{color: "var(--c-fail)"}}>{error}</p>}
        <div className="ts-actions">
          <button type="button" className="btn" disabled={busy || !targets.length} onClick={() => void assign()}>{busy ? "Assigning…" : targets.length === 1 ? "Assign to 1 person" : `Assign to ${targets.length} people`}</button>
          <button type="button" className="btn secondary" disabled={busy} onClick={onClose}>Cancel</button>
        </div>
        <p className="muted text-xs">{pages.sops.length + pages.stories.length ? "Each person gets one notification. Anyone who already passed a dish on its current quiz, or read a page since it changed, is skipped for it." : "Each person gets one notification. Anyone who already passed a dish on its current quiz is skipped for it."}</p>
      </>}
    </div>
  </div>;
}
