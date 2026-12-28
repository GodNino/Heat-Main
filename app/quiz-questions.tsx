"use client";
// A dish's quiz questions, for managers who edit the menu (docs/mockups/quiz-preguntas.html).
//
// Two ways in: the AI writes questions from the dish card (app/api/quiz-ai), or the manager writes
// them, with the AI's help to word them and to make up wrong answers. What the AI writes waits as a
// draft (quiz_drafts) until a manager saves it. The allergen question is built from the card, is
// always asked and can't be changed here. Each try shows up to 6 questions at random.
//
// QuizAiPanel is the whole-menu version, in Library settings; redoQuizAfterEdit runs after a dish is
// saved, when the restaurant asked for it.
import { AiNote } from "./ai-note";
import { useEffect, useRef, useState } from "react";
import { useLang } from "./language";
import { useCardRows } from "./card-fields-editor";
import { AllergenList } from "./allergen-sources";
import { cardEntries, hiddenCore } from "@/lib/card-fields";
import { ArrowLeft, Check, ChevronRight, Lock, PenLine, Plus, Sparkles, X } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { MenuItem } from "@/lib/menu";
import { expandCrossContamination } from "@/lib/menu";
import { quizSheet } from "@/lib/sheets";
import {
  DEFAULT_TOPIC, PICK, aiCount, allergenQuestion, editableQuestions, forSaving, managerPrompts, withAiQuestions,
  type BankQuestion, type BankQuiz,
} from "@/lib/quiz-bank";
import { DownloadSheet } from "./sheet-download";
import { Notice, ScreenHeader } from "./ui";

type Settings = {review_first: boolean; redo_on_change: boolean};
const DEFAULT_SETTINGS: Settings = {review_first: true, redo_on_change: true};
type AiAnswer = {configured?: boolean; error?: string; questions?: BankQuestion[]; question?: BankQuestion & {conflict?: string}; wrong?: string[]};

const OFF = "The AI isn't switched on for HEAT yet. You can still write questions yourself.";
const messageOf = (e: unknown) => e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as {message: unknown}).message) : "Please try again.";

