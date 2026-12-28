"use client";
// Tutor: the team's coach (Gaby, Dec 2026). A 2-minute round of one-tap cards the coach writes from
// the restaurant's own cards (app/api/tutor/round, lib/tutor-round.ts), and the coach to talk to
// about the menu, the story, the standards and the words (app/api/tutor, lib/tutor.ts). How each card
// went is remembered (tutor_practice, migration 057): rounds start with what the person missed, and
// TutorProgress shows it on My progress. None of it is a quiz score: the quiz is what counts.
import { AiNote } from "./ai-note";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Check, ChevronRight, Flame, GraduationCap, MessageCircle, Pin, Play, Send, Smile, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { MenuItem } from "@/lib/menu";
import { CONTENT_TYPES, categoryOf, contentTypeOf, type ContentType } from "@/lib/categories";
import { MAX_CHARS, MAX_TURNS, lastResults, toReview, type PracticeRow, type TutorTurn } from "@/lib/tutor";
import { pickRound, streakDays, type RoundCard, type RoundQuestion } from "@/lib/tutor-round";
import { guestQuestion, type GuestQuestion } from "@/lib/tutor-guest";
import { partsOf } from "@/lib/tutor-chat";
import { asksAllergy, isTyped, matchAsk } from "@/lib/tutor-ask";
import { readSources } from "@/lib/allergen-sources";
import type { ProgressRow } from "./quiz";
import { studyState, type MyAssignment } from "./my-progress";
import { Notice, ScreenHeader } from "./ui";
import { AllergenList } from "./allergen-sources";
import { currentLang } from "./language";
import { useTaxonomy } from "./taxonomy";
import { settlePage } from "./settle-page";

// Every starter is sent as the person's first message, in the language they use the app in (the
// conversation itself isn't run through the translator).
type Mode = "ask" | "teach" | "guest";
const es = () => currentLang() === "es";
const topicPrompt = (mode: Mode, name: string) => mode === "teach"
  ? (es() ? `Explícame ${name}: cuéntame cada ficha y luego pregúntame.` : `Teach me the ${name}: explain each card, then ask me about it.`)
  : mode === "guest"
    ? (es() ? `Quiero practicar ventas con ${name}: haz de cliente en mi mesa, déjame describir, recomendar y vender, y luego dime qué haría mi venta aún mejor.` : `I want to practise selling the ${name}: be a guest at my table, let me describe, recommend and sell, then tell me what would make my sale even better.`)
    : (es() ? `Pregúntame sobre ${name}, una ficha a la vez.` : `Quiz me on the ${name}, one card at a time.`);
const allergenPrompt = (mode: Mode, library: string) => mode === "teach"
  ? (es() ? `Explícame los alérgenos de ${library} y luego pregúntame.` : `Explain the allergens in ${library}, then ask me about them.`)
  : mode === "guest"
    ? (es() ? `Haz de cliente con una alergia alimentaria y déjame recomendarte algo de ${library}. Luego dame consejos.` : `Play a guest with a food allergy and let me recommend something from ${library}. Coach me afterwards.`)
    : (es() ? `Pregúntame los alérgenos de ${library}, un plato a la vez.` : `Quiz me on the allergens in ${library}, one item at a time.`);
const restaurantPrompt = (mode: Mode, what: "story" | "standards") => what === "story"
  ? (mode === "ask" ? (es() ? "Pregúntame sobre la historia del restaurante." : "Ask me about the story of the restaurant.") : (es() ? "Enséñame la historia del restaurante." : "Teach me the story of the restaurant."))
  : (mode === "ask" ? (es() ? "Pregúntame sobre nuestros estándares, uno a la vez." : "Quiz me on our standards, one at a time.") : (es() ? "Ayúdame a aprender nuestros estándares, uno a la vez." : "Help me learn our standards, one at a time."));
// One dish, picked in the Practise selling or Allergens sheet.
const dishPrompt = (mode: "guest" | "allergens", dish: string, section: string) => mode === "guest"
  ? (es() ? `Quiero practicar vender "${dish}" (${section}): haz de cliente en mi mesa, déjame describir, recomendar y vender, y luego dime qué haría mi venta aún mejor.` : `I want to practise selling the "${dish}" (${section}): be a guest at my table, let me describe, recommend and sell it, then tell me what would make my sale even better.`)
  : (es() ? `Pregúntame los alérgenos de "${dish}" (${section}).` : `Quiz me on the allergens of "${dish}" (${section}).`);
const practiceCard = (name: string) => es() ? `Quiero practicar la ficha "${name}". Hazme preguntas sobre ella.` : `I want to practice the card "${name}". Ask me about it.`;
// The ready questions about a dish found in the ask box.
// What a conversation is about, for its header. A dish keeps its name as the menu writes it.
type Topic = {title: string; sub?: string; dish?: boolean};
type DishAsk = "in" | "describe" | "with";
const dishAsk = (what: DishAsk, dish: string, section: string) => what === "in"
  ? (es() ? `¿Qué lleva "${dish}" (${section})?` : `What's in the "${dish}" (${section})?`)
  : what === "describe"
    ? (es() ? `¿Cómo le describo "${dish}" (${section}) a un cliente?` : `How do I describe the "${dish}" (${section}) to a guest?`)
    : (es() ? `¿Qué recomiendo para acompañar "${dish}" (${section})?` : `What can I recommend to go with the "${dish}" (${section})?`);
const FAILED = "Couldn't reach the tutor. Check your connection and try again.";

// This person's practice in this restaurant, newest first. Null until loaded, or when migration 057
// hasn't run (then there is nothing to show).
function usePractice(restaurantId: string, userId: string) {
  const [rows, setRows] = useState<PracticeRow[] | null>(null);
  const load = useCallback(async () => {
    const result = await supabase?.from("tutor_practice").select("menu_item_id, result, missed, created_at").eq("restaurant_id", restaurantId).eq("user_id", userId)
      .order("created_at", {ascending: false}).limit(500);
    if (result) setRows(result.error ? null : (result.data ?? []) as PracticeRow[]);
  }, [restaurantId, userId]);
  useEffect(() => { void load(); }, [load]);
  return [rows, load] as const;
}

// The coach's line in a chat bubble: **bold** shows as bold (the tutor writes it, and the stars used to
// show as they are). Nothing else is read as formatting.
// The coach's **bold** shows as bold and *italics* (a scene in a role-play) as italics; a lone star left
// over is dropped, so no stars ever show.
function Rich({text}: {text: string}) {
  // A list item sits on its own line, its wrapped lines under its text.
  if (text.includes("• ")) return <>{text.split(/(?:^|\n)(• [^\n]*)\n?/).map((piece, i) => piece.startsWith("• ") ? <span key={i} className="tr-li"><Rich text={piece.slice(2)} /></span> : piece ? <Rich key={i} text={piece} /> : null)}</>;
  const parts = text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g);
  return <>{parts.map((part, i) => part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong>
    : part.startsWith("*") && part.endsWith("*") && part.length > 2 ? <em key={i}>{part.slice(1, -1)}</em>
    : part.replace(/\*+/g, ""))}</>;
}

