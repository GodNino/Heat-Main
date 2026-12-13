"use client";
import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { learningStatus, summarizeLearning } from '@/lib/learning';
import type { MenuItem } from '@/lib/menu';
import { contentTypeOf, CONTENT_TYPES, categoryOf } from '@/lib/categories';
import { BookOpen, ChevronRight } from 'lucide-react';
import { useTaxonomy } from './taxonomy';
import { supabase } from '@/lib/supabase';
import type { ProgressRow } from './quiz';
import { DownloadSheet } from './sheet-download';
import { preshiftSheet } from '@/lib/sheets';
import { SectionInfo } from './ui';
import { TodayCard } from './today-card';

export const SHIFT_STATUS_LABELS = {"86": "86'd", low: "Low count", change: "Changed", new: "New"} as const;
export type ShiftBoardEntry = {menu_item_id: string; status: keyof typeof SHIFT_STATUS_LABELS; detail: string};
// A board is only ever today’s, so minutes and hours are the whole vocabulary.
export function shiftAge(at: string) {
 const mins = Math.round((Date.now() - new Date(at).getTime()) / 60000);
 if (mins < 1) return 'just now';
 if (mins < 60) return mins === 1 ? '1 minute ago' : `${mins} minutes ago`;
 const hours = Math.round(mins / 60);
 return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
}
// Today's board, grouped the way a server reads it before service: the note, then what's out, what's
// running low, what to push, and what changed or is new. One line per dish, its detail on the right.
// The manager's preview, the posted board and each employee's home all show this same card body.
export const BOARD_GROUPS: {key: ShiftBoardEntry["status"] | "push"; label: string; tone: string}[] = [
 {key: "86", label: "Out tonight", tone: "out"}, {key: "low", label: "Running low", tone: "low"}, {key: "push", label: "Push tonight", tone: "push"},
 {key: "change", label: "Changed", tone: ""}, {key: "new", label: "New", tone: ""},
];
export function BoardView({note, focusIds, entries, items, onItem}: {note: string; focusIds: string[]; entries: ShiftBoardEntry[]; items: MenuItem[]; onItem?: (item: MenuItem) => void}) {
 const rows = (key: string) => key === "push" ? focusIds.map(id => ({id, detail: ""})) : entries.filter(entry => entry.status === key).map(entry => ({id: entry.menu_item_id, detail: entry.detail}));
 return <div className="pb-board">
  {note.trim() && <p className="pb-note">{note}</p>}
  {BOARD_GROUPS.map(group => {
   const list = rows(group.key);
   if (!list.length) return null;
   return <section key={group.key} className={`pb-group${group.tone ? ` ${group.tone}` : ""}`} aria-label={group.label}>
    <h3><span className="pb-dot" aria-hidden="true" />{group.label}</h3>
    {list.map(row => {
     const item = items.find(i => i.id === row.id);
     const name = item?.name ?? "Menu item unavailable";
     const right = row.detail || (group.key === "push" && onItem && item ? "Tap for the pitch ›" : "");
     return onItem && item
      ? <button key={row.id} type="button" className="pb-row" onClick={() => onItem(item)}><b data-no-translate>{name}</b>{right && <span data-no-translate={row.detail ? true : undefined}>{right}</span>}</button>
      : <div key={row.id} className="pb-row"><b data-no-translate={item ? true : undefined}>{name}</b>{right && <span data-no-translate={row.detail ? true : undefined}>{right}</span>}</div>;
    })}
   </section>;
  })}
 </div>;
}

export type ShiftBoardResponse = {service_date: string; board: {id: string; restaurant_id: string; service_date: string; note: string; focus_item_id: string | null; focus_item_ids?: string[] | null; entries: ShiftBoardEntry[]; posted_by?: string | null; posted_by_name?: string | null; created_at?: string | null; updated_at?: string | null} | null};

