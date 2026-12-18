"use client";
import { useEffect, useRef, useState } from 'react';
import { learningStatus, summarizeLearning } from '@/lib/learning';
import type { MenuItem } from '@/lib/menu';
import { expandCrossContamination } from '@/lib/menu';
import { contentTypeOf, CONTENT_TYPES } from '@/lib/categories';
import { ArrowLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { useTaxonomy } from './taxonomy';
import { supabase } from '@/lib/supabase';
import { ProgressRing, SectionInfo } from './ui';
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
export function QuizPanel({item,onClose,onMenu,onSaved,children,items=[],progress=[],restaurantId,onNext}:{item:MenuItem;onClose:()=>void;onMenu:()=>void;onSaved:()=>Promise<void>;children:React.ReactNode;items?:MenuItem[];progress?:ProgressRow[];restaurantId?:string;onNext?:(next:MenuItem)=>void}) {
 const [session,setSession]=useState<Session|null>(null),[leaving,setLeaving]=useState(false),[step,setStep]=useState(0),[selected,setSelected]=useState(-1),[error,setError]=useState(''),[busy,setBusy]=useState(false),[showResult,setShowResult]=useState(false);
 const [assigned,setAssigned]=useState<{menu_item_id:string}[]>([]);
 // Once the result is on screen, look up what is assigned so "next dish" can start with that.
 useEffect(()=>{if(!showResult||!restaurantId||!supabase)return;let live=true;void (async()=>{try{const r=await supabase!.rpc('my_assignments',{rid:restaurantId});if(live&&!r.error)setAssigned((r.data??[]) as {menu_item_id:string}[]);}catch{}})();return()=>{live=false;};},[showResult,restaurantId]);
 async function start(){setBusy(true);setError('');try{const {data,error}=await supabase!.rpc('start_menu_quiz',{mid:item.id});if(error)throw error;const s=data as Session;setSession(s);setShowResult(false);setStep(s.blocked?0:Math.max(0,s.answers.findIndex(a=>a<0)));setSelected(-1);}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 const answerInFlight=useRef(false);
 async function check(choice:number){if(!session||choice<0||busy||answerInFlight.current)return;answerInFlight.current=true;setSelected(choice);setBusy(true);setError('');try{const {data,error}=await supabase!.rpc('answer_menu_quiz',{sid:session.id,question_index:step,selected_answer:choice});if(error)throw error;setSession(data as Session);if(data.completed)await onSaved();}catch(e){setError(messageOf(e));}finally{answerInFlight.current=false;setBusy(false);}}
 async function request(){setBusy(true);setError('');try{const {error}=await supabase!.rpc('request_quiz_retake',{mid:item.id});if(error)throw error;notify('retake_requested',item.id);setSession(s=>s?{...s,requested:true}:s);}catch(e){setError(messageOf(e));}finally{setBusy(false);}}
 const q=session?.questions?.[step],answer=session?.answers?.[step]??-1,checked=answer>=0;
 // Mid-quiz there is no one-tap route back to the answers: leaving asks first, so a peek is a decision.
 const inProgress = !!session && !session.blocked && !showResult && !session.completed;
 // Next dish: first assigned item not yet at target, otherwise the next one in the same section that is not at target.
 const passedIds=new Set(progress.filter(r=>learningStatus(r)==='At target').map(r=>r.menu_item_id));
 const nextItem=(():MenuItem|undefined=>{const open=(x:MenuItem)=>x.id!==item.id&&!passedIds.has(x.id);for(const a of assigned){const hit=items.find(x=>x.id===a.menu_item_id);if(hit&&open(hit))return hit;}const type=contentTypeOf(item);const same=items.filter(x=>contentTypeOf(x)===type);const at=same.findIndex(x=>x.id===item.id);return [...same.slice(at+1),...same.slice(0,Math.max(at,0))].find(open);})();
 const belowTarget=!!session&&!!session.questions?.length&&session.correct/session.questions.length<0.8;
 return <section className="quiz-shell mx-auto max-w-2xl"><button className="btn secondary mb-5" onClick={()=>inProgress?setLeaving(true):onClose()} disabled={busy}><ArrowLeft size={16} aria-hidden="true" />{inProgress?'Leave quiz':'Back to item'}</button>{leaving&&<div className="panel mb-5 p-4" role="alertdialog"><p>Leave this quiz? Your attempt stays open, and the questions you have not answered yet stay unanswered.</p><div className="mt-3 flex flex-wrap gap-3"><button type="button" className="btn secondary" onClick={onClose}>Leave quiz</button><button type="button" className="btn secondary" onClick={()=>setLeaving(false)}>Keep going</button></div></div>}<div className={session && !session.blocked && !showResult ? "sr-only" : ""}><p className="eyebrow muted">Menu knowledge quiz</p><h1 className="mt-2 text-2xl font-semibold">{item.name}</h1></div>
 {error&&<p role="alert" className="panel my-4 p-4">{error}</p>}
 {!session?<section className="panel mt-6 p-6"><p>Tap an answer to check it. Answers are final.</p><p className="muted mt-2 text-sm">Starting counts as an attempt: one try plus two retakes, and more need manager approval. You can leave and resume.</p><button className="btn mt-5" disabled={busy} onClick={()=>void start()}>{busy?'Loading…':'Start or resume quiz'}</button></section>
 :session.blocked?<section className="panel mt-6 p-6"><SectionInfo heading="Manager approval needed" headingClassName="text-xl font-semibold">You have used {session.used} attempts on this item. Ask your manager to approve one more.</SectionInfo>{session.requested&&<p role="status" className="mt-4">Request sent. Your manager can approve it from Home.</p>}<div className="mt-4 flex flex-wrap gap-2">{!session.requested&&<button className="btn" disabled={busy} onClick={()=>void request()}>Request another attempt</button>}<button className="btn secondary" disabled={busy} onClick={()=>void start()}>Check approval</button></div></section>
 :showResult?<><section className="panel mt-6 p-6"><p className="eyebrow muted">Result saved to your account</p><h2 className="mt-3 text-2xl font-semibold">{session.correct}/{session.questions.length} · {Math.round(session.correct/session.questions.length*100)}%</h2><span className={"quiz-verdict "+(belowTarget?"warn":"pass")}>{belowTarget?"Needs practice":"✓ At target"}</span></section><h2 className="mt-7 text-xl font-semibold">What to study again</h2>{session.correct===session.questions.length?<p className="muted mt-3">All answers correct. No missed topics in this attempt.</p>:session.questions.map((question,i)=>question.correct!==session.answers[i]&&<section key={i} className="panel mt-4 p-5"><p className="font-semibold text-heat">{question.topic}</p><h3 className="mt-2">{question.prompt}</h3><p className="mt-3 verdict-bad">Your answer: {expandCrossContamination(question.options[session.answers[i]])}</p><p className="mt-3 verdict-good">Correct answer: {expandCrossContamination(question.options[question.correct!])}</p>{question.explanation&&<p className="muted mt-3 text-sm">{expandCrossContamination(question.explanation)}</p>}</section>)}<div className="my-6 flex flex-wrap gap-2">{belowTarget ? <><button className="btn" disabled={busy} onClick={()=>void start()}>Retake quiz</button><button className="btn secondary" onClick={onClose}>Study this item</button>{nextItem&&onNext&&<button type="button" className="btn secondary" onClick={()=>onNext(nextItem)}>Next dish →</button>}</> : nextItem&&onNext ? <><button className="btn quiz-next" onClick={()=>onNext(nextItem)}><span className="min-w-0 truncate">Next dish: {nextItem.name}</span><span aria-hidden="true">→</span></button></> : <button className="btn" onClick={onMenu}>Back to menu</button>}</div></>
 :q&&<section className="quiz-question"><div className="quiz-steps" aria-label={`Question ${step+1} of ${session.questions.length}`}>{session.questions.map((_,i)=><span key={i} className={session.answers[i]>=0?(session.answers[i]===session.questions[i].correct?'correct':'incorrect'):i===step?'current':''}/>)}</div><div className="mt-4 flex justify-between gap-4"><p className="muted text-xs uppercase tracking-widest">{item.name}</p><p className="muted shrink-0 text-xs tracking-widest">{step+1} / {session.questions.length}</p></div><h2 className="mt-4 text-xl font-semibold leading-snug">{q.prompt}</h2><div className="mt-5 space-y-2" role="group" aria-label="Answer choices">{q.options.map((option,i)=><button key={i} disabled={busy||checked} className={`quiz-option ${checked&&i===q.correct?'correct':checked&&i===answer?'incorrect':busy&&selected===i?'checking':''}`} onClick={()=>void check(i)}><span className="answer-letter" aria-hidden="true">{String.fromCharCode(65+i)}</span><span>{expandCrossContamination(option)}</span>{checked&&i===answer&&<span className="sr-only">{answer===q.correct?'Correct answer':'Incorrect answer'}</span>}</button>)}</div>{busy&&!checked&&<p role="status" className="muted mt-4 text-sm">Checking your answer…</p>}{checked&&<div role="status" className="quiz-explanation mt-3"><strong className={answer===q.correct?'verdict-good':'verdict-bad'}>{answer===q.correct?'Correct.':'Not quite.'}</strong>{' '}{q.explanation?expandCrossContamination(q.explanation):`The correct answer is ${expandCrossContamination(q.options[q.correct!])}.`}</div>}{checked&&<button className="btn mt-5 w-full" disabled={busy} onClick={()=>{if(step===session.questions.length-1)setShowResult(true);else{setStep(s=>s+1);setSelected(-1);}window.scrollTo(0,0);}}>{step===session.questions.length-1?'See results':'Next question'}</button>}</section>}

 </section>;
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