type Step = {kind: "card"; q: RoundQuestion; again?: boolean} | {kind: "guest"; g: GuestQuestion};
const correctOf = (step: Step) => step.kind === "card" ? step.q.correct : step.g.correct;
// The key a step's first answer is kept under: the card, or the guest question about it.
const keyOf = (step: Step) => step.kind === "card" ? step.q.menu_item_id : `guest:${step.g.menu_item_id}`;
type Round = {
  status: "loading" | "ready" | "done";
  steps: Step[];
  at: number;
  picked: (number | null)[];
  inRow: number;
  best: number;
  started: number;
  ended?: number;
  firstTry: Map<string, boolean>;
};

// The Tutor (Gaby, Dec 2026): home with one Continue button, a 2-minute round of one-tap cards the
// coach writes (app/api/tutor/round), and the coach to talk to at any time. Practice never counts as
// passing; the end of a round sends the person to the real quiz when a dish is ready.
// Opened from a card ("Practice with the tutor"), it talks about that card straight away.
export function Tutor({restaurantId, restaurantName, userId, items, card, progress, onQuiz, onOpen}: {restaurantId: string; restaurantName: string; userId: string; items: MenuItem[]; card?: {name: string; onBack: () => void}; progress: ProgressRow[]; onQuiz: (item: MenuItem) => void; onOpen: (item: MenuItem) => void}) {
  const [turns, setTurns] = useState<(TutorTurn & {label?: string})[]>([]);
  // What the conversation is about, for its header: "Practise selling · Ceviches".
  const [topic, setTopic] = useState<Topic>({title: "Coach"});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [off, setOff] = useState(false);
  const [practice, reloadPractice] = usePractice(restaurantId, userId);
  const [round, setRound] = useState<Round | null>(null);
  const [sheet, setSheet] = useState(false);
  // A section opened from the Tutor home: its dishes and how the person did on each (Gaby, Dec 18).
  const [openSection, setOpenSection] = useState<{type: ContentType; name: string} | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({block: "end", behavior: "smooth"}); }, [turns, busy]);
  const started = useRef(false);
  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const tutorPlan = useTutorPlan(restaurantId, items, practice ?? [], progress);

  async function ask(text: string, label?: string, about?: Topic) {
    const content = text.trim().slice(0, MAX_CHARS);
    if (!content || busy || !supabase) return;
    if (!turns.length) setTopic(about ?? {title: "Coach"});
    const next = [...turns, {role: "user" as const, content, label}];
    const undo = (message: string) => { setTurns(turns); setDraft(content); setError(message); };
    setTurns(next); setDraft(""); setBusy(true); setError("");
    try {
      const {data: session} = await supabase.auth.getSession();
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: {"Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token ?? ""}`},
        body: JSON.stringify({restaurantId, messages: next.slice(-MAX_TURNS).map(({role, content}) => ({role, content})), lang: currentLang()}),
      }).catch(() => null);
      if (!response) return undo(FAILED);
      // Plain JSON means the tutor never started: not switched on, or the request was refused.
      if (!response.body || (response.headers.get("content-type") ?? "").includes("application/json")) {
        const result = await response.json().catch(() => null) as {configured?: boolean; error?: string} | null;
        if (result?.configured === false) { setOff(true); setTurns(turns); return; }
        return undo(result?.error ?? FAILED);
      }
      // Otherwise one JSON object per line: pieces of the answer, or why it stopped.
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "", reply = "", stopped = "";
      for (;;) {
        const {value, done} = await reader.read().catch(() => ({value: undefined, done: true}));
        buffer += decoder.decode(value, {stream: !done});
        const lines = buffer.split("\n");
        buffer = done ? "" : lines.pop() ?? "";
        for (const line of lines) {
          const piece = (() => { try { return JSON.parse(line) as {text?: string; error?: string}; } catch { return null; } })();
          if (piece?.text) { reply += piece.text; setTurns([...next, {role: "assistant", content: reply}]); }
          if (piece?.error) stopped = piece.error;
        }
        if (done) break;
      }
      if (!reply.trim()) return undo(stopped || FAILED);
      // Part of an answer is still worth reading; say it was cut short.
      if (stopped) setError(stopped);
    } finally { setBusy(false); void reloadPractice(); }
  }
  const send = (event?: FormEvent) => { event?.preventDefault(); void ask(draft); };
  // Once per card: the screen is remounted for each card, and the ref keeps a second effect run
  // (React's development double-run) from asking twice.
  useEffect(() => {
    if (!card || started.current) return;
    started.current = true;
    void ask(practiceCard(card.name), undefined, {title: "Practise a card", sub: card.name});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const waiting = busy && turns.at(-1)?.role === "user";

  // On a phone, the conversation fills the space under the top bar and the page behind it can't move, like
  // the team Chat: it follows the visible screen, so the answer box sits right on the keyboard (Gaby, Dec 18).
  const chatting = turns.length > 0 && !round;
  useEffect(() => {
    const root = document.documentElement, vv = window.visualViewport;
    if (!chatting || !window.matchMedia("(max-width: 760px)").matches) return;
    const fit = () => {
      settlePage();
      const offset = vv?.offsetTop ?? 0, visible = vv?.height ?? window.innerHeight;
      const head = document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
      const top = Math.max(head, offset, 0);
      root.style.setProperty("--tr-top", `${top}px`);
      root.style.setProperty("--tr-height", `${Math.max(240, offset + visible - top)}px`);
      end.current?.scrollIntoView({block: "end"});
    };
    fit();
    root.classList.add("tr-phone-open");
    vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit); window.addEventListener("resize", fit);
    // The keyboard takes a moment to slide away after the box lets go.
    let later = 0;
    const left = () => { window.clearTimeout(later); later = window.setTimeout(fit, 350); };
    document.addEventListener("focusout", left);
    return () => {
      window.clearTimeout(later); document.removeEventListener("focusout", left);
      vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit); window.removeEventListener("resize", fit);
      root.classList.remove("tr-phone-open"); root.style.removeProperty("--tr-top"); root.style.removeProperty("--tr-height");
    };
  }, [chatting]);

  // A new round: the screen picks the cards, the coach writes the questions.
  async function startRound(cardIds: string[]) {
    if (!cardIds.length || !supabase) return;
    setError(""); setSheet(false);
    setRound({status: "loading", steps: [], at: 0, picked: [], inRow: 0, best: 0, started: Date.now(), firstTry: new Map()});
    window.scrollTo(0, 0);
    const {data: session} = await supabase.auth.getSession();
    const response = await fetch("/api/tutor/round", {
      method: "POST",
      headers: {"Content-Type": "application/json", Authorization: `Bearer ${session.session?.access_token ?? ""}`},
      body: JSON.stringify({restaurantId, cardIds, lang: currentLang()}),
    }).catch(() => null);
    const result = response ? await response.json().catch(() => null) as {configured?: boolean; error?: string; questions?: RoundQuestion[]} | null : null;
    if (result?.configured === false) { setOff(true); setRound(null); return; }
    const questions = (result?.questions ?? []).filter(q => byId.has(q.menu_item_id));
    if (!questions.length) { setRound(null); setError(result?.error ?? "The coach couldn't get your round ready. Check your connection and try again."); return; }
    const steps: Step[] = questions.map(q => ({kind: "card", q}));
    // One guest question per round, about a card in it that has an allergen, just before the last card.
    const guest = guestQuestion(questions.map(q => byId.get(q.menu_item_id)!).map(item => ({id: item.id, name: item.name, allergens: item.allergens, details: item.details})));
    if (guest) steps.splice(Math.max(steps.length - 1, 1), 0, {kind: "guest", g: guest});
    setRound({status: "ready", steps, at: 0, picked: steps.map(() => null), inRow: 0, best: 0, started: Date.now(), firstTry: new Map()});
  }

  function answer(choice: number) {
    if (!round || round.status !== "ready" || round.picked[round.at] !== null) return;
    const step = round.steps[round.at];
    if (choice >= (step.kind === "card" ? step.q.options : step.g.options).length) return;
    const right = choice === correctOf(step);
    const picked = [...round.picked]; picked[round.at] = choice;
    const steps = [...round.steps];
    const firstTry = new Map(round.firstTry);
    if (step.kind === "guest") firstTry.set(keyOf(step), right);
    else if (!step.again) {
      firstTry.set(step.q.menu_item_id, right);
      // How it went is saved for the person, as the chat does (tutor_practice, migration 057).
      void supabase?.from("tutor_practice").insert({restaurant_id: restaurantId, menu_item_id: step.q.menu_item_id, result: right ? "correct" : "wrong", missed: right ? "" : step.q.topic.slice(0, 200)})
        .then(() => reloadPractice());
      // Missed: the same card comes back once, at the end of the round.
      if (!right) { steps.push({...step, again: true}); picked.push(null); }
    }
    const inRow = right ? round.inRow + 1 : 0;
    setRound({...round, steps, picked, inRow, best: Math.max(round.best, inRow), firstTry});
  }
  function next() {
    if (!round || round.picked[round.at] === null) return;
    if (round.at + 1 >= round.steps.length) setRound({...round, status: "done", ended: Date.now()});
    else setRound({...round, at: round.at + 1});
    window.scrollTo(0, 0);
  }
  // A right answer moves on by itself after 2 seconds; a wrong one waits for Next.
  const current = round?.status === "ready" ? round.steps[round.at] : null;
  const chosen = round?.status === "ready" ? round.picked[round.at] : null;
  const rightNow = current && chosen !== null && chosen !== undefined && chosen === correctOf(current);
  useEffect(() => {
    if (!rightNow || sheet) return;
    const timer = window.setTimeout(next, 2000);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rightNow, round?.at, sheet]);

  // Keys on a computer: 1–4 (or A–D) answer, Enter goes on, / opens the coach.
  useEffect(() => {
    if (round?.status !== "ready") return;
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName));
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
      const choice = "1234".indexOf(event.key) >= 0 ? "1234".indexOf(event.key) : "abcd".indexOf(event.key.toLowerCase());
      if (choice >= 0 && event.key.length === 1) { event.preventDefault(); answer(choice); return; }
      if (event.key === "Enter") { event.preventDefault(); next(); return; }
      if (event.key === "/") {
        event.preventDefault();
        setSheet(true);
        window.setTimeout(() => document.querySelector<HTMLTextAreaElement>(".tr-sheet textarea")?.focus(), 50);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const coach = <CoachChat hint={round ? "Ask the coach" : undefined} onReply={(text, label) => void ask(text, label)} onDone={() => {setTurns([]); setError("");}} turns={turns} waiting={waiting} busy={busy} draft={draft} setDraft={setDraft} send={send} off={off} endRef={end} />;

  // One centred column, on a phone and a computer; the coach opens over it (a sheet, or a panel on the right).
  if (round) return <section className="tr-round-wrap">
    <div className="tr-round">
    <RoundView round={round} byId={byId} progress={progress} error={error}
      onAnswer={answer} onNext={next} onClose={() => { setRound(null); setSheet(false); }}
      onCoach={() => setSheet(true)} onQuiz={onQuiz}
      onAgain={() => void startRound(round.steps.flatMap(s => s.kind === "card" && !s.again && round.firstTry.get(s.q.menu_item_id) === false ? [s.q.menu_item_id] : []))}
      onNew={() => tutorPlan.plan.ids.length ? void startRound(tutorPlan.plan.ids) : setRound(null)} />
    {round.status === "ready" && <AiNote about="food" />}
    {round.status === "ready" && <p className="tr-keys" aria-hidden="true"><span><kbd>1</kbd>–<kbd>4</kbd> answer</span><span><kbd>Enter</kbd> next</span><span><kbd>/</kbd> ask the coach</span></p>}
    </div>
    {sheet && <div className="tr-sheet-wrap" onClick={() => setSheet(false)}>
      <div className="tr-sheet" role="dialog" aria-modal="true" aria-label="Ask the coach" onClick={e => e.stopPropagation()}>
        <div className="tr-sheet-head"><span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span><b>Coach</b><button type="button" className="tr-icon" aria-label="Close" onClick={() => setSheet(false)}><X size={16} /></button></div>
        {coach}
      </div>
    </div>}
  </section>;

  return <section className={`tutor mx-auto max-w-2xl${chatting ? " tr-chatting" : ""}`}>
    {card && <button type="button" className="btn secondary mb-4" onClick={card.onBack}><ArrowLeft size={16} /><span data-no-translate>{card.name}</span></button>}
    {turns.length > 0 ? <div className="tr-chat-head">
      <button type="button" className="btn secondary back-btn" disabled={busy} onClick={() => {setTurns([]); setError("");}}><ArrowLeft size={16} aria-hidden="true" />Tutor</button>
      <span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span>
      <span className="tr-chat-title"><b data-no-translate={topic.dish || undefined}>{topic.title}</b>{topic.sub && <small data-no-translate>{topic.sub}</small>}</span>
    </div> : openSection ? null : <ScreenHeader
      eyebrow={restaurantName}
      title="Tutor"
      info="Practise in 2 minutes: the coach asks, you tap, and it remembers what you missed. Practice never counts as passing: the quiz does. Allergens: it only repeats what the cards say; when in doubt, ask the chef or a manager."
      action={practice && streakDays(practice) > 0 ? <span className="tr-streak"><Flame size={14} aria-hidden="true" />{`${streakDays(practice)} ${streakDays(practice) === 1 ? "day" : "days"}`}</span> : null}
    />}
    {off && <p className="panel mt-4 p-4 text-sm">The tutor isn’t switched on yet. The app’s owner needs to add the tutor’s key (ANTHROPIC_API_KEY) in Vercel.</p>}
    <Notice text={error} error />
    {!turns.length && !off && openSection && <SectionView section={openSection} tutorPlan={tutorPlan} practice={practice ?? []} progress={progress} busy={busy}
      onBack={() => { setOpenSection(null); window.scrollTo(0, 0); }} onRound={ids => void startRound(ids)} onOpen={onOpen} />}
    {!turns.length && !off && !openSection && <TutorHome tutorPlan={tutorPlan} busy={busy} onSection={(type, name) => { setOpenSection({type, name}); window.scrollTo(0, 0); }} onRound={ids => void startRound(ids)} onAsk={(text, label, about) => void ask(text, label, about)} items={items} draft={draft} setDraft={setDraft} />}
    {turns.length > 0 && coach}
    {!turns.length && !off && !openSection && <AiNote about="food" />}
  </section>;
}