function EmployeeShiftBoard({restaurantId, items, onFocusQuiz, onBoardItem, canDownload, restaurantName}: {restaurantId: string; items: MenuItem[]; onFocusQuiz: (item: MenuItem) => void; onBoardItem: (item: MenuItem) => void; canDownload: boolean; restaurantName: string}) {
 const [data,setData]=useState<ShiftBoardResponse|null>(null);
 const [error,setError]=useState('');
 const sequence=useRef(0);
 const loadBoard=useCallback(async()=>{
  const request=++sequence.current;
  try {
   if(!supabase)return;
   const result=await supabase.rpc('get_preshift_board',{rid:restaurantId});
   if(result.error)throw new Error(result.error.message);
   if(request===sequence.current){setData(result.data as ShiftBoardResponse);setError('');}
  }catch(e){if(request===sequence.current){setData(null);setError(e instanceof Error?e.message:'Could not load today’s pre-shift board.');}}
 },[restaurantId]);
 useEffect(()=>{
  void loadBoard();
  const refresh=()=>{if(document.visibilityState==='visible')void loadBoard();};
  const timer=setInterval(refresh,60000);
  document.addEventListener('visibilitychange',refresh);
  return()=>{sequence.current++;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};
 },[loadBoard]);
 if(error)return <section className="panel mb-6 p-5"><p role="alert">Today’s pre-shift board could not load.</p><button className="mt-3 underline" onClick={()=>void loadBoard()}>Try again</button></section>;
 const board=data?.board;
 if(!board||board.restaurant_id!==restaurantId||board.service_date!==data?.service_date)return null;
 // A board the manager deleted is an empty row, not a missing one. Show nothing.
  // The board carries a list of focus items now; an older board still has the single one.
 const focusIds=board.focus_item_ids?.length?board.focus_item_ids:board.focus_item_id?[board.focus_item_id]:[];
 const focusItems=focusIds.map(id=>items.find(item=>item.id===id)).filter((item): item is MenuItem=>!!item);
 const postedBy=board.posted_by_name?.trim();
 // An edit made after posting is the one thing somebody who already read the board needs to see.
 const edited=!!board.created_at&&!!board.updated_at&&new Date(board.updated_at).getTime()-new Date(board.created_at).getTime()>5000;
 const stamped=board.updated_at?shiftAge(board.updated_at):'';
 if(!board.note.trim()&&!focusIds.length&&!board.entries.length)return null;
 return <section id="preshift-board" className="panel mb-7 p-5 pb-card" aria-label="Today’s pre-shift board">
  <div className="pb-stamp"><span className="section-chip">Pre-shift</span><span className="muted text-sm">{postedBy?`Posted by ${postedBy}`:'Posted'}{stamped&&<> · {edited?<span className="font-semibold">updated {stamped}</span>:stamped}</>}</span>{canDownload&&<DownloadSheet label="Download today’s board" build={async () => preshiftSheet({serviceDate: board.service_date, note: board.note, postedBy, updated: board.updated_at, focus: focusItems.map(item => item.name), groups: Object.entries(SHIFT_STATUS_LABELS).map(([status, label]) => ({label, entries: board.entries.filter(entry => entry.status === status).map(entry => ({name: items.find(item => item.id === entry.menu_item_id)?.name ?? "Menu item unavailable", status, detail: entry.detail}))}))}, {restaurant: restaurantName})} />}</div>
  <BoardView note={board.note} focusIds={focusItems.map(item=>item.id)} entries={board.entries} items={items} onItem={onBoardItem}/>
 </section>;
}

