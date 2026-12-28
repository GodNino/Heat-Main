"use client";
import { useEffect, useRef, useState } from 'react';
import { learningStatus, summarizeLearning } from '@/lib/learning';
import type { MenuItem } from '@/lib/menu';
import { expandCrossContamination } from '@/lib/menu';
import { contentTypeOf, CONTENT_TYPES } from '@/lib/categories';
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, Lock, RotateCcw } from 'lucide-react';
import { useTaxonomy } from './taxonomy';
import { supabase } from '@/lib/supabase';
import { Notice, ProgressRing, SectionInfo } from './ui';
import { notify } from './notifications';
export type ProgressRow = {menu_item_id:string; correct:number; total:number; needs_review?:boolean; created_at:string};
type Question = {prompt:string; options:string[]; topic:string; correct?:number; explanation?:string};
type Result = {id:string; correct:number; questions:Question[]; answers:number[]};
export function LearningProgress({items,progress,loading,error,onRetry,compact=false}:{compact?:boolean;items:MenuItem[];progress:ProgressRow[];loading:boolean;error:string;onRetry:()=>void}) {
 const {labelFor} = useTaxonomy();
 return <section className={compact ? "panel my-4 p-3" : "panel my-6 p-5"} aria-label="Your learning progress">{compact ? <><h2 className="text-base font-semibold">Your learning progress</h2><p className="muted mt-1 text-xs">Quiz completion and accuracy · Target: 80%</p></> : <header><SectionInfo heading="Your learning progress" headingClassName="text-base font-semibold">Completion counts finished quizzes. Accuracy is correct answers divided by questions answered in your latest results. Previous scores stay visible when questions change. 80% with current questions is the target; a quiz score does not certify allergy safety.</SectionInfo></header>}
 {loading ? <p role="status" className="muted mt-4">Loading progress…</p> : error ? <p role="alert" className="mt-4">Progress could not load. <button className="underline" onClick={onRetry}>Try again</button></p> : <div className={compact ? "mt-3 flex gap-1.5" : "mt-4 flex gap-1.5"}>{CONTENT_TYPES.filter(type=>type!=='wine'||items.some(i=>contentTypeOf(i)==='wine')).map(type=>{
 const group=items.filter(i=>contentTypeOf(i)===type);const summary=summarizeLearning(group,progress);
 const scores=summary.scores,covered=summary.completion,accuracy=summary.accuracy;
 return <div className="progress-ring-item" key={type}><ProgressRing percent={covered} label={labelFor(type).name+': '+covered+'% completed'}/><h3 className="font-semibold">{labelFor(type).name}</h3><p>{scores.length} of {group.length}</p><p>{scores.length ? accuracy+'% accuracy' : 'No quizzes yet'}</p>{!compact&&scores.length>0&&<><p>{summary.atTarget} at target</p><p>{summary.review} need review</p></>}</div>;
 })}</div>}</section>;
}
type Session = Result & {completed:boolean;blocked?:boolean;requested?:boolean;used?:number};
const messageOf=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e&&'message' in e?String(e.message):'Please try again.';
// The quiz a team member takes (mockup docs/mockups/quiz-nuevo.html): full screen, only an X to leave, the
// progress bar and "3 of 6". Before starting: the dish, how many questions, about how long, which try and
// what it covers. Answers turn green or red, the result is a ring, and only the missed questions stay to review.
type QuizInfo = {pick?: number; used?: number; allowed?: number; open?: boolean; questions?: {topic?: string}[]};
const ALLERGEN_TOPIC = 'Allergen notes';
const isAllergen = (q?: {topic?: string}) => q?.topic === ALLERGEN_TOPIC;
const XIcon = ({size = 16}: {size?: number}) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>;
const CheckIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>;
function AlgLine() { return <p className="qz-alg"><span>ALG</span>Always confirm with the kitchen.</p>; }
function Missed({question, mine, label}: {question: Question; mine: number; label: string}) {
  const [open, setOpen] = useState(false);
  return <li className="qz-miss-item">
    <button type="button" className="qz-mrow" aria-expanded={open} onClick={() => setOpen(o => !o)}>
      <span className="qz-x"><XIcon /></span><span className="qz-grow qz-trunc">{label}</span><ChevronDown size={16} aria-hidden="true" className={open ? 'qz-flip' : ''} />
    </button>
    {open && <div className="qz-mopen">
      <p>{question.prompt}</p>
      <p className="qz-yours">{`Your answer: ${expandCrossContamination(question.options[mine] ?? '')}`}</p>
      <p className="qz-right">{`Right answer: ${expandCrossContamination(question.options[question.correct!] ?? '')}`}</p>
      {question.explanation && <p className="qz-why">{expandCrossContamination(question.explanation)}</p>}
      {isAllergen(question) && <AlgLine />}
    </div>}
  </li>;
}
export function QuizPanel({item,onClose,onMenu,onSaved,items=[],progress=[],restaurantId,onNext}:{item:MenuItem;onClose:()=>void;onMenu:()=>void;onSaved:()=>Promise<void>;children?:React.ReactNode;items?:MenuItem[];progress?:ProgressRow[];restaurantId?:string;onNext?:(next:MenuItem)=>void}) {
 const [session,setSession]=useState<Session|null>(null),[leaving,setLeaving]=useState(false),[step,setStep]=useState(0),[selected,setSelected]=useState(-1),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showResult,setShowResult]=useState(false);
 const [assigned,setAssigned]=useState<{menu_item_id:string}[]>([]);
 const [info,setInfo]=useState<QuizInfo|null>(null);
 const loadInfo=async()=>{try{const {data,error}=await supabase!.rpc('get_menu_quiz',{mid:item.id});if(!error)setInfo(data as QuizInfo);}catch{}};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 useEffect(()=>{if(supabase)void loadInfo();},[item.id]);
 // The quiz covers the whole screen; the page behind it does not scroll.
 useEffect(()=>{document.documentElement.classList.add('qz-open');return()=>document.documentElement.classList.remove('qz-open');},[]);
 // Once the result is on screen, look up what is assigned so "next dish" can start with that.
 useEffect(()=>{if(!showResult||!restaurantId||!supabase)return;let live=true;void (async()=>{try{const r=await supabase!.rpc('my_assignments',{rid:restaurantId});if(live&&!r.error)setAssigned((r.data??[]) as {menu_item_id:string}[]);}catch{}})();return()=>{live=false;};},[showResult,restaurantId]);
 const top=useRef<HTMLDivElement>(null);
 const toTop=()=>top.current?.scrollTo(0,0);
 async function start(){setBusy(true);setError('');try{const {data,error}=await supabase!.rpc('start_menu_quiz',{mid:item.id});if(error)throw error;const s=data as Session;setSession(s);setShowResult(false);setStep(s.blocked?0:Math.max(0,s.answers.findIndex(a=>a<0)));setSelected(-1);toTop();}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 const answerInFlight=useRef(false);
 async function check(choice:number){if(!session||choice<0||busy||answerInFlight.current)return;answerInFlight.current=true;setSelected(choice);setBusy(true);setError('');try{const {data,error}=await supabase!.rpc('answer_menu_quiz',{sid:session.id,question_index:step,selected_answer:choice});if(error)throw error;setSession(data as Session);if(data.completed){await onSaved();await loadInfo();}}catch(e){setError(messageOf(e));}finally{answerInFlight.current=false;setBusy(false);}}
 async function request(){setBusy(true);setError('');try{const {error}=await supabase!.rpc('request_quiz_retake',{mid:item.id});if(error)throw error;notify('retake_requested',item.id);setSession(s=>s?{...s,requested:true}:s);}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 const q=session?.questions?.[step],answer=session?.answers?.[step]??-1,checked=answer>=0;
 // Mid-quiz there is no one-tap route back to the answers: leaving asks first, so a peek is a decision.
 const inProgress = !!session && !session.blocked && !showResult && !session.completed;
 // Next dish: first assigned item not yet at target, otherwise the next one in the same section that is not at target.
 const passedIds=new Set(progress.filter(r=>learningStatus(r)==='At target').map(r=>r.menu_item_id));
 const nextItem=(():MenuItem|undefined=>{const open=(x:MenuItem)=>x.id!==item.id&&!passedIds.has(x.id);for(const a of assigned){const hit=items.find(x=>x.id===a.menu_item_id);if(hit&&open(hit))return hit;}const type=contentTypeOf(item);const same=items.filter(x=>contentTypeOf(x)===type);const at=same.findIndex(x=>x.id===item.id);return [...same.slice(at+1),...same.slice(0,Math.max(at,0))].find(open);})();
 const total=session?.questions?.length??0;
 const belowTarget=!!session&&!!total&&session.correct/total<0.8;
 const allowed=info?.allowed??3, used=info?.used??0, left=Math.max(0,allowed-used);
 const count=Math.min(info?.pick??6, info?.questions?.length??6);
 const topics=[...new Set((info?.questions??[]).map(x=>x.topic).filter((t):t is string=>!!t))];
 const lastRow=progress.find(r=>r.menu_item_id===item.id);
 const close=()=>inProgress?setLeaving(true):onClose();
 const segs=session&&!session.blocked&&total?<span className="qz-segs" aria-hidden="true">{session.questions.map((x,i)=><i key={i} className={session.answers[i]>=0?(session.answers[i]===x.correct?'ok':'no'):(!showResult&&i===step)?'cur':''}/>)}</span>:null;
 const pct=total?Math.round((session?.correct??0)/total*100):0;
 const missed=session&&showResult?session.questions.map((x,i)=>({x,i})).filter(({x,i})=>x.correct!==session.answers[i]):[];
 return <div className="qz" role="dialog" aria-modal="true" aria-label={`Quiz: ${item.name}`} ref={top}>
  <div className="qz-col">
   <div className="qz-top">
    <button type="button" className="qz-close" onClick={close} disabled={busy&&!inProgress} aria-label={inProgress?'Leave quiz':'Close quiz'}><XIcon /></button>
    {segs}
    {inProgress&&<span className="qz-n">{`${step+1} of ${total}`}</span>}
   </div>
   <Notice text={error} error />
   {leaving&&<div className="qz-card" role="alertdialog" aria-label="Leave this quiz?"><p className="qz-text">Leave this quiz? Your try stays open and you can pick it up later.</p><div className="qz-two"><button type="button" className="btn secondary" onClick={onClose}>Leave quiz</button><button type="button" className="btn secondary" onClick={()=>setLeaving(false)}>Keep going</button></div></div>}

   {!session ? <>
    <div className="qz-hero">{item.photo_url&&<><img className="qz-fill" src={item.photo_url} alt="" aria-hidden="true" /><img src={item.photo_url} alt="" /></>}{item.category&&<span>{item.category}</span>}</div>
    <div className="qz-head"><p className="qz-eyebrow">Dish quiz</p><h1 className="qz-big">{item.name}</h1></div>
    <div className="qz-facts">
     <div className="qz-fact"><small>Questions</small><b>{count}</b></div>
     <div className="qz-fact"><small>Duration</small><b>{`~${Math.max(1,Math.round(count*20/60))} min`}</b></div>
     {!info?.open&&used>=allowed?<div className="qz-fact"><small>Tries used</small><b>{`${used} of ${allowed}`}</b></div>:<div className="qz-fact"><small>Try</small><b>{`${info?.open?Math.max(used,1):used+1} of ${allowed}`}</b></div>}
    </div>
    {topics.length>0&&<><p className="qz-hint">It asks about:</p><div className="qz-chips">{topics.map(t=><span key={t} className="qz-chip">{t}</span>)}</div></>}
    <p className="qz-hint">Each answer is final. The goal is 80%. You can leave and pick it up later.</p>
    <div className="qz-stick"><button type="button" className="btn qz-wide" disabled={busy} onClick={()=>void start()}>{busy?'Loading…':info?.open?'Continue quiz':'Start quiz'}</button></div>
   </>

   : session.blocked ? <>
    <div className="qz-lock"><Lock size={26} aria-hidden="true" /></div>
    <h1 className="qz-big">{`You've used your ${session.used ?? allowed} tries`}</h1>
    <p className="qz-hint">Ask your manager for one more. Meanwhile, study the dish.</p>
    {lastRow&&lastRow.total>0&&<div className="qz-card"><b className="qz-label">Your last result</b><p className="qz-text">{`${lastRow.correct} of ${lastRow.total} · ${Math.round(lastRow.correct/lastRow.total*100)}%`}</p></div>}
    {session.requested&&<p className="qz-hint" role="status">Request sent. Your manager can approve it from Home.</p>}
    <div className="qz-stick qz-acts">{session.requested?<button type="button" className="btn qz-wide" disabled={busy} onClick={()=>void start()}>Check again</button>:<button type="button" className="btn qz-wide" disabled={busy} onClick={()=>void request()}>Ask for another try</button>}<button type="button" className="btn secondary qz-wide" onClick={onClose}>Study the dish</button></div>
   </>

   : showResult ? <>
    <div className={`qz-ring ${belowTarget?'':'pass'}`} style={{'--p':`${pct}%`} as React.CSSProperties}><div><b>{`${pct}%`}</b><small>{`${session.correct} of ${total}`}</small></div></div>
    <div className="qz-verdict">{belowTarget?<><h2>Almost there</h2><p>{left>0?`The goal is 80%. You have ${left} ${left===1?'try':'tries'} left.`:'The goal is 80%. Ask your manager for another try.'}</p></>:<><h2>You did it!</h2><p>{`${item.name} is passed. It's saved to your progress.`}</p></>}</div>
    {!belowTarget&&<span className="qz-pill"><CheckIcon /> Passed</span>}
    {missed.length>0&&<><span className="section-chip">{missed.length===1?'Review this · 1':`Review these · ${missed.length}`}</span><ul className="qz-miss">{missed.map(({x,i})=><Missed key={i} question={x} mine={session.answers[i]} label={x.topic&&missed.filter(m=>m.x.topic===x.topic).length===1?x.topic:x.prompt} />)}</ul></>}
    <div className="qz-stick qz-acts">{belowTarget?<><button type="button" className="btn qz-wide" disabled={busy} onClick={()=>void start()}>Retake quiz</button><div className="qz-two"><button type="button" className="btn secondary" onClick={onClose}>Study the dish</button>{nextItem&&onNext?<button type="button" className="btn secondary" onClick={()=>onNext(nextItem)}>Next dish<ArrowRight size={14} aria-hidden="true" /></button>:<button type="button" className="btn secondary" onClick={onMenu}>Back to menu</button>}</div></>
     :nextItem&&onNext?<><button type="button" className="btn qz-wide" onClick={()=>onNext(nextItem)}><span className="qz-trunc">{`Next dish: ${nextItem.name}`}</span><ArrowRight size={14} aria-hidden="true" /></button><button type="button" className="btn secondary qz-wide" onClick={onMenu}>Back to menu</button></>
     :<button type="button" className="btn qz-wide" onClick={onMenu}>Back to menu</button>}</div>
   </>

   : q ? <>
    {q.topic&&<span className="section-chip">{q.topic}</span>}
    <h1 className="qz-q">{q.prompt}</h1>
    <div className="qz-opts" role="group" aria-label="Answer choices">{q.options.map((option,i)=>{const state=checked?(i===q.correct?'ok':i===answer?'no':'dim'):busy&&selected===i?'checking':'';return <button key={i} type="button" disabled={busy||checked} className={`qz-opt ${state}`} onClick={()=>void check(i)}><span className="qz-l" aria-hidden="true">{String.fromCharCode(65+i)}</span><span className="qz-grow">{expandCrossContamination(option)}</span>{state==='ok'&&<span className="qz-end"><CheckIcon /><span className="sr-only">Right answer</span></span>}{state==='no'&&<span className="qz-end"><XIcon /><span className="sr-only">Your answer, not right</span></span>}</button>;})}</div>
    {busy&&!checked&&<p role="status" className="qz-hint">Checking your answer…</p>}
    {checked&&<div role="status" className={`qz-card qz-fb ${answer===q.correct?'ok':'no'}`}><b>{answer===q.correct?'Right!':'Almost.'}</b><p className="qz-text">{q.explanation?expandCrossContamination(q.explanation):`The right answer is ${expandCrossContamination(q.options[q.correct!])}.`}</p></div>}
    {isAllergen(q)&&<AlgLine />}
    {checked&&<div className="qz-stick"><button type="button" className="btn qz-wide" disabled={busy} onClick={()=>{if(step===total-1)setShowResult(true);else{setStep(s=>s+1);setSelected(-1);}toTop();}}>{step===total-1?'See result':'Next question'}</button></div>}
   </> : null}
  </div>
 </div>;
}
export function RetakeRequests({restaurantId}:{restaurantId:string}){
 type Request={user_id:string;menu_item_id:string;learner:string;item_name:string};
 const [requests,setRequests]=useState<Request[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[names,setNames]=useState<Record<string,string>>({});
 async function load(){setError('');const {data,error}=await supabase!.rpc('quiz_retake_requests',{rid:restaurantId});if(error){setError(error.message);return;}setRequests(data??[]);try{const roster=await supabase!.rpc('team_learning_roster',{rid:restaurantId});if(!roster.error){const found:Record<string,string>={};for(const p of (roster.data??[]) as {user_id:string;name:string}[]){if(p.name&&p.name.trim())found[p.user_id]=p.name.trim();}setNames(found);}}catch{}}
 useEffect(()=>{void load();},[restaurantId]); // Restaurant owners alone can read or approve these requests.
 async function approve(r:Request){setBusy(true);try{const {error}=await supabase!.rpc('approve_quiz_retake',{mid:r.menu_item_id,learner_id:r.user_id});if(error)throw error;await load();}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 // Nothing to approve and nothing went wrong: stay off the screen entirely.
 if(!requests.length&&!error)return null;
 return <section className="panel my-6 p-5"><div className="flex justify-between gap-3"><h2 className="text-lg font-semibold">Quiz retake requests</h2><button className="icon-chip" disabled={busy} aria-label="Refresh requests" title="Refresh requests" onClick={()=>void load()}>{busy?<span className="chip-spinner" aria-hidden="true"/>:<RotateCcw size={15} />}</button></div>{error?<p role="alert" className="mt-3 verdict-bad">{error}</p>:!requests.length?<p className="muted mt-3">No pending requests.</p>:requests.map(r=><div key={r.user_id+r.menu_item_id} className="mt-4 border-t border-line pt-4"><p className="break-words">{names[r.user_id]||r.learner}</p><p className="muted mt-1">{r.item_name}</p><button className="btn mt-3" disabled={busy} onClick={()=>void approve(r)}>Approve one extra attempt</button></div>)}</section>;
}


// What the team has finished, from assignments only. One row per assigned dish, judged on the
// newest quiz taken after it was assigned (the team_completions function in Supabase).
export type Completion={assignment_id:string;learner_id:string;learner_name:string;menu_item_id:string;item_name:string;correct:number;total:number;passed:boolean;completed_at:string;seen:boolean};
function completedWhen(value:string){const day=(x:Date)=>Date.UTC(x.getFullYear(),x.getMonth(),x.getDate());const days=Math.max(0,Math.round((day(new Date())-day(new Date(value)))/86400000));return days===0?'Today':days===1?'Yesterday':days+' days ago';}
// Red wins and stays until the dish is passed or assigned again. Green clears once a manager opens that person.
function completionFor(rows:Completion[],learnerId:string){
 const mine=rows.filter(r=>r.learner_id===learnerId);
 const failed=mine.find(r=>!r.passed);
 if(failed)return {kind:'fail' as const,row:failed};
 const fresh=mine.find(r=>!r.seen);
 return fresh?{kind:'pass' as const,row:fresh}:null;
}
export function CompletionDot({rows,learnerId}:{rows:Completion[];learnerId:string}){
 const c=completionFor(rows,learnerId);
 if(!c)return null;
 return <span role="img" aria-label={c.kind==='fail'?'Needs another try':'Finished an assigned dish'} className="ml-2 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{background:c.kind==='fail'?'var(--c-fail)':'var(--c-pass)'}}/>;
}
export function CompletionLine({rows,learnerId}:{rows:Completion[];learnerId:string}){
 const c=completionFor(rows,learnerId);
 if(!c)return null;
 return <span className="block text-xs" style={{color:c.kind==='fail'?'var(--c-fail)':'var(--c-pass)'}}>{c.kind==='fail'?'Needs another try':'Finished'}: {c.row.item_name} · {c.row.correct}/{c.row.total} · {completedWhen(c.row.completed_at)}</span>;
}
export function RecentCompletions({restaurantId,onOpenMember}:{restaurantId:string;onOpenMember:(id:string)=>void}){
 const [rows,setRows]=useState<Completion[]>([]);
 useEffect(()=>{let live=true;void (async()=>{const {data,error}=await supabase!.rpc('team_completions',{rid:restaurantId});if(live&&!error)setRows((data??[]) as Completion[]);})();return()=>{live=false;};},[restaurantId]);
 const since=Date.now()-14*86400000;
 const fresh=rows.filter(r=>!r.seen&&new Date(r.completed_at).getTime()>=since).slice(0,5);
 if(!fresh.length)return null; // A courtesy card: nothing new, or a hiccup, and it stays off the screen.
 return <section className="panel mt-4 mb-1 px-4 py-3" aria-label="Recently completed"><h2 className="text-lg font-semibold leading-snug">Recently completed</h2><p className="muted text-xs leading-snug">Assigned dishes your team finished. Tap a name to open it.</p><div className="mt-1">{fresh.map(r=><button type="button" key={r.assignment_id} className="flex w-full items-center gap-3 border-t border-line py-2 text-left" onClick={()=>onOpenMember(r.learner_id)}><span className="employee-avatar" aria-hidden="true">{r.learner_name.split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()}</span><span className="min-w-0 flex-1"><span className="block break-words font-semibold leading-snug">{r.learner_name}</span><span className="muted block text-xs leading-snug">{r.item_name} · {completedWhen(r.completed_at)}</span></span><span className={'score-pill shrink-0 '+(r.passed?'score-good':'score-mid')}>{r.correct}/{r.total}</span><ChevronRight size={16} className="muted shrink-0" aria-hidden="true"/></button>)}</div></section>;
}