// The answer box: grows with what is written, up to 5 lines, then scrolls inside; Return sends (Gaby, Dec 18).
function AnswerBox({value, setValue, placeholder, busy, onSend}: {value: string; setValue: (v: string) => void; placeholder: string; busy: boolean; onSend: () => void}) {
  const box = useRef<HTMLTextAreaElement>(null);
  // As tall as its text, up to five lines. Measured again on tap: on a phone the text is bigger while typing.
  const fit = () => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 5 * 22 + 22)}px`;
  };
  useEffect(fit, [value]);
  return <>
    <textarea ref={box} rows={1} aria-label="Your message" maxLength={MAX_CHARS} value={value} placeholder={placeholder} enterKeyHint="send"
      onChange={e => setValue(e.target.value)} onFocus={fit} onBlur={fit}
      onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy && value.trim()) onSend(); } }} />
    <button type="submit" className="tutor-send" disabled={busy || !value.trim()} aria-label="Send"><Send size={18} /></button>
  </>;
}

// The conversation with the coach: on the Tutor screen, and over a round when 💬 is tapped.
function CoachChat({turns, waiting, busy, draft, setDraft, send, off, endRef, hint, onReply, onDone}: {hint?: string; turns: (TutorTurn & {label?: string})[]; waiting: boolean; busy: boolean; draft: string; setDraft: (v: string) => void; send: (e?: FormEvent) => void; off: boolean; endRef: React.RefObject<HTMLDivElement | null>; onReply: (text: string, label: string) => void; onDone: () => void}) {
  const last = turns.at(-1)?.role === "assistant" ? partsOf(turns.at(-1)!.content) : [];
  const coached = last.some(part => part.kind === "tip");
  const guestWaits = !coached && last.some(part => part.kind === "guest");
  const say = (en: string, sp: string) => es() ? sp : en;
  // Dragging down on the conversation puts the keyboard away, as in Messages (Gaby, Dec 18).
  const touchY = useRef<number | null>(null);
  const dragged = (y: number) => {
    if (touchY.current !== null && y - touchY.current > 12 && document.activeElement instanceof HTMLTextAreaElement) {
      document.activeElement.blur();
      touchY.current = null;
    }
  };
  return <div className="tr-chat">
    {turns.length > 0 ? <div className="tutor-chat" aria-live="polite" data-no-translate
      onTouchStart={e => { touchY.current = e.touches[0]?.clientY ?? null; }}
      onTouchMove={e => dragged(e.touches[0]?.clientY ?? 0)}
      onTouchEnd={() => { touchY.current = null; }}>
      {turns.map((t, i) => t.role === "user" ? <p key={i} className="tutor-bubble user">{t.label ?? t.content}</p>
        : <div key={i} className="tr-said">{partsOf(t.content).map((part, k) => part.kind === "scene" ? <p key={k} className="tr-scene"><Rich text={part.text} /></p>
          : part.kind === "guest" ? <div key={k} className="tr-guest tr-guest-chat"><div className="tr-guest-head"><span className="tr-guest-face" aria-hidden="true"><Smile size={16} /></span><b>{say("Guest", "Cliente")}</b></div><p className="tr-guest-says">{`“${part.text}”`}</p></div>
          : <div key={k} className="tr-coach-line"><span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span><p className={`tutor-bubble assistant${part.kind === "tip" ? " tr-tip" : ""}`}>{part.kind === "tip" && <b className="tr-tip-label">{say("Coach’s tip", "Consejo del coach")}</b>}<Rich text={part.text} /></p></div>)}</div>)}
      {waiting && <div className="tr-coach-line"><span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span><p className="tutor-bubble assistant tr-typing" role="status" aria-label="The coach is writing"><i /><i /><i /></p></div>}
      <div ref={endRef} />
    </div> : <p className="muted text-sm">Ask anything about the menu, the restaurant or how to say it to a guest.</p>}
    {!busy && (guestWaits || coached) && <div className="tr-replies" role="group" aria-label="Suggested replies">
      {guestWaits && <button type="button" onClick={() => onReply(say("Give me a hint: what should I say to this guest?", "Dame una pista: ¿qué le digo a este cliente?"), say("Give me a hint", "Dame una pista"))}>Give me a hint</button>}
      {coached && <button type="button" onClick={() => onReply(say("Let's go again with a harder guest.", "Otra vez, con un cliente más difícil."), say("Again, harder guest", "Otra vez, más difícil"))}>Again, harder guest</button>}
      {coached && <button type="button" onClick={() => onReply(say("Let's practise selling another section.", "Practiquemos vender otra sección."), say("Another section", "Otra sección"))}>Another section</button>}
      {coached && <button type="button" onClick={onDone}>I’m done</button>}
    </div>}
    {turns.length >= MAX_TURNS && <p className="muted text-xs">Long conversation: the tutor now only remembers the most recent messages. Start a new one for a new topic.</p>}
    {!off && <form className="tutor-input" onSubmit={send}>
      <AnswerBox value={draft} setValue={setDraft} busy={busy} placeholder={hint ?? (guestWaits ? "Answer the guest" : "Type your answer or question")} onSend={() => send()} />
    </form>}
    {!off && <AiNote about="food" />}
  </div>;
}

function RoundView({round, byId, progress, error, onAnswer, onNext, onClose, onCoach, onQuiz, onAgain, onNew}: {round: Round; byId: Map<string, MenuItem>; progress: ProgressRow[]; error: string; onAnswer: (choice: number) => void; onNext: () => void; onClose: () => void; onCoach: () => void; onQuiz: (item: MenuItem) => void; onAgain: () => void; onNew: () => void}) {
  const total = round.steps.length;
  const segs = <span className="qz-segs" aria-hidden="true">{round.steps.map((step, i) => {
    const pick = round.picked[i];
    return <i key={i} className={pick !== null && pick !== undefined ? (pick === correctOf(step) ? "ok" : "no") : round.status === "ready" && i === round.at ? "cur" : ""} />;
  })}</span>;
  const top = <div className="qz-top tr-top">
    <button type="button" className="qz-close" onClick={onClose} aria-label="Leave the round"><X size={18} /></button>
    {round.status !== "loading" && segs}
    {round.inRow >= 2 && round.status === "ready" && <span className="tr-streak"><Flame size={14} aria-hidden="true" />{round.inRow}</span>}
    {round.status === "ready" && <button type="button" className="tr-icon" onClick={onCoach} aria-label="Ask the coach"><MessageCircle size={16} /></button>}
  </div>;

  if (round.status === "loading") return <>{top}<div className="tr-wait" role="status"><span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span><p>Your coach is getting your round ready…</p><span className="tr-typing" aria-hidden="true"><i /><i /><i /></span></div>
    <div className="tr-skel" aria-hidden="true"><i className="q" /><i /><i /><i /><i /></div></>;

  if (round.status === "done") {
    const firsts = round.steps.filter(s => s.kind === "guest" || !s.again);
    const right = firsts.filter(s => round.firstTry.get(keyOf(s))).length;
    const pct = firsts.length ? Math.round(right / firsts.length * 100) : 0;
    const seconds = Math.max(1, Math.round(((round.ended ?? Date.now()) - round.started) / 1000));
    const time = seconds >= 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds} s`;
    const cards = firsts.flatMap(s => s.kind === "card" ? [s.q] : []);
    const missed = cards.filter(q => round.firstTry.get(q.menu_item_id) === false);
    // Ready for the real quiz: right first time here, and not passed yet.
    const ready = cards.map(q => byId.get(q.menu_item_id)).find(item => item && round.firstTry.get(item.id) && studyState(item, progress) !== "passed");
    return <>{top}
      <div className="qz-ring tr-ring" style={{"--p": `${pct}%`} as React.CSSProperties}><div><b>{`${right}/${firsts.length}`}</b><small>right</small></div></div>
      <div className="qz-verdict"><h2>{pct >= 75 ? "Great round!" : pct >= 50 ? "Good practice!" : "Good start!"}</h2><p>{`${time} · best streak ${round.best}`}</p></div>
      {ready && <div className="panel tr-ready"><span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span><div><b data-no-translate>{ready.name}</b><p className="muted text-sm">You got it right: you’re ready for its quiz. The quiz is what counts.</p></div></div>}
      {missed.length > 0 && <div className="panel tr-missed">{missed.map(q => <div key={q.menu_item_id} className="tr-missed-row"><span className="font-semibold" data-no-translate>{byId.get(q.menu_item_id)?.name}</span><span className="tr-tag no">To review</span></div>)}</div>}
      <div className="qz-stick qz-acts">
        {ready ? <button type="button" className="btn qz-wide" onClick={() => onQuiz(ready)}>Take the quiz</button>
          : missed.length ? <button type="button" className="btn qz-wide" onClick={onAgain}>Practise what I missed</button>
          : <button type="button" className="btn qz-wide" onClick={onNew}>Another round</button>}
        {(ready || missed.length > 0) && <button type="button" className="btn secondary qz-wide" onClick={missed.length && ready ? onAgain : onNew}>{missed.length && ready ? "Practise what I missed" : "Another round"}</button>}
      </div>
    </>;
  }

  const step = round.steps[round.at];
  const pick = round.picked[round.at];
  const answered = pick !== null && pick !== undefined;
  const correct = correctOf(step);
  const right = answered && pick === correct;
  const options = step.kind === "card" ? step.q.options : step.g.options;
  const item = byId.get(step.kind === "card" ? step.q.menu_item_id : step.g.menu_item_id);
  return <>{top}
    <Notice text={error} error />
    {step.kind === "card" ? <>
      {item?.photo_url && <div className="qz-hero tr-hero"><img className="qz-fill" src={item.photo_url} alt="" aria-hidden="true" /><img src={item.photo_url} alt="" /></div>}
      <p className="tr-eyebrow"><span data-no-translate>{item?.name}</span>{` · ${round.at + 1} of ${total}`}</p>
      <h1 className="qz-q" data-no-translate>{step.q.prompt}</h1>
    </> : <>
      <div className="tr-guest">
        <div className="tr-guest-head"><span className="tr-guest-face" aria-hidden="true"><Smile size={18} /></span><b>A guest asks</b><span className="tr-alg">ALG</span></div>
        <p className="tr-guest-says">{`“${step.g.says}”`}</p>
      </div>
      <p className="tr-eyebrow">What do you say?</p>
    </>}
    <div className="qz-opts" role="group" aria-label="Answer choices">{options.map((option, i) => {
      const state = answered ? (i === correct ? "ok" : i === pick ? "no" : "dim") : "";
      return <button key={i} type="button" disabled={answered} className={`qz-opt ${state} ${step.kind === "guest" ? "tr-say" : ""}`} onClick={() => onAnswer(i)}>
        <span className="qz-l" aria-hidden="true">{state === "ok" ? <Check size={13} /> : state === "no" ? <X size={13} /> : String.fromCharCode(65 + i)}</span>
        <span className="qz-grow" data-no-translate={step.kind === "card" || undefined}>{option}</span>
      </button>;
    })}</div>
    {answered && <div role="status" className={`qz-card qz-fb tr-fb ${right ? "ok" : "no"}`} onClick={right ? onNext : undefined}>
      <span className="tr-coach-face" aria-hidden="true"><GraduationCap size={15} /></span>
      <div>
        <b>{right ? (step.kind === "guest" ? "Perfect." : round.inRow >= 2 ? `Right! ${round.inRow} in a row.` : "Right!") : "Not quite."}</b>
        {step.kind === "card" ? <>
          <p className="qz-text" data-no-translate><Rich text={step.q.explanation || step.q.options[step.q.correct]} /></p>
          {right && step.q.tip && <p className="qz-text"><span>Tell guests:</span> <span data-no-translate>{step.q.tip}</span></p>}
          {!right && !step.again && <p className="qz-text">It comes back at the end of the round.</p>}
        </> : <p className="qz-text">{step.g.why}</p>}
      </div>
    </div>}
    {step.kind === "guest" && <p className="qz-alg"><span>ALG</span>Always confirm with the kitchen.</p>}
    {answered && right && <><span className="tr-auto" aria-hidden="true"><i key={round.at} /></span><p className="qz-hint tr-faster" onClick={onNext}>Tap to go faster</p></>}
    {answered && !right && <div className="qz-stick"><button type="button" className="btn qz-wide" onClick={onNext}>{round.at + 1 >= total ? "See my round" : "Next"}</button></div>}
  </>;
}