function EmployeeAssignments({restaurantId,items,progress,onStudy}:{restaurantId:string;items:MenuItem[];progress:ProgressRow[];onStudy:(item?:MenuItem,mode?:'list')=>void}){
 type Assignment={id:string;menu_item_id:string;item_name:string;note:string;due_on:string|null;created_at:string};
 const [assignments,setAssignments]=useState<Assignment[]>([]),[error,setError]=useState('');
 const sequence=useRef(0);
 const load=useCallback(async()=>{
  const request=++sequence.current;
  try{
   if(!supabase)return;
   const result=await supabase.rpc('my_assignments',{rid:restaurantId});
   if(result.error)throw new Error(result.error.message);
   if(request===sequence.current){setAssignments(result.data as Assignment[]);setError('');}
  }catch(e){if(request===sequence.current){setAssignments([]);setError(e instanceof Error?e.message:'Could not load assignments.');}}
 },[restaurantId]);
 useEffect(()=>{void load();const refresh=()=>{if(document.visibilityState==='visible')void load();};const timer=setInterval(refresh,60000);document.addEventListener('visibilitychange',refresh);return()=>{sequence.current++;clearInterval(timer);document.removeEventListener('visibilitychange',refresh);};},[load]);
 if(error)return <section className="panel mb-6 p-5"><p role="alert">Your study assignments could not load.</p><button className="mt-3 underline" onClick={()=>void load()}>Try again</button></section>;
 // An assignment leaves the employee's Home once they pass it (80% or better, current questions) after it was assigned.
  // A pass from before the assignment does not count, so a manager can ask for a dish to be studied again.
  const finished=(a:Assignment)=>{const score=progress.find(row=>row.menu_item_id===a.menu_item_id);return learningStatus(score)==='At target'&&!!score&&new Date(score.created_at).getTime()>=new Date(a.created_at).getTime();};
  const open=assignments.filter(a=>!finished(a));
  if(!open.length)return null;
 return <section className="panel study-card mb-7 p-5" aria-label="Study assignments"><h2 className="text-xl font-semibold">Your manager asked you to study</h2><ul className="mt-4 space-y-2">{open.map(assignment=>{const item=items.find(item=>item.id===assignment.menu_item_id),done=finished(assignment);return <li key={assignment.id}><button className="panel compact-menu-row w-full justify-between text-left" disabled={!item} onClick={()=>item&&onStudy(item)}><span className="min-w-0"><span className="block font-semibold">{assignment.item_name}</span>{assignment.note&&<span className="muted mt-1 block whitespace-pre-wrap">{assignment.note}</span>}{assignment.due_on&&<span className="muted mt-1 block text-xs">Due {new Date(`${assignment.due_on}T12:00:00`).toLocaleDateString(undefined,{weekday:'long'})}</span>}</span>{done&&<span className="quiz-chip done shrink-0 rounded bg-emerald-950 px-2 py-1 text-xs text-emerald-200" aria-label="Completed at 80% or better">✓</span>}</button></li>;})}</ul></section>;
}