async function askQuizAi(body: Record<string, unknown>): Promise<AiAnswer> {
  if (!supabase) throw new Error("Please reconnect to your workspace.");
  const {data} = await supabase.auth.getSession();
  const response = await fetch("/api/quiz-ai", {
    method: "POST",
    headers: {"Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}`},
    body: JSON.stringify(body),
  }).catch(() => null);
  if (!response) throw new Error("The AI couldn't be reached. Check your connection and try again.");
  const result = await response.json().catch(() => null) as AiAnswer | null;
  if (!result) throw new Error("The AI couldn't answer right now. Try again in a minute.");
  if (result.configured === false) throw new Error(OFF);
  if (result.error) throw new Error(result.error);
  return result;
}

async function loadQuiz(mid: string) {
  const {data, error} = await supabase!.rpc("manage_menu_quiz", {mid});
  if (error) throw error;
  return data as BankQuiz;
}
async function saveQuiz(mid: string, questions: BankQuestion[], version: string) {
  const {data, error} = await supabase!.rpc("manage_menu_quiz", {mid, questions, expected_version: version});
  if (error) throw error;
  return data as BankQuiz;
}
async function loadDraft(mid: string) {
  const {data, error} = await supabase!.from("quiz_drafts").select("questions").eq("menu_item_id", mid).maybeSingle();
  if (error) throw error;
  return (data?.questions ?? null) as BankQuestion[] | null;
}
async function keepDraft(mid: string, restaurantId: string, questions: BankQuestion[]) {
  const {error} = await supabase!.from("quiz_drafts").upsert({menu_item_id: mid, restaurant_id: restaurantId, questions, created_at: new Date().toISOString()});
  if (error) throw error;
}
async function dropDraft(mid: string) {
  const {error} = await supabase!.from("quiz_drafts").delete().eq("menu_item_id", mid);
  if (error) throw error;
}
async function publishAi(mid: string, ai: BankQuestion[]) {
  const quiz = await loadQuiz(mid);
  const saved = await saveQuiz(mid, withAiQuestions(quiz, ai), quiz.version);
  await dropDraft(mid);
  return saved;
}
async function loadSettings(restaurantId: string): Promise<Settings> {
  const {data} = await supabase!.from("quiz_ai_settings").select("review_first, redo_on_change").eq("restaurant_id", restaurantId).maybeSingle();
  return data ? data as Settings : DEFAULT_SETTINGS;
}

// The AI writes questions for one dish, and they wait as a draft or go straight into the quiz.
async function writeForDish(mid: string, restaurantId: string, reviewFirst: boolean) {
  const quiz = await loadQuiz(mid);
  const {questions = []} = await askQuizAi({action: "generate", menuItemId: mid, count: 10, avoid: managerPrompts(quiz)});
  if (!questions.length) return 0;
  if (reviewFirst) await keepDraft(mid, restaurantId, questions);
  else await publishAi(mid, questions);
  return questions.length;
}

// After a dish is saved: if the restaurant wants it and the AI wrote questions for this dish, it
// writes them again from the new card. Quiet when nothing needs doing; the answer is what to tell.
export async function redoQuizAfterEdit(mid: string, restaurantId: string): Promise<string> {
  if (!supabase) return "";
  try {
    const settings = await loadSettings(restaurantId);
    if (!settings.redo_on_change) return "";
    const [quiz, draft] = await Promise.all([loadQuiz(mid), loadDraft(mid)]);
    if (!aiCount(quiz) && !draft?.length) return "";
    const made = await writeForDish(mid, restaurantId, settings.review_first);
    if (!made) return "";
    return settings.review_first ? "The AI wrote new quiz questions for this dish. Review them before they reach the team." : "The AI rewrote this dish's quiz questions from the new card.";
  } catch {
    return "";
  }
}

const rightAnswer = (q: BankQuestion) => q.correct !== undefined && q.correct >= 0 ? q.options[q.correct] : "";
function Tag({q, custom}: {q: BankQuestion; custom: boolean}) {
  if (q.source === "ai") return <span className="qq-tag ai">AI</span>;
  return <span className="qq-tag">{custom ? "By you" : "Auto"}</span>;
}

type Screen = {name: "list"} | {name: "review"} | {name: "form"; index: number; from: "list" | "review"};

export function QuizQuestions({item, restaurantId, restaurantName, onClose, onSaved}: {item: MenuItem; restaurantId: string; restaurantName: string; onClose: () => void; onSaved: () => Promise<void>}) {
  const [quiz, setQuiz] = useState<BankQuiz | null>(null);
  const [draft, setDraft] = useState<BankQuestion[] | null>(null);
  const [keep, setKeep] = useState<boolean[]>([]);
  const [screen, setScreen] = useState<Screen>({name: "list"});
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [confirmAuto, setConfirmAuto] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [q, d] = await Promise.all([loadQuiz(item.id), loadDraft(item.id)]);
        if (!live) return;
        setQuiz(q); setDraft(d?.length ? d : null); setKeep((d ?? []).map(() => true));
      } catch (e) { if (live) setError(messageOf(e)); }
    })();
    return () => { live = false; };
  }, [item.id]);
  useEffect(() => { window.scrollTo(0, 0); }, [screen.name]);

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label); setError(""); setMessage("");
    try { await work(); } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  const generate = () => run("generate", async () => {
    if (!quiz) return;
    const avoid = [...managerPrompts(quiz), ...(screen.name === "review" && draft ? draft.map(q => q.prompt) : [])];
    const {questions = []} = await askQuizAi({action: "generate", menuItemId: item.id, count: 10, avoid});
    if (!questions.length) throw new Error("The card doesn't say enough for new questions. Add more to the dish, or write them yourself.");
    await keepDraft(item.id, restaurantId, questions);
    setDraft(questions); setKeep(questions.map(() => true)); setScreen({name: "review"});
  });
  const publish = () => run("publish", async () => {
    if (!draft) return;
    const chosen = draft.filter((_, i) => keep[i]);
    if (!chosen.length) {
      await dropDraft(item.id);
      setDraft(null); setScreen({name: "list"}); setMessage("Drafts discarded.");
      return;
    }
    setQuiz(await publishAi(item.id, chosen));
    setDraft(null); setScreen({name: "list"});
    setMessage("Questions saved. Your team sees them from their next try.");
    await onSaved();
  });
  const useAuto = () => run("auto", async () => {
    if (!quiz) return;
    setQuiz(await saveQuiz(item.id, [], quiz.version));
    setConfirmAuto(false); setMessage("Back to the automatic questions.");
    await onSaved();
  });

  if (!quiz) return <section className="mx-auto max-w-2xl qq">
    <button type="button" className="btn secondary qq-back" onClick={onClose}><ArrowLeft size={16} />{item.name}</button>
    <Notice text={error} error />{!error && <p role="status" className="muted">Loading questions…</p>}
  </section>;

  const list = editableQuestions(quiz);
  const custom = !!quiz.custom;
  const allergen = allergenQuestion(quiz);

  if (screen.name === "form") {
    const fromReview = screen.from === "review";
    const current = fromReview ? draft?.[screen.index] : list[screen.index];
    return <QuestionForm key={`${screen.from}-${screen.index}`} item={item} menuItemId={item.id} start={current} isNew={!current}
      backLabel="Questions" onCancel={() => setScreen(fromReview ? {name: "review"} : {name: "list"})}
      onDelete={current && !fromReview ? async () => {
        const next = list.filter((_, i) => i !== screen.index);
        setQuiz(await saveQuiz(item.id, forSaving(next), quiz.version));
        setScreen({name: "list"}); setMessage("Question deleted."); await onSaved();
      } : undefined}
      onSave={async q => {
        if (fromReview && draft) {
          const next = draft.map((v, i) => i === screen.index ? {...q, source: "ai"} : v);
          await keepDraft(item.id, restaurantId, next);
          setDraft(next); setScreen({name: "review"});
          return;
        }
        const mine = {...q, source: "manager"};
        const next = current ? list.map((v, i) => i === screen.index ? mine : v) : [...list, mine];
        setQuiz(await saveQuiz(item.id, forSaving(next), quiz.version));
        setScreen({name: "list"}); setMessage("Question saved."); await onSaved();
      }} />;
  }

  if (screen.name === "review" && draft) {
    const kept = keep.filter(Boolean).length;
    const replacing = aiCount(quiz);
    return <section className="mx-auto max-w-2xl qq">
      <button type="button" className="btn secondary qq-back" disabled={!!busy} onClick={() => setScreen({name: "list"})}><ArrowLeft size={16} />Questions</button>
      <h1 className="qq-title">{`The AI wrote ${draft.length} questions`}</h1>
      <p className="qq-hint">Taken from the dish card. Check that each one is right: remove the ones that don&apos;t work, or tap one to edit it.</p>
      <Notice text={error} error />
      <ul className="qq-list">{draft.map((q, i) => <li key={i} className={`qq-row${keep[i] ? "" : " is-off"}`}>
        <button type="button" className="qq-open" onClick={() => setScreen({name: "form", index: i, from: "review"})}>
          <span className="qq-text"><b>{q.prompt}</b><small>{expandCrossContamination(rightAnswer(q))}</small></span>
        </button>
        <button type="button" className={`qq-keep${keep[i] ? " on" : ""}`} aria-pressed={keep[i]} aria-label={keep[i] ? `Remove: ${q.prompt}` : `Keep: ${q.prompt}`} onClick={() => setKeep(k => k.map((v, n) => n === i ? !v : v))}>
          {keep[i] ? <Check size={14} strokeWidth={2.6} /> : <X size={14} strokeWidth={2.4} />}
        </button>
      </li>)}</ul>
      <p className="qq-alg-note"><span className="qq-alg">ALG</span><span>The AI doesn&apos;t write allergen questions: that one comes from the card.</span></p>
      {replacing > 0 && <p className="qq-hint">{`Saving replaces the ${replacing} questions the AI wrote before. Questions you wrote stay.`}</p>}
      <div className="qq-actions">
        <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void generate()}>{busy === "generate" ? "Writing…" : "Make others"}</button>
        <button type="button" className={kept ? "btn" : "btn secondary"} disabled={!!busy} onClick={() => void publish()}>{busy === "publish" ? "Saving…" : kept ? `Save ${kept}` : "Discard drafts"}</button>
      </div>
    </section>;
  }

  const total = list.length + (allergen ? 1 : 0);
  return <section className="mx-auto max-w-2xl qq">
    <button type="button" className="btn secondary qq-back" onClick={onClose}><ArrowLeft size={16} />{item.name}</button>
    <ScreenHeader eyebrow="Menu & training" title="Quiz questions" info={`Each try shows up to ${PICK} questions at random, always with the allergen question. Saving changes marks earlier results for review.`} />
    <Notice text={error} error /><Notice text={message} />
    {draft && <button type="button" className="qq-waiting" onClick={() => setScreen({name: "review"})}>
      <Sparkles size={16} aria-hidden="true" /><span className="qq-text"><b>{`${draft.length} questions from the AI to review`}</b><small>Nothing reaches the team until you save.</small></span><ChevronRight size={16} aria-hidden="true" />
    </button>}
    <div className="qq-ways">
      <div className="qq-way">
        <h2><Sparkles size={16} aria-hidden="true" />Let the AI write them</h2>
        <p>It reads this dish&apos;s card and writes about 10 questions, using only what the card says.</p>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void generate()}>{busy === "generate" ? "Writing…" : "Make with AI"}</button>
      </div>
      <div className="qq-way">
        <h2><PenLine size={16} aria-hidden="true" />Write them myself</h2>
        <p>The AI helps you word them and make up the wrong answers.</p>
        <button type="button" className="btn secondary" disabled={!!busy} onClick={() => setScreen({name: "form", index: list.length, from: "list"})}><Plus size={14} />Add question</button>
      </div>
    </div>
    <AiNote about="quiz" />
    <span className="section-chip">{`In the quiz · ${total}`}</span>
    <ul className="qq-list">
      {allergen && <li className="qq-row is-locked">
        <span className="qq-alg">ALG</span>
        <span className="qq-text"><b>{allergen.prompt}</b><small>Built from the card. Always asked.</small></span>
        <Lock size={14} aria-label="Can't be changed" />
      </li>}
      {list.map((q, i) => <li key={i} className="qq-row">
        <button type="button" className="qq-open" onClick={() => setScreen({name: "form", index: i, from: "list"})}>
          <span className="qq-text"><b>{q.prompt}</b><small>{expandCrossContamination(rightAnswer(q))}</small></span>
          <Tag q={q} custom={custom} />
        </button>
      </li>)}
    </ul>
    <p className="qq-hint">{total > PICK ? `Each try shows ${PICK} of these at random, always with the allergen question.` : `Each try asks all ${total}.`}</p>
    {!custom && <p className="qq-hint">These are the automatic questions, made from the card.</p>}
    <div className="qq-tools">
      <DownloadSheet label="Download this quiz" choices={[{key: "answers", title: "Trainer's copy", hint: "Answers marked, with the explanations. For running a drill in lineup — not for handing out."}, {key: "blank", title: "Blank copy", hint: "Tick boxes, with a name and a date. Marked by hand — results do not come back into HEAT."}]} build={async choice => quizSheet({itemName: item.name, questions: quiz.questions, answers: choice === "answers"}, {restaurant: restaurantName})} />
      {custom && (confirmAuto
        ? <><button type="button" className="btn secondary card-admin-danger" disabled={!!busy} onClick={() => void useAuto()}>Remove all my questions</button><button type="button" className="btn secondary" onClick={() => setConfirmAuto(false)}>Keep them</button></>
        : <button type="button" className="btn secondary" disabled={!!busy} onClick={() => setConfirmAuto(true)}>Use automatic questions</button>)}
    </div>
  </section>;
}