// The home screen: the round's one button, then the sections to pick from, then other ways to
// practise with the coach (selling, allergens, the restaurant).
// What the Tutor offers: the menu in the person's order, its sections with how much was practised,
// and the next round (lib/tutor-round.ts).
function useTutorPlan(restaurantId: string, items: MenuItem[], practice: PracticeRow[], progress: ProgressRow[]) {
  const {namesFor} = useTaxonomy();
  const assigned = useAssigned(restaurantId);
  const libraries = CONTENT_TYPES.filter(type => items.some(item => contentTypeOf(item) === type));
  const practised = new Set(practice.map(row => row.menu_item_id));
  const last = lastResults(practice);
  const passed = new Set(items.filter(item => studyState(item, progress) === "passed").map(item => item.id));
  // Sections that have cards, in the restaurant's order; any it hasn't placed come after, A to Z.
  const sectionsOf = (type: ContentType) => {
    const counts = new Map<string, {total: number; done: number; right: number}>();
    for (const item of items.filter(i => contentTypeOf(i) === type)) {
      const name = categoryOf(item), had = counts.get(name) ?? {total: 0, done: 0, right: 0};
      counts.set(name, {total: had.total + 1, done: had.done + (practised.has(item.id) ? 1 : 0), right: had.right + (last.get(item.id)?.last.result === "correct" ? 1 : 0)});
    }
    const order = namesFor(type).filter(name => counts.has(name));
    const rest = [...counts.keys()].filter(name => !order.includes(name)).sort((a, b) => a.localeCompare(b));
    return [...order, ...rest].map(name => ({name, ...counts.get(name)!}));
  };
  // The menu as the person sees it: library by library, section by section.
  const order: RoundCard[] = libraries.flatMap(type => sectionsOf(type).flatMap(section =>
    items.filter(item => contentTypeOf(item) === type && categoryOf(item) === section.name).map(item => ({id: item.id, name: item.name, category: categoryOf(item)}))));
  const plan = pickRound({order, practice, assigned, passed});
  return {
    libraries, sectionsOf, plan,
    includesAssigned: plan.ids.some(id => assigned.includes(id) && !passed.has(id)),
    sectionRound: (name: string) => pickRound({order, practice, section: name}).ids,
    dishesIn: (type: ContentType, section: string) => items.filter(item => contentTypeOf(item) === type && categoryOf(item) === section),
    newIn: (section: string | null) => plan.ids.slice(plan.toFix).every(id => order.find(card => card.id === id)?.category === section),
  };
}
type TutorPlan = ReturnType<typeof useTutorPlan>;