export function EmployeeHome({user,items,progress,loading,error,onRetry,onStudy,onProgress,restaurantId,onFocusQuiz,onBoardItem,canDownloadBoard,restaurantName,onChecklists,onSchedule,onEvents,schedule,waiting}:{schedule?:React.ReactNode;waiting?:React.ReactNode;onChecklists?:()=>void;onSchedule?:()=>void;onEvents?:()=>void;restaurantId:string;onFocusQuiz:(item:MenuItem)=>void;onBoardItem:(item:MenuItem)=>void;user:User;items:MenuItem[];progress:ProgressRow[];loading:boolean;error:string;onRetry:()=>void;onStudy:(item?:MenuItem,mode?:'list')=>void;onProgress?:()=>void;canDownloadBoard:boolean;restaurantName:string}){
 const {labelFor}=useTaxonomy();
 const name=typeof user.user_metadata?.display_name==='string'?user.user_metadata.display_name.trim():typeof user.user_metadata?.full_name==='string'?user.user_metadata.full_name.trim():'';
 const [editing,setEditing]=useState(false),[draft,setDraft]=useState(name),[saving,setSaving]=useState(false),[nameError,setNameError]=useState('');
 // When today's pre-shift is posted, reading it is the screen's one primary action; otherwise studying is.
 const [boardPosted,setBoardPosted]=useState(false);
 const scores=items.map(item=>({item,score:progress.find(p=>p.menu_item_id===item.id)}));
 const missing=scores.filter(r=>!r.score),review=scores.filter(r=>r.score&&(r.score.needs_review || r.score.correct/r.score.total<0.8));
 const summary=summarizeLearning(items,progress);
 const toBoard=()=>document.getElementById('preshift-board')?.scrollIntoView({behavior:'smooth',block:'start'});
 const studyClass=boardPosted?'btn secondary mt-3':'btn mt-3';
 async function save(e:React.FormEvent){e.preventDefault();if(!draft.trim()||saving)return;setSaving(true);setNameError('');const {error}=await supabase!.auth.updateUser({data:{display_name:draft.trim()}});setSaving(false);if(error)setNameError(error.message);else setEditing(false);}
 return <><div className="home-hi flex items-center justify-between gap-4"><div className="min-w-0"><h1 className="text-xl font-semibold">{name?`Hi ${name}`:'Welcome to HEAT'}</h1><p className="muted text-sm">{new Date().toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}</p></div>{name&&!editing&&<button className="name-edit shrink-0" aria-label="Edit name" title="Edit name" onClick={()=>{setDraft(name);setEditing(true);}}><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg></button>}</div>
 {(!name||editing)&&<form onSubmit={save} className="panel mt-4 p-5"><label htmlFor="welcome-name">What name should we welcome you by?</label><div className="flex flex-wrap gap-3"><input id="welcome-name" className="flex-1" autoComplete="given-name" required maxLength={60} value={draft} onChange={e=>setDraft(e.target.value)}/><button className="btn secondary" disabled={saving}>{saving?'Saving…':'Save name'}</button>{name&&<button className="btn secondary" type="button" onClick={()=>setEditing(false)}>Cancel</button>}</div>{nameError&&<p role="alert" className="mt-3 verdict-bad">{nameError}</p>}</form>}
 <div className="mt-4">{!user.is_anonymous&&<TodayCard key={`today-${restaurantId}`} restaurantId={restaurantId} userId={user.id} items={items} onBoard={toBoard} onSideWork={()=>onChecklists?.()} onEvents={()=>onEvents?.()} onSchedule={()=>onSchedule?.()} onBoardPosted={setBoardPosted}/>}<EmployeeShiftBoard key={`board-${restaurantId}`} restaurantId={restaurantId} items={items} onFocusQuiz={onFocusQuiz} onBoardItem={onBoardItem} canDownload={canDownloadBoard} restaurantName={restaurantName}/>{waiting}<EmployeeAssignments key={restaurantId} restaurantId={restaurantId} items={items} progress={progress} onStudy={onStudy}/>{schedule}</div>
 {loading?<p role="status" className="muted py-8">Checking your study progress…</p>:error?<section className="panel mt-6 p-5"><p role="alert">Your study progress could not load.</p><button className="btn secondary mt-3" onClick={onRetry}>Try again</button></section>:!items.length?<p className="panel mt-6 p-5">Your manager is preparing the menu. Check back soon.</p>:<>
 <section className="panel home-study mb-4" aria-label="Study">
  <p className="eyebrow muted today-head"><span>Study</span>{!!review.length&&<span>{`${review.length} to review`}</span>}</p>
  {review.length?<><div className="home-study-list">{review.slice(0,3).map(({item,score})=>{const updated=!!score!.needs_review;return <button type="button" key={item.id} className="home-study-row" onClick={()=>onStudy(item)}>{item.photo_url ? <img src={item.photo_url} alt="" loading="lazy" decoding="async" className="home-study-photo"/> : <BookOpen size={22} className="muted shrink-0"/>}<span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{item.name}</span><span className="muted block text-xs">{updated?'Changed by your manager':`${score!.correct} of ${score!.total} right`}</span></span><span className={`today-pill ${updated?'go':'no'}`}>{updated?'Updated':'Missed'}</span></button>;})}</div>
   {review.length>3&&onProgress?<button type="button" className={studyClass} onClick={onProgress}>{`See all ${review.length} to review`}</button>:<button type="button" className={studyClass} onClick={()=>onStudy(review[0].item)}>Start reviewing</button>}</>
  :missing.length?<><p className="muted text-sm">{`Pick up where you left off: ${missing.length} still to learn.`}</p><button type="button" className={studyClass} onClick={()=>onStudy(missing[0].item,'list')}>Continue studying</button></>
  :<><p className="muted text-sm">You’ve reached the review target on every item.</p><button type="button" className="btn secondary mt-3" onClick={()=>onStudy()}>Explore the menu</button></>}
 </section>
 <section className="panel home-progress mb-4" aria-label="My progress">
  <div className="today-head"><SectionInfo heading="My progress">Completion counts finished quizzes. The goal is 80% or better on each one. Accuracy and anything to review are in My progress.</SectionInfo><span className="eyebrow muted">Goal 80%</span></div>
  <div className="home-progress-body"><div className="home-progress-total"><b>{summary.completion}%</b><span className="muted text-xs">{`${summary.completed} of ${summary.total} done`}</span></div>
   <div className="home-progress-bars">{CONTENT_TYPES.filter(type=>type!=='wine'||scores.some(r=>contentTypeOf(r.item)==='wine')).map(type=>{const group=scores.filter(r=>contentTypeOf(r.item)===type),percent=summarizeLearning(group.map(r=>r.item),progress).completion;return <div className="home-bar" key={type} role="img" aria-label={labelFor(type).name+': '+percent+'% completed'}><span>{labelFor(type).name}</span><i><b style={{width:`${Math.min(percent,100)}%`}}/></i><em>{percent}%</em></div>;})}</div></div>
  {onProgress&&<button type="button" className="home-progress-link" onClick={onProgress}>See my progress<ChevronRight size={15} aria-hidden="true"/></button>}
 </section></>}
 </>;
}