// One question, written or changed by the manager, with the AI's help when they want it.
function QuestionForm({item, menuItemId, start, isNew, backLabel, onCancel, onSave, onDelete}: {
  item: MenuItem; menuItemId: string; start?: BankQuestion; isNew: boolean; backLabel: string;
  onCancel: () => void; onSave: (q: BankQuestion) => Promise<void>; onDelete?: () => Promise<void>;
}) {
  const [prompt, setPrompt] = useState(start?.prompt ?? "");
  const [options, setOptions] = useState<string[]>(start?.options?.length ? start.options : ["", "", ""]);
  const [correct, setCorrect] = useState(start?.correct ?? -1);
  const [explanation, setExplanation] = useState(start?.explanation ?? "");
  const [topic, setTopic] = useState(start?.topic || DEFAULT_TOPIC);
  const [suggestion, setSuggestion] = useState<(BankQuestion & {conflict?: string}) | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [confirmDelete, setConfirmDelete] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const promptBox = useRef<HTMLTextAreaElement>(null);
  // "Ask" beside a fact of the card: sets the topic and starts the question, unless the manager
  // already wrote their own (then only the topic changes).
  const [asked, setAsked] = useState<{key: string; starter: string} | null>(null);
  const ask = (key: string, nextTopic: string, starter: string) => {
    setTopic(nextTopic);
    if (!prompt.trim() || prompt === asked?.starter) setPrompt(starter);
    setAsked({key, starter: !prompt.trim() || prompt === asked?.starter ? starter : asked?.starter ?? ""});
    promptBox.current?.focus();
  };
  useEffect(() => { if (error) top.current?.scrollIntoView({behavior: "smooth", block: "start"}); }, [error]);

  async function run(label: string, work: () => Promise<void>) {
    if (busy) return;
    setBusy(label); setError("");
    try { await work(); } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  const current = () => ({prompt: prompt.trim(), topic, options: options.map(o => o.trim()), correct, explanation: explanation.trim()});
  const improve = () => run("improve", async () => {
    if (!prompt.trim()) throw new Error("Write the question first.");
    const {question} = await askQuizAi({action: "improve", menuItemId, question: current()});
    if (question) setSuggestion(question);
  });
  const wrong = () => run("wrong", async () => {
    if (correct < 0 || !options[correct]?.trim()) throw new Error("Write the right answer and tap its ✓ first.");
    const {wrong: more = []} = await askQuizAi({action: "wrong", menuItemId, question: current()});
    if (!more.length) throw new Error("The AI had no new wrong answers. Write them yourself.");
    setOptions(list => {
      const next = [...list];
      for (const choice of more) {
        const empty = next.findIndex((o, i) => i !== correct && !o.trim());
        if (empty >= 0) next[empty] = choice;
        else if (next.length < 4) next.push(choice);
      }
      return next;
    });
  });
  const save = () => run("save", async () => {
    const q = current();
    const filled = q.options.map((o, i) => ({o, i})).filter(x => x.o);
    if (!q.prompt) throw new Error("Write the question first.");
    if (filled.length < 2) throw new Error("Add at least two answers.");
    if (q.correct < 0 || !q.options[q.correct]) throw new Error("Tap the ✓ beside the right answer.");
    await onSave({...start, ...q, options: filled.map(x => x.o), correct: filled.findIndex(x => x.i === q.correct), basis: undefined});
  });

  return <section className="mx-auto max-w-2xl qq qq-page">
    <div ref={top} />
    <button type="button" className="btn secondary qq-back" disabled={!!busy} onClick={onCancel}><ArrowLeft size={16} />{backLabel}</button>
    <h1 className="qq-title">{isNew ? "New question" : "Edit question"}</h1>
    <Notice text={error} error />
    <div className="qq-split">
    <DishBrief item={item} picked={asked?.key ?? ""} onAsk={ask} />
    <div className="qq qq-main">
    <label className="qq-label" htmlFor="qq-prompt">{topic && topic !== DEFAULT_TOPIC ? `Question · ${topic}` : "Question"}</label>
    <textarea ref={promptBox} id="qq-prompt" className="qq-field" maxLength={2000} value={prompt} onChange={e => setPrompt(e.target.value)} placeholder="What should the team know about this dish?" />
    <button type="button" className="btn secondary qq-ai" disabled={!!busy || !prompt.trim()} onClick={() => void improve()}><Sparkles size={14} aria-hidden="true" />{busy === "improve" ? "Thinking…" : "Improve with AI"}</button>
    {suggestion && <div className="qq-suggestion" role="status">
      <p className="qq-suggestion-k"><Sparkles size={14} aria-hidden="true" />Suggestion</p>
      <p className="qq-suggestion-q">{suggestion.prompt}</p>
      {!!suggestion.options[suggestion.correct ?? -1]?.trim() && <p className="qq-hint">{`Right answer: ${suggestion.options[suggestion.correct ?? -1]}`}</p>}
      {suggestion.conflict && <p className="qq-conflict">{`The card says something different: ${suggestion.conflict}`}</p>}
      <div className="qq-actions">
        <button type="button" className="btn secondary" onClick={() => setSuggestion(null)}>Keep mine</button>
        <button type="button" className="btn secondary" onClick={() => {
          setPrompt(suggestion.prompt);
          // Asked before the answers were written: only the question changes, the answers typed since stay.
          if (suggestion.options.filter(option => option.trim()).length >= 2) { setOptions(suggestion.options); setCorrect(suggestion.correct ?? -1); }
          if (suggestion.topic) setTopic(suggestion.topic);
          if (suggestion.explanation) setExplanation(suggestion.explanation);
          setSuggestion(null);
        }}>Use this</button>
      </div>
    </div>}
    <p className="qq-label">Answers · tap ✓ on the right one</p>
    <div className="qq-answers">{options.map((option, i) => <div key={i} className="qq-answer">
      <button type="button" className={`qq-mark${correct === i ? " on" : ""}`} aria-pressed={correct === i} aria-label={`Answer ${i + 1} is the right one`} onClick={() => setCorrect(i)}>{correct === i && <Check size={14} strokeWidth={2.6} />}</button>
      <input className="qq-field" aria-label={`Answer ${i + 1}`} maxLength={4000} value={option} onChange={e => setOptions(list => list.map((v, n) => n === i ? e.target.value : v))} />
      {options.length > 2 && <button type="button" className="qq-remove" aria-label={`Remove answer ${i + 1}`} onClick={() => {
        setOptions(list => list.filter((_, n) => n !== i));
        setCorrect(c => c === i ? -1 : c > i ? c - 1 : c);
      }}><X size={14} /></button>}
    </div>)}</div>
    <div className="qq-tools">
      <button type="button" className="btn secondary" disabled={!!busy} onClick={() => void wrong()}><Sparkles size={14} aria-hidden="true" />{busy === "wrong" ? "Thinking…" : "Suggest wrong answers"}</button>
      {options.length < 6 && <button type="button" className="btn secondary" onClick={() => setOptions(list => [...list, ""])}><Plus size={14} />Add answer</button>}
    </div>
    <label className="qq-label" htmlFor="qq-explanation">Explanation (optional)</label>
    <input id="qq-explanation" className="qq-field" maxLength={2000} value={explanation} onChange={e => setExplanation(e.target.value)} placeholder="Shown after answering" />
    <div className="qq-actions">
      <button type="button" className="btn secondary" disabled={!!busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="btn" disabled={!!busy} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Save question"}</button>
    </div>
    {onDelete && <div className="qq-tools">{confirmDelete
      ? <><button type="button" className="btn secondary card-admin-danger" disabled={!!busy} onClick={() => void run("delete", onDelete)}>Delete for good</button><button type="button" className="btn secondary" onClick={() => setConfirmDelete(false)}>Keep it</button></>
      : <button type="button" className="btn secondary card-admin-danger" disabled={!!busy} onClick={() => setConfirmDelete(true)}>Delete question</button>}</div>}
    </div>
    </div>
  </section>;
}

// The dish card, short, beside the question form (Diego, Dec 18; mockup docs/mockups/quiz-ficha-resumen.html):
// what the team sees on the card, so the manager knows what to ask. Folded to one line on a phone
// (remembered on this device), always open beside the form on a computer. "Ask" sets the topic and
// starts the question. Allergens stay lime and have no Ask: their question comes from the card.
const BRIEF_KEY = "heat-quiz-brief-open";
function DishBrief({item, picked, onAsk}: {item: MenuItem; picked: string; onAsk: (key: string, topic: string, starter: string) => void}) {
  const rows = useCardRows();
  const es = useLang() === "es";
  const type = item.content_type ?? "food";
  const hidden = hiddenCore(type, rows);
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(BRIEF_KEY) === "1"; } catch { return false; } });
  const flip = () => setOpen(was => { try { localStorage.setItem(BRIEF_KEY, was ? "0" : "1"); } catch {} return !was; });
  const name = item.name.trim();
  const facts: {key: string; label: string; value: string; topic: string; starter: string}[] = [];
  if (item.description?.trim()) facts.push({key: "description", label: "Description", value: item.description.trim(), topic: DEFAULT_TOPIC,
    starter: es ? `¿Cómo le describirías el ${name} a un invitado?` : `How would you describe the ${name} to a guest?`});
  const ingredients = item.ingredients.map(i => i.trim()).filter(Boolean);
  if (ingredients.length) facts.push({key: "ingredients", label: "Ingredients", value: ingredients.join(", "), topic: "Ingredients",
    starter: es ? `¿Qué lleva el ${name}?` : `What's in the ${name}?`});
  for (const entry of cardEntries(type, item.details, rows, "team")) facts.push({key: `field:${entry.field.id}`, label: entry.field.label, value: entry.value, topic: entry.field.label,
    starter: es ? `¿Qué dice la ficha del ${name} sobre ${entry.field.label.toLowerCase()}?` : `What does the card say about the ${name}'s ${entry.field.label.toLowerCase()}?`});
  if (!hidden.has("table_setting") && item.table_setting?.trim()) facts.push({key: "table_setting", label: "Table setting", value: item.table_setting.trim(), topic: "Table setting",
    starter: es ? `¿Cómo se monta la mesa para el ${name}?` : `How is the table set for the ${name}?`});
  if (!hidden.has("observations") && item.observations?.trim()) facts.push({key: "observations", label: "Observations", value: item.observations.trim(), topic: "Observations",
    starter: es ? `¿Qué hay que saber al servir el ${name}?` : `What should you know when serving the ${name}?`});
  if (item.fire_minutes) facts.push({key: "fire", label: "Fire time", value: `${item.fire_minutes} min`, topic: "Fire time",
    starter: es ? `¿Cuánto tarda en salir el ${name}?` : `How long does the ${name} take to come out?`});
  const none = item.allergens.some(note => /^\s*(none|no allergens?)\s*$/i.test(note));
  return <aside className={open ? "qq-brief open" : "qq-brief"} aria-label="The dish card">
    <p className="section-chip qq-brief-chip">The dish card</p>
    <button type="button" className="qq-brief-head" aria-expanded={open} onClick={flip}>
      {item.photo_url ? <img className="qq-brief-pic" src={item.photo_url} alt="" /> : <span className="qq-brief-pic" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>}
      <span className="qq-brief-name"><b data-no-translate>{name}</b><small>{item.category ? <span data-no-translate>{item.category}</span> : null}<span className="qq-brief-toggle">{item.category ? " · " : ""}<span>{open ? "Hide" : "See the card"}</span></span></small></span>
      <ChevronRight size={16} className="qq-brief-chev" aria-hidden="true" />
    </button>
    <div className="qq-brief-body">
      {facts.map(fact => <div key={fact.key} className="qq-brief-fact">
        <span className="qq-brief-k">{fact.label}</span>
        <p data-no-translate>{fact.value}</p>
        <button type="button" className={picked === fact.key ? "btn secondary qq-brief-ask on" : "btn secondary qq-brief-ask"} aria-pressed={picked === fact.key} onClick={() => onAsk(fact.key, fact.topic, fact.starter)}>Ask</button>
      </div>)}
      <section className="dish-allergens qq-brief-alg" aria-label="Allergen notes">
        <h3>Allergens</h3>
        {none ? <p className="text-sm">No allergens recorded.</p> : item.allergens.length ? <AllergenList item={item} /> : <p className="text-sm">Allergen information not yet provided.</p>}
        <p className="dish-allergen-help">The allergen question comes from the card on its own. Always confirm with the kitchen.</p>
      </section>
    </div>
  </aside>;
}