function TutorHome({tutorPlan, busy, onRound, onAsk, onSection, items, draft, setDraft}: {items: MenuItem[]; draft: string; setDraft: (v: string) => void; tutorPlan: TutorPlan; busy: boolean; onSection: (type: ContentType, name: string) => void; onRound: (ids: string[]) => void; onAsk: (text: string, label?: string, about?: Topic) => void}) {
  const {labelFor} = useTaxonomy();
  const {libraries, sectionsOf, plan, includesAssigned} = tutorPlan;
  const [picked, setPicked] = useState<ContentType | null>(null);
  const library = picked && libraries.includes(picked) ? picked : libraries[0] ?? "food";
  const fresh = plan.ids.length - plan.toFix;
  // The section is named only when every new card comes from it.
  const oneSection = tutorPlan.newIn(plan.theme);
  const summary = plan.toFix && fresh ? `${plan.toFix} to fix · ${fresh} new` : plan.toFix ? `${plan.toFix} to fix` : `${plan.ids.length} ${plan.ids.length === 1 ? "card" : "cards"}`;
  const sections = sectionsOf(library);
  const [choosing, setChoosing] = useState<"guest" | "allergens" | null>(null);

  return <div className="tutor-home mt-5">
    {choosing && <PracticePicker mode={choosing} tutorPlan={tutorPlan} start={library} onClose={() => setChoosing(null)}
      onPick={(section, dish) => {
        setChoosing(null);
        const title = choosing === "guest" ? "Practise selling" : "Allergens";
        const sub = dish ? `${section} · ${dish}` : section;
        const label = `${es() ? (choosing === "guest" ? "Practicar vender" : "Alérgenos") : title}: ${dish ?? section}`;
        onAsk(dish ? dishPrompt(choosing, dish, section) : choosing === "guest" ? topicPrompt("guest", section) : allergenPrompt("ask", section), label, {title, sub});
      }} />}
    {/* Asking comes first: the box used to sit under everything else (Gaby, Dec 28; mockup tutor-b). */}
    <AskCard items={items} busy={busy} draft={draft} setDraft={setDraft} onAsk={onAsk}>
      <div className="tk-chips tk-ways" role="group" aria-label="Talk with the coach">
        <button type="button" className="tk-chip" disabled={busy || !sections.length} onClick={() => setChoosing("guest")}>Practise selling</button>
        <button type="button" className="tk-chip" disabled={busy} onClick={() => setChoosing("allergens")}>Allergens</button>
        <button type="button" className="tk-chip" disabled={busy} onClick={() => onAsk(restaurantPrompt("ask", "story"), es() ? "Nuestra historia" : "Our story", {title: "Our story"})}>Our story</button>
        <button type="button" className="tk-chip" disabled={busy} onClick={() => onAsk(restaurantPrompt("ask", "standards"), es() ? "Estándares" : "Standards", {title: "Standards"})}>Standards</button>
      </div>
    </AskCard>

    {plan.ids.length > 0 && <section className="panel tk-round" aria-label="Your round">
      <span className="tk-face" aria-hidden="true"><GraduationCap size={18} /></span>
      <div className="tk-round-what">
        <h2 className="tk-title">Your 2-minute round</h2>
        <p className="tk-sub">{summary}{plan.theme && fresh > 0 && oneSection ? <> · <span data-no-translate>{plan.theme}</span></> : null}</p>
        {includesAssigned && <p className="tk-sub"><Pin size={12} aria-hidden="true" /> Includes your assigned study</p>}
      </div>
      <button type="button" className="btn" disabled={busy} onClick={() => onRound(plan.ids)}>Continue<Play size={13} aria-hidden="true" /></button>
    </section>}

    <section className="tutor-step" aria-label="Pick a section">
      <h2 className="tk-title">Practise a section</h2>
      {libraries.length > 1 && <div className="category-tabs" role="group" aria-label="Menu">
        {libraries.map(type => <button key={type} type="button" aria-pressed={library === type} onClick={() => setPicked(type)}><span data-no-translate>{labelFor(type).name}</span></button>)}
      </div>}
      {sections.length > 0 && <div className="panel tutor-topics tk-sections">
        {sections.map(section => <button key={section.name} type="button" className="tutor-topic" disabled={busy} onClick={() => onSection(library, section.name)}>
          <span className="tutor-topic-body">
            <span className="tutor-topic-line"><span className="font-semibold" data-no-translate>{section.name}</span><span className="muted text-xs">{section.done === 0 ? "Not practised" : `${section.done} of ${section.total}`}</span></span>
            <ResultBar right={section.right} review={section.done - section.right} total={section.total} />
          </span>
          <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
        </button>)}
      </div>}
    </section>

  </div>;
}

