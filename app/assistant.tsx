"use client";
// Assistant: a manager asks about the restaurant -- the schedule and hours, the team's study, the
// shift reports -- and gets an answer from the app's own data, as it is written (app/api/assistant,
// lib/assistant.ts). It is the manager's right hand too (lib/assistant-actions.ts, mockup
// docs/mockups/asistente-acciones.html): it proposes study, a team training, a notice, an answer to
// a request or a private message as a card. Nothing changes until the manager confirms; then this
// screen does it with the app's own calls and the manager's access, exactly as the buttons
// elsewhere would. The conversation lives on this screen only.
import { AiNote } from "./ai-note";
import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, ChevronRight, RotateCcw, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { cardSummary, type ActionCard, type ActionRun } from "@/lib/assistant-actions";
import { boldPieces, readReply, type Person } from "@/lib/assistant-format";
import { MAX_CHARS, MAX_TURNS } from "@/lib/tutor";
import { Notice, ScreenHeader } from "./ui";
import { currentLang } from "./language";
import { notify } from "./notifications";

type Action = {card: ActionCard; state?: "done" | "cancelled" | "replaced" | "failed"; result?: string};
type Turn = {role: "user" | "assistant"; content: string; actions?: Action[]};
const es = () => currentLang() === "es";
const FAILED = "Couldn't reach the assistant. Check your connection and try again.";

// The starters, grouped as on the mockup: schedule and hours, the team's study, shift reports.
const GROUPS: {title: string; questions: {en: string; es: string}[]}[] = [
  {title: "Schedule and hours", questions: [
    {en: "Who's working today and who closes?", es: "¿Quién trabaja hoy y quién cierra?"},
    {en: "Who's close to overtime this week?", es: "¿Quién se acerca a horas extra esta semana?"},
    {en: "Any time-off requests or shift changes waiting?", es: "¿Hay días libres o cambios de turno pendientes?"},
  ]},
  {title: "Team study", questions: [
    {en: "Who's struggling with allergens?", es: "¿Quién falla en alérgenos?"},
    {en: "Who hasn't studied lately?", es: "¿Quién no ha estudiado últimamente?"},
    {en: "Give study to whoever needs it", es: "Asigna estudio a quien lo necesite"},
  ]},
  {title: "Shift reports", questions: [
    {en: "Sum up this week's shift reports", es: "Resume los reportes de turno de esta semana"},
    {en: "What problems keep coming up?", es: "¿Qué problemas se repiten?"},
  ]},
  {title: "Get it done", questions: [
    {en: "Answer the requests that are waiting", es: "Responde las solicitudes pendientes"},
    {en: "Post a notice for the whole team", es: "Publica un aviso para todo el equipo"},
    {en: "Set up a training for the front of house", es: "Arma un entrenamiento para el FOH"},
  ]},
];
const WORKING: Record<string, string> = {schedule: "Looking at the schedule…", team: "Looking at the team…", reports: "Reading the shift reports…", menu: "Looking at the menu…", proposal: "Preparing a card…", other: "Working on it…"};
const dm = (a: string, b: string) => { const [x, y] = [a, b].sort(); return `dm:${x}:${y}`; };
// What the conversation sends back: each turn's words, plus one line per card and what happened to it.
const forAssistant = (t: Turn) => ({role: t.role, content: [t.content, ...(t.actions ?? []).map(a => cardSummary(a.card, a.state ?? "waiting"))].filter(Boolean).join("\n\n")});
// A newer card of the same kind (the same request, for answers) replaces one still waiting.
const ANSWERS = new Set<string>(["time_off", "shift_change", "availability"]);
const sameThing = (a: ActionRun, b: ActionRun) => a.kind === b.kind && (!("id" in a) || !("id" in b) || a.id === b.id);