type Overview = {menu_item_id: string; name: string; content_type: string; category: string; own: number; ai: number; drafts: number};

// "AI questions" in Library settings: the whole menu at once, and the two choices.
export function QuizAiPanel({restaurantId, onOpenDish}: {restaurantId: string; onOpenDish: (menuItemId: string) => void}) {
  const [rows, setRows] = useState<Overview[] | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(""), [error, setError] = useState(""), [message, setMessage] = useState("");
  async function load() {
    const [overview, s] = await Promise.all([supabase!.rpc("quiz_bank_overview", {rid: restaurantId}), loadSettings(restaurantId)]);
    if (overview.error) { setError(overview.error.message); return; }
    setRows((overview.data ?? []) as Overview[]); setSettings(s);
  }
  useEffect(() => { void load(); }, [restaurantId]);

  async function change(patch: Partial<Settings>) {
    const next = {...settings, ...patch};
    setSettings(next); setError("");
    const {error: failed} = await supabase!.from("quiz_ai_settings").upsert({restaurant_id: restaurantId, ...next, updated_at: new Date().toISOString()});
    if (failed) { setSettings(settings); setError("That didn't save. Please try again."); }
  }
  async function writeAll() {
    if (!rows || busy) return;
    const todo = rows.filter(r => !r.own && !r.drafts);
    setBusy(true); setError(""); setMessage("");
    let made = 0, next = 0, done = 0;
    // Three dishes at a time: each one takes the AI a little while. Every finished dish is kept, even
    // if the manager leaves this screen before the end.
    const worker = async () => {
      while (next < todo.length) {
        const row = todo[next++];
        if (await writeForDish(row.menu_item_id, restaurantId, settings.review_first)) made++;
        setProgress(`Writing ${++done} of ${todo.length}: ${row.name}`);
      }
    };
    try {
      setProgress(`Writing 1 of ${todo.length}: ${todo[0]?.name ?? ""}`);
      await Promise.all([worker(), worker(), worker()]);
      setMessage(settings.review_first ? `The AI wrote questions for ${made} dishes. Review them below.` : `The AI wrote questions for ${made} dishes. Your team sees them from their next try.`);
    } catch (e) {
      setError(`${messageOf(e)} ${made ? `Questions for ${made} dishes were kept.` : ""}`.trim());
    } finally {
      setBusy(false); setProgress(""); await load();
    }
  }

  if (!rows) return <section className="panel p-4 mt-5" aria-label="AI questions"><Notice text={error} error />{!error && <p className="muted">Loading…</p>}</section>;
  const withOwn = rows.filter(r => r.own > 0).length;
  const todo = rows.filter(r => !r.own && !r.drafts).length;
  const waiting = rows.filter(r => r.drafts > 0);
  return <section className="qq qq-panel" aria-label="AI questions">
    <h2 className="qq-title">AI questions</h2>
    <Notice text={error} error /><Notice text={message} />
    <div className="qq-card">
      <div className="qq-stat"><span>Dishes with their own questions</span><b>{`${withOwn} of ${rows.length}`}</b></div>
      <div className="qq-bar" aria-hidden="true"><i style={{width: `${rows.length ? Math.round(withOwn / rows.length * 100) : 0}%`}} /></div>
      {todo > 0 && <p className="qq-hint">{`The other ${todo} use the automatic questions (section, description, ingredients).`}</p>}
      {busy && <p role="status" className="qq-hint">{progress}</p>}
      {todo > 0 && <button type="button" className="btn" disabled={busy} onClick={() => void writeAll()}><Sparkles size={14} aria-hidden="true" />{busy ? "Writing…" : `Make with AI for the ${todo}`}</button>}
    </div>
    <AiNote about="quiz" />
    <div className="qq-card">
      <button type="button" role="switch" aria-checked={settings.review_first} className="qq-switch" onClick={() => void change({review_first: !settings.review_first})}>
        <span className="qq-text"><b>Review before publishing</b><small>The AI&apos;s questions wait as drafts until someone saves them.</small></span><i aria-hidden="true" />
      </button>
      <button type="button" role="switch" aria-checked={settings.redo_on_change} className="qq-switch" onClick={() => void change({redo_on_change: !settings.redo_on_change})}>
        <span className="qq-text"><b>Redo when a dish changes</b><small>If you change a dish card, the AI writes its questions again.</small></span><i aria-hidden="true" />
      </button>
    </div>
    {waiting.length > 0 && <>
      <span className="section-chip">{`To review · ${waiting.length}`}</span>
      <ul className="qq-list">{waiting.map(row => <li key={row.menu_item_id} className="qq-row">
        <button type="button" className="qq-open" onClick={() => onOpenDish(row.menu_item_id)}>
          <span className="qq-text"><b>{row.name}</b><small className="muted">{`${row.drafts} new questions`}</small></span><ChevronRight size={16} aria-hidden="true" />
        </button>
      </li>)}</ul>
    </>}
  </section>;
}