// The ask box and what it finds while someone types (lib/tutor-ask.ts): dishes with ready questions, and for
// an allergy question, the allergens exactly as the card has them, before the coach says anything.
const SHOWN = 5;
function AskCard({items, busy, draft, setDraft, onAsk, children}: {items: MenuItem[]; busy: boolean; draft: string; setDraft: (v: string) => void; onAsk: (text: string, label?: string, about?: Topic) => void; children: ReactNode}) {
  const found = useMemo(() => matchAsk(draft, items), [draft, items]);
  const [open, setOpen] = useState<string | null>(null);
  const [showing, setShowing] = useState<string | null>(null);
  // Five of each list, then "See all".
  const [all, setAll] = useState<"dishes" | "within" | "both" | null>(null);
  const about = (item: MenuItem): Topic => ({title: item.name, sub: categoryOf(item), dish: true});
  const send = () => { if (draft.trim() && !busy) onAsk(draft, undefined, found.dishes.length === 1 ? about(found.dishes[0]) : undefined); };
  const pick = (item: MenuItem, text: string, en: string, sp: string) => onAsk(text, es() ? sp : en, about(item));
  const row = (item: MenuItem) => {
    const on = open === item.id;
    return <div key={item.id} className="tk-dish">
      <button type="button" className="tk-row" aria-expanded={on} onClick={() => { setOpen(on ? null : item.id); setShowing(null); }}>
        <span className="tk-row-what" data-no-translate><b>{item.name.split(/(\s+)/).map((word, i) => word.trim() && isTyped(word, found.words, found.kind === "question") ? <mark key={i}>{word}</mark> : word)}</b><small>{categoryOf(item)}</small></span>
        <ChevronRight size={16} className="muted shrink-0 tk-chev" aria-hidden="true" />
      </button>
      {on && <div className="tk-chips">
        <button type="button" className="tk-chip" disabled={busy} onClick={() => pick(item, dishAsk("in", item.name, categoryOf(item)), "What's in it?", "¿Qué lleva?")}>What&apos;s in it?</button>
        {!found.allergy && <button type="button" className="tk-chip" aria-pressed={showing === item.id} onClick={() => setShowing(showing === item.id ? null : item.id)}>Allergens</button>}
        <button type="button" className="tk-chip" disabled={busy} onClick={() => pick(item, dishAsk("describe", item.name, categoryOf(item)), "How do I describe it?", "¿Cómo lo describo?")}>How do I describe it?</button>
        <button type="button" className="tk-chip" disabled={busy} onClick={() => pick(item, dishAsk("with", item.name, categoryOf(item)), "What goes with it?", "¿Con qué va bien?")}>What goes with it?</button>
        <button type="button" className="tk-chip" disabled={busy} onClick={() => pick(item, practiceCard(item.name), "Practise it", "Practicarlo")}>Practise it</button>
      </div>}
      {(found.allergy || (on && showing === item.id)) && <CardAllergens item={item} />}
    </div>;
  };
  const list = (which: "dishes" | "within") => {
    const dishes = found[which], whole = all === which || all === "both";
    return <>
      {(whole ? dishes : dishes.slice(0, SHOWN)).map(row)}
      {!whole && dishes.length > SHOWN && <button type="button" className="tk-more" onClick={() => setAll(all ? "both" : which)}>{`See all ${dishes.length} dishes`}</button>}
    </>;
  };
  return <section className="panel tk-ask" aria-label="Ask the coach">
    <div className="tk-head">
      <span className="tk-face" aria-hidden="true"><GraduationCap size={18} /></span>
      <div><h2 className="tk-title">What do you want to know?</h2><p className="tk-sub">Ask about any dish, our story or how we serve.</p></div>
    </div>
    <form className="tutor-input tk-box" onSubmit={event => { event.preventDefault(); send(); }}>
      <MessageCircle size={16} className="tk-box-ico" aria-hidden="true" />
      <AnswerBox value={draft} setValue={text => { setDraft(text); setOpen(null); setShowing(null); setAll(null); }} busy={busy} placeholder="Ask about a dish or anything" onSend={send} />
    </form>
    {found.kind === "empty" ? children : <div className="tk-found">
      {found.kind === "question" && <button type="button" className="tk-row" disabled={busy} onClick={send}>
        <MessageCircle size={16} className="tk-row-ico" aria-hidden="true" />
        <span className="tk-row-what"><b>Ask the coach:</b> <span data-no-translate>{draft.trim()}</span></span>
        <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
      </button>}
      {found.kind === "question" && found.dishes.length > 0 && <p className="tk-hint">{found.dishes.length === 1 ? "About this dish" : "About these dishes"}</p>}
      {list("dishes")}
      {found.within.length > 0 && <><p className="tk-hint">{`Has “${found.withinWords}” in it`}</p>{list("within")}</>}
      {found.within.length > 0 && asksAllergy(found.withinWords) && <p className="tk-hint">For a guest’s allergy, use the Allergy check: it reads the allergens too.</p>}
      {found.kind === "name" && <p className="tk-hint">Or finish your question and tap send.</p>}
    </div>}
  </section>;
}