export function Assistant({restaurantId, restaurantName}: {restaurantId: string; restaurantName: string}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [off, setOff] = useState(false);
  const [confirming, setConfirming] = useState("");
  const [changing, setChanging] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const end = useRef<HTMLDivElement>(null);
  // The team's names, so names in a reply can show as chips.
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.rpc("schedule_team", {rid: restaurantId}).then(({data}) => { if (live) setPeople(((data ?? []) as {name?: string; role?: string}[]).filter(p => p.name).map(p => ({name: p.name!, role: p.role ?? ""}))); });
    return () => { live = false; };
  }, [restaurantId]);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { end.current?.scrollIntoView({block: "end", behavior: "smooth"}); }, [turns, busy, working]);

  async function ask(text: string) {
    const content = text.trim().slice(0, MAX_CHARS);
    if (!content || busy || !supabase) return;
    const next: Turn[] = [...turns, {role: "user", content}];
    const undo = (why: string) => { setTurns(turns); setDraft(content); setError(why); };
    setTurns(next); setDraft(""); setBusy(true); setError(""); setMessage(""); setWorking(""); setChanging(false);
    try {
      const {data: session} = await supabase.auth.getSession();
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: {"Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token ?? ""}`},
        body: JSON.stringify({restaurantId, messages: next.slice(-MAX_TURNS).map(forAssistant), lang: currentLang()}),
      }).catch(() => null);
      if (!response) return undo(FAILED);
      // Plain JSON means the assistant never started: not switched on, or the request was refused.
      if (!response.body || (response.headers.get("content-type") ?? "").includes("application/json")) {
        const result = await response.json().catch(() => null) as {configured?: boolean; error?: string} | null;
        if (result?.configured === false) { setOff(true); setTurns(turns); return; }
        return undo(result?.error ?? FAILED);
      }
      // One JSON object per line: pieces of the answer, what it is looking at, a card, or why it stopped.
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "", reply = "", stopped = "";
      let base = next;
      const actions: Action[] = [];
      const show = () => setTurns([...base, {role: "assistant", content: reply, actions: actions.length ? [...actions] : undefined}]);
      for (;;) {
        const {value, done} = await reader.read().catch(() => ({value: undefined, done: true}));
        buffer += decoder.decode(value, {stream: !done});
        const lines = buffer.split("\n");
        buffer = done ? "" : lines.pop() ?? "";
        for (const line of lines) {
          const piece = (() => { try { return JSON.parse(line) as {text?: string; working?: string; action?: ActionCard; error?: string}; } catch { return null; } })();
          if (piece?.working) setWorking(WORKING[piece.working] ?? WORKING.other);
          if (piece?.text) { reply += piece.text; setWorking(""); show(); }
          if (piece?.action) {
            const card = piece.action;
            base = base.map(t => t.actions ? {...t, actions: t.actions.map(a => !a.state && sameThing(a.card.run, card.run) ? {...a, state: "replaced" as const} : a)} : t);
            actions.push({card}); show();
          }
          if (piece?.error) stopped = piece.error;
        }
        if (done) break;
      }
      if (!reply.trim() && !actions.length) return undo(stopped || FAILED);
      if (stopped) setError(stopped);
    } finally { setBusy(false); setWorking(""); }
  }
  const send = (event: FormEvent) => { event.preventDefault(); void ask(draft); };

  // Confirming does it, as this manager, through the same calls the app's own buttons make.
  async function perform(run: ActionRun): Promise<string> {
    const db = supabase!;
    const fail = (e: {message: string} | null) => { if (e) throw new Error(e.message); };
    switch (run.kind) {
      case "study": {
        for (const learner of run.learners) fail((await db.rpc("assign_menu_items", {rid: restaurantId, learner_id: learner, mids: run.items, note: run.note})).error);
        return "Assigned. It's on their Home to study.";
      }
      case "training": {
        const saved = await db.from("schedule_trainings").insert({restaurant_id: restaurantId, ...run.row}).select("id").single();
        if (saved.error) throw new Error(/schedule_training/.test(saved.error.message) ? "Team trainings need database update 090." : saved.error.message);
        const id = (saved.data as {id: string}).id;
        const who = await db.from("schedule_training_people").insert(run.people.map(user_id => ({training_id: id, user_id})));
        if (who.error) { await db.from("schedule_trainings").delete().eq("id", id); throw new Error(who.error.message); }
        // Before update 095 a training can only go out with the whole schedule: it stays a draft.
        const published = await db.rpc("publish_training", {tid: id});
        if (published.error) return "Added to the schedule as a draft. Publish it from Schedule to tell the team.";
        notify("schedule_published", (published.data as {id: string}).id);
        return "Created and published. The team got a notification.";
      }
      case "notice": {
        const posted = await db.from("team_notices").insert({restaurant_id: restaurantId, ...run.row}).select("id").single();
        if (posted.error) throw new Error(posted.error.message.includes("3 notices") ? "There are already 3 notices up. Remove one first." : posted.error.message);
        if (run.phones) notify("team_notice", (posted.data as {id: string}).id);
        return "Posted. It's on everyone's dashboard.";
      }
      case "time_off":
        fail((await db.rpc("decide_time_off", {request_id: run.id, approve: run.approve})).error);
        notify("time_off_decided", run.id);
        return run.approve ? "Time off approved. They're told." : "Time off not approved. They're told.";
      case "shift_change":
        fail((await db.rpc("decide_shift_change", {change: run.id, approve: run.approve})).error);
        notify("shift_change_decided", run.id);
        return run.approve ? "Approved. The schedule is updated and they're told." : "Not approved. The shift stays as it was.";
      case "availability":
        fail((await db.rpc("decide_availability", {row_id: run.id, approve: run.approve})).error);
        return run.approve ? "Accepted. The schedule now counts it." : "Not accepted. They show as available again.";
      case "message": {
        const me = (await db.auth.getUser()).data.user?.id;
        if (!me) throw new Error("Please sign in again.");
        const sent = await db.from("chat_messages").insert({restaurant_id: restaurantId, channel: dm(me, run.to), user_id: me, body: run.body}).select("id").single();
        fail(sent.error);
        notify("chat_message", (sent.data as {id: string}).id);
        return "Sent.";
      }
    }
  }
  const setAction = (ti: number, ai: number, change: Partial<Action>) =>
    setTurns(current => current.map((t, i) => i === ti && t.actions ? {...t, actions: t.actions.map((a, j) => j === ai ? {...a, ...change} : a)} : t));
  async function confirm(list: [number, number][]) {
    if (!supabase || confirming) return;
    setError(""); setMessage("");
    let done = 0;
    for (const [ti, ai] of list) {
      const action = turns[ti]?.actions?.[ai];
      if (!action || action.state) continue;
      setConfirming(`${ti}:${ai}`);
      try {
        setAction(ti, ai, {state: "done", result: await perform(action.card.run)});
        done += 1;
      } catch (e) {
        setAction(ti, ai, {state: "failed"});
        setError(e instanceof Error ? e.message : String((e as {message?: string})?.message ?? e));
        break;
      }
    }
    setConfirming("");
    if (done) setMessage(done === 1 ? "Done" : `Done: ${done} things`);
  }
  const change = () => { setChanging(true); box.current?.focus(); };
  const waitingCards = turns.flatMap((t, ti) => (t.actions ?? []).flatMap((a, ai) => a.state ? [] : [[ti, ai] as [number, number]]));
  // Confirm all only answers requests that are waiting (approve or decline). Messages, notices, trainings
  // and study change what people see, so each one is read and confirmed on its own.
  const answerCards = waitingCards.filter(([ti, ai]) => ANSWERS.has(turns[ti].actions![ai].card.run.kind));
  const allAtOnce = answerCards.length > 1;
  const waiting = busy && (turns.at(-1)?.role === "user" || !!working);
  // One cobalt button on screen: several answers waiting, Confirm all; else the first waiting card's Confirm; none, Send.
  const pending = waitingCards.length > 0;

  return <section className="assistant mx-auto max-w-2xl">
    <ScreenHeader
      eyebrow={restaurantName}
      title="Assistant"
      info="Ask about the schedule, hours, the team's study and the shift reports, or ask it to set up a training, post a notice, answer requests or message someone. It only sees what your access lets you see, and it changes nothing until you confirm."
      action={turns.length > 0 && <button type="button" className="btn secondary shrink-0" disabled={busy || !!confirming} onClick={() => {setTurns([]); setError(""); setMessage(""); setChanging(false);}}><RotateCcw size={15} />New conversation</button>}
    />
    {off && <p className="panel mt-4 p-4 text-sm">The assistant isn’t switched on yet. The app’s owner needs to add the key (ANTHROPIC_API_KEY) in Vercel.</p>}
    <Notice text={error} error /><Notice text={message} />
    {!turns.length && !off && <div className="assistant-home mt-5">
      {GROUPS.map(group => <section key={group.title} className="tutor-step" aria-label={group.title}>
        <p className="section-chip">{group.title}</p>
        <div className="panel tutor-topics">
          {group.questions.map(q => <button key={q.en} type="button" className="tutor-topic" disabled={busy} onClick={() => void ask(es() ? q.es : q.en)}>
            <span className="flex-1 font-semibold">{q.en}</span>
            <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
          </button>)}
        </div>
      </section>)}
    </div>}
    {turns.length > 0 && <div className="tutor-chat mt-5" aria-live="polite">
      {turns.map((t, i) => <div key={i} className={`assistant-turn ${t.role}`}>
        {t.content && (t.role === "assistant"
          ? <AssistantReply text={t.content} people={people} last={i === turns.length - 1 && !busy} onAsk={q => void ask(q)} />
          : <p className={`tutor-bubble ${t.role}`} data-no-translate>{t.content}</p>)}
        {t.actions?.map((a, ai) => <section key={ai} className={`assistant-proposal assistant-action${a.state ? ` ${a.state}` : ""}`} aria-label={a.card.heading}>
          <p className="tutor-lead-eyebrow">{a.state === "done" ? a.card.heading : `Proposal · ${a.card.heading}`}</p>
          <h3 className="assistant-action-title" data-no-translate>{a.card.title}</h3>
          <dl>
            {a.card.facts.map((f, k) => <Fragment key={k}><dt>{f.label}</dt><dd data-no-translate>{f.value}</dd></Fragment>)}
          </dl>
          {!a.state && a.card.people && a.card.people.length > 1 && <p className="assistant-action-people" data-no-translate>
            {a.card.people.slice(0, 10).map((p, k) => <span key={k} className={p.out ? "out" : undefined}>{p.name}</span>)}
            {a.card.people.length > 10 && <span>+{a.card.people.length - 10}</span>}
          </p>}
          {!a.state && a.card.warnings.length > 0 && <ul className="assistant-action-checks">
            {a.card.warnings.map((w, k) => <li key={k} className={w.tone}><span className="assistant-action-mark" aria-hidden="true">{w.tone === "ok" ? <Check size={12} /> : "!"}</span><span data-no-translate>{w.text}</span></li>)}
          </ul>}
          {!a.state ? <div className="assistant-proposal-actions">
            <button type="button" className={!allAtOnce && waitingCards[0]?.[0] === i && waitingCards[0]?.[1] === ai ? "btn" : "btn secondary"} disabled={!!confirming || busy} onClick={() => void confirm([[i, ai]])}>{confirming === `${i}:${ai}` ? "Working…" : "Confirm"}</button>
            <button type="button" className="btn secondary" disabled={!!confirming || busy} onClick={change}>Change something</button>
            <button type="button" className="btn secondary" disabled={!!confirming} onClick={() => setAction(i, ai, {state: "cancelled"})}>Cancel</button>
            <span className="muted text-xs">Nothing changes until you confirm.</span>
          </div> : a.state === "done"
            ? <p className="assistant-proposal-done"><Check size={15} aria-hidden="true" />{a.result}</p>
            : <p className="muted text-sm">{a.state === "replaced" ? "Replaced by the card below. Nothing was changed." : a.state === "failed" ? "It didn't go through. Nothing was changed." : "Cancelled. Nothing was changed."}</p>}
        </section>)}
      </div>)}
      {allAtOnce && !busy && <div className="assistant-confirm-all">
        <button type="button" className="btn" disabled={!!confirming} onClick={() => void confirm(answerCards)}>{`Confirm all answers (${answerCards.length})`}</button>
      </div>}
      {waiting && <p className="tutor-bubble assistant muted" role="status">{working || "…"}</p>}
      <div ref={end} />
    </div>}
    {!off && <form className="tutor-input mt-4" onSubmit={send}>
      <textarea ref={box} aria-label="Your question" rows={2} maxLength={MAX_CHARS} value={draft} placeholder={changing ? "Tell me what to change" : "Ask anything about your restaurant, or ask me to do something"} onChange={e => setDraft(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(draft); } }} />
      <button type="submit" className={pending ? "btn secondary" : "btn"} disabled={busy || !draft.trim()} aria-label="Send"><Send size={16} /></button>
    </form>}
    {!off && <AiNote about="work" />}
  </section>;
}