// The allergens saved on the card, word for word; never the coach's own words.
function CardAllergens({item}: {item: MenuItem}) {
  const none = item.allergens.some(note => /^\s*(none|no allergens?)\s*$/i.test(note));
  return <section className="dish-allergens tk-allergens" aria-label="Allergen notes">
    <h3>Allergens on the card</h3>
    {none ? <p className="text-sm">No allergens recorded.</p> : item.allergens.length ? <AllergenList item={item} /> : <p className="text-sm">Allergen information not yet provided.</p>}
    {(none || !readSources(item.details, item.allergens).list.length) && <p className="dish-allergen-help">Always confirm with the kitchen before answering a guest.</p>}
  </section>;
}

// A section's bar: cobalt for right, red for missed or partly right, grey for not practised yet.
function ResultBar({right, review, total}: {right: number; review: number; total: number}) {
  const pct = (n: number) => `${total ? Math.round(100 * n / total) : 0}%`;
  return <span className="tutor-bar tr-result-bar" aria-hidden="true"><span className="ok" style={{width: pct(right)}} /><span className="no" style={{width: pct(review)}} /></span>;
}

const ago = (iso: string) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

// A section's page: how it is going, one button to practise it, and every dish with how the person did
// the last time they practised it, and whether they passed its quiz (Gaby, Dec 18).
function SectionView({section, tutorPlan, practice, progress, busy, onBack, onRound, onOpen}: {section: {type: ContentType; name: string}; tutorPlan: TutorPlan; practice: PracticeRow[]; progress: ProgressRow[]; busy: boolean; onBack: () => void; onRound: (ids: string[]) => void; onOpen: (item: MenuItem) => void}) {
  const {labelFor} = useTaxonomy();
  const dishes = tutorPlan.dishesIn(section.type, section.name);
  const last = lastResults(practice);
  const right = dishes.filter(item => last.get(item.id)?.last.result === "correct").length;
  const review = dishes.filter(item => { const r = last.get(item.id)?.last.result; return r && r !== "correct"; }).length;
  const fresh = dishes.length - right - review;
  return <section className="tr-section mt-4" aria-label={section.name}>
    <button type="button" className="btn secondary back-btn" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />Tutor</button>
    <p className="eyebrow muted"><span data-no-translate>{labelFor(section.type).name}</span></p>
    <h2 className="tr-section-title" data-no-translate>{section.name}</h2>
    <div className="tr-section-sum">
      {right > 0 && <span className="tr-pill ok"><Check size={13} aria-hidden="true" />{`${right} right`}</span>}
      {review > 0 && <span className="tr-pill no"><X size={13} aria-hidden="true" />{`${review} to review`}</span>}
      {fresh > 0 && <span className="tr-pill">{`${fresh} not practised yet`}</span>}
    </div>
    <ResultBar right={right} review={review} total={dishes.length} />
    <button type="button" className="btn tr-section-go" disabled={busy || !dishes.length} onClick={() => onRound(tutorPlan.sectionRound(section.name))}>Practise this section<Play size={13} aria-hidden="true" /></button>
    <div className="panel tr-dishes">
      {dishes.map(item => {
        const r = last.get(item.id)?.last;
        const kind = !r ? "new" : r.result === "correct" ? "ok" : r.result === "partly" ? "part" : "no";
        const passed = studyState(item, progress) === "passed";
        return <button key={item.id} type="button" className="tr-dish" onClick={() => onOpen(item)}>
          <span className={`tr-dish-ico ${kind}`} aria-hidden="true">{kind === "ok" ? <Check size={14} /> : kind === "no" ? <X size={14} /> : kind === "part" ? "~" : null}</span>
          <span className="tr-dish-what">
            <b data-no-translate>{item.name}</b>
            <small className={kind}>{!r ? "Not practised yet" : r.result === "correct" ? "Got it right" : r.result === "partly" ? "Partly right" : "Missed it"}{r?.missed && kind !== "ok" ? <>: <span data-no-translate>{r.missed}</span></> : null}{r ? ` · ${ago(r.created_at)}` : ""}</small>
          </span>
          {passed && <span className="tr-tag-pass">Quiz passed</span>}
          <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
        </button>;
      })}
    </div>
    <p className="muted text-xs">Shows your last practice of each dish. The quiz is what counts.</p>
  </section>;
}

// What to practise selling, or which allergens to be asked about: the menu (Food, Cocktails, Wine & sake),
// then a section, then the whole section or one dish (Gaby, Dec 18).
function PracticePicker({mode, tutorPlan, start, onClose, onPick}: {mode: "guest" | "allergens"; tutorPlan: TutorPlan; start: ContentType; onClose: () => void; onPick: (section: string, dish?: string) => void}) {
  const {labelFor} = useTaxonomy();
  const [type, setType] = useState<ContentType>(start);
  const [open, setOpen] = useState<string | null>(null);
  const sections = tutorPlan.sectionsOf(type);
  return <div className="tr-sheet-wrap" onClick={onClose}>
    <div className="tr-sheet tr-picker" role="dialog" aria-modal="true" aria-label={mode === "guest" ? "Practise selling" : "Allergens"} onClick={e => e.stopPropagation()}>
      <div className="tr-sheet-head"><b>{mode === "guest" ? "Practise selling" : "Allergens"}</b><button type="button" className="tr-icon" aria-label="Close" onClick={onClose}><X size={16} /></button></div>
      <p className="muted text-sm">{mode === "guest" ? "What do you want to sell?" : "Which allergens do you want to practise?"}</p>
      {tutorPlan.libraries.length > 1 && <div className="category-tabs" role="group" aria-label="Menu">
        {tutorPlan.libraries.map(t => <button key={t} type="button" aria-pressed={type === t} onClick={() => {setType(t); setOpen(null);}}><span data-no-translate>{labelFor(t).name}</span></button>)}
      </div>}
      <div className="panel tr-pick-list">
        {sections.map(section => <div key={section.name}>
          <button type="button" className="tr-pick-sec" aria-expanded={open === section.name} onClick={() => setOpen(open === section.name ? null : section.name)}>
            <span className="font-semibold" data-no-translate>{section.name}</span>
            <span className="muted text-xs">{`${section.total} ${section.total === 1 ? "dish" : "dishes"}`}</span>
            <ChevronRight size={16} className="muted shrink-0" aria-hidden="true" />
          </button>
          {open === section.name && <div className="tr-pick-dishes">
            <button type="button" className="tr-pick-all" onClick={() => onPick(section.name)} data-no-translate>{es() ? `Toda la sección ${section.name}` : `All ${section.name}`}</button>
            {tutorPlan.dishesIn(type, section.name).map(item => <button key={item.id} type="button" onClick={() => onPick(section.name, item.name)}><span data-no-translate>{item.name}</span></button>)}
          </div>}
        </div>)}
      </div>
    </div>
  </div>;
}

// The dishes a manager asked this person to study (my_assignments, as on Home). Empty until loaded.
function useAssigned(restaurantId: string) {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void supabase?.rpc("my_assignments", {rid: restaurantId}).then(({data, error}) => {
      if (live && !error) setIds(((data ?? []) as MyAssignment[]).map(a => a.menu_item_id).filter(Boolean));
    });
    return () => { live = false; };
  }, [restaurantId]);
  return ids;
}

// On My progress: how many cards were practised with the tutor and which to review, each opening its
// card. Shows nothing until the person has practised (or before migration 057).
export function TutorProgress({restaurantId, userId, items, onOpen, onTutor}: {restaurantId: string; userId: string; items: MenuItem[]; onOpen: (item: MenuItem) => void; onTutor: () => void}) {
  const [practice] = usePractice(restaurantId, userId);
  if (!practice?.length) return null;
  const byId = new Map(items.map(item => [item.id, item]));
  const cards = new Set(practice.map(row => row.menu_item_id).filter(id => byId.has(id))).size;
  const review = toReview(practice).filter(row => byId.has(row.menu_item_id));
  return <section className="panel my-6 p-5" aria-label="Practice with the tutor">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Practice with the tutor</h2>
      <button type="button" className="btn secondary shrink-0" onClick={onTutor}><GraduationCap size={15} />Tutor</button>
    </div>
    <p className="muted mt-1 text-sm">{`${cards} ${cards === 1 ? "card" : "cards"} practised · ${review.length} to review`}</p>
    {review.length > 0 && <ul className="mt-3 space-y-2">{review.slice(0, 12).map(row => {
      const item = byId.get(row.menu_item_id)!;
      return <li key={row.menu_item_id}><button type="button" className="tutor-review-row" onClick={() => onOpen(item)}>
        <span className="font-semibold" data-no-translate>{item.name}</span>
        <span className="muted text-xs">{row.result === "wrong" ? "Missed" : "Partly right"}{row.missed ? <> · <span data-no-translate>{row.missed}</span></> : null}</span>
      </button></li>;
    })}</ul>}
  </section>;
}