// A reply with real bold and bullets, team names as chips, a quiet source line and follow-up questions
// (Gaby, Dec 27; mockup knowledge-and-assistant.html, option B). The words stay the assistant's own.
function Bold({text}: {text: string}) {
  return <>{boldPieces(text).map((p, k) => p.bold ? <b key={k}>{p.text}</b> : <Fragment key={k}>{p.text}</Fragment>)}</>;
}
const initialsOf = (name: string) => name.split(/[\s,]+/).filter(w => /^\p{L}/u.test(w)).map(w => w[0]).join("").slice(0, 2).toUpperCase() || "?";
// One row per person: initials, the name on one line, the detail under it (Gaby, Dec 27: rows read better than chips).
function PeopleRows({people}: {people: {name: string; detail: string}[]}) {
  return <div className="ar-rows">{people.map((c, m) => <div key={m} className="ar-row"><i aria-hidden="true">{initialsOf(c.name)}</i><span><b>{c.name}</b>{c.detail && <small>{c.detail}</small>}</span></div>)}</div>;
}
function AssistantReply({text, people, last, onAsk}: {text: string; people: Person[]; last: boolean; onAsk: (q: string) => void}) {
  const reply = readReply(text, people);
  // The assistant already answers in the reader's language, so only the "Assistant" label is translated.
  return <div className="tutor-bubble assistant ar-reply">
    <p className="ar-who"><span aria-hidden="true">H</span>Assistant</p>
    <div className="ar-body" data-no-translate>{reply.blocks.map((b, k) => b.kind === "p"
      ? <p key={k} className={b.quiet ? "ar-source" : undefined}><Bold text={b.text} /></p>
      : b.items.every(it => it.chips)
        ? <div key={k} className="ar-groups">{b.items.map((it, n) => <section key={n} className="ar-group">
            <h4>{it.label}<small>{it.chips!.length}</small></h4>
            <PeopleRows people={it.chips!} />
          </section>)}</div>
        : <ul key={k} className="ar-list">{b.items.map((it, n) => <li key={n}>
            {it.label && <b>{`${it.label}: `}</b>}
            {it.chips ? <PeopleRows people={it.chips} /> : <Bold text={it.text} />}
          </li>)}</ul>)}</div>
    {last && reply.next.length > 0 && <div className="ar-next" data-no-translate>{reply.next.map(q => <button key={q} type="button" className="btn secondary" onClick={() => onAsk(q)}>{q}</button>)}</div>}
  </div>;
}
