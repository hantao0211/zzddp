"use client";
import {useEffect,useId,useRef,useState} from "react";
import {Camera,CalendarDays,ChevronDown,ChevronUp,NotebookPen} from "lucide-react";
import {travelEntries} from "@/domain/season-travel";
import {travelLogTime} from "@/domain/travel-log-time";
import type {Season} from "@/domain/season";
import type {HolidayTrip,TravelEntry} from "@/domain/season-travel";
import {TripLog,TravelPreview,travelPhoto as photo} from "./trip-log";
import {TripLandscape} from "./trip-landscape";
import {Itinerary} from "./trip-itinerary";
import {tripItinerary} from "@/domain/trip-itinerary";
import {PhotoActions} from "./photo-input";
import {PhotoPreviewButton} from "./photo-preview";
import {ReadingReplyVoice} from "./reading-reply-voice";
import {TripLocation} from "./trip-location";
import css from "./season-journal.module.css";

type Save=(action:string,data:Record<string,unknown>)=>Promise<boolean>;
type Editor={type:"plan";trip?:HolidayTrip}|{type:"log";trip:HolidayTrip;date:string;entry?:TravelEntry};
const md=(date:string)=>date.slice(5).replace("-","/");
const btn="button compact primary";

function Album({ids,remove,daily=false}:{ids:string[];daily?:boolean;remove?:(id:string)=>void}){
 return !ids.length?null:<div className={css.album}>{ids.map((id,i)=><div key={id}>
  <PhotoPreviewButton src={photo(id)} alt={"日志照片 "+(i+1)} className={css.tripPhoto}>
   <TravelPreview daily={daily} id={id} size="thumb" alt={"日志照片 "+(i+1)}/>
  </PhotoPreviewButton>
  {remove&&<button type="button" className="text-button" onClick={()=>remove(id)}>移除</button>}
 </div>)}</div>
}
function NewPhoto({file,remove}:{file:File;remove:()=>void}){
 const [url,set]=useState("");
 useEffect(()=>{const u=URL.createObjectURL(file);set(u);return ()=>URL.revokeObjectURL(u)},[file]);
 return url?<Album ids={[url]} remove={remove}/>:null;
}
export function DeleteTrip({trip,remove}:{trip:HolidayTrip;remove:(change:{type:"remove";id:string;keepJournal?:true})=>void}){
 const days=Object.keys(trip.entries).length;
 const question="删除「"+trip.title+"」（"+md(trip.start)+" – "+md(trip.end)+"）的行程？";
 return <button type="button" className="text-button" onClick={()=>{
  if(confirm(question+(days?"\n"+days+" 天的沿途日志和照片会保留，可在原行程日期的「已保留的旅行手记」里查看或恢复行程。":"\n删除后无法恢复。")))
   remove({type:"remove",id:trip.id,keepJournal:days?true:undefined});
 }}>删除行程</button>;
}

export function SavedTrips({trips,day,today,trial,parent,save}:{trips:HolidayTrip[];day:string;today:string;trial?:boolean;parent:boolean;save:Save}){
 if(!trips.length)return null;
 function discard(trip:HolidayTrip){
  const count=Object.values(trip.entries).reduce((total,day)=>total+travelEntries(day).length,0);
  const question="永久删除「"+trip.title+"」整份旅行手记？\n"+md(trip.start)+" – "+md(trip.end)+" 的全部 "+count+" 条日志及仅在这里使用的照片都会删除。删除后无法恢复行程和手记。";
  if(confirm(question))void save("travel",{travel:{type:"discardJournal",id:trip.id,confirmed:true}});
 }
 return <details><summary>已保留的旅行手记 · {trips.length} 次</summary>
  {trips.map(trip=>{
   const entries=travelEntries(trip.entries[day]);
   return <section key={trip.id} className={css.entry}>
    <div className={css.row}><div><b>{trip.title}</b><small>{md(trip.start)} – {md(trip.end)}</small></div>
     <div className={css.tripActions}>
      <button type="button" className="text-button" onClick={()=>void save("travel",{travel:{type:"restore",id:trip.id}})}>恢复行程</button>
      {parent&&<button type="button" className="text-button" onClick={()=>discard(trip)}>删除手记</button>}
     </div>
    </div>
    <small>{md(day)} · {entries.length?entries.length+" 条日志":"当天没有日志"}</small>
    {entries.map((entry,i)=><TripLog key={entry.id??"original"} entry={entry} number={i+1}
     date={md(day)} place={trip.title} time={travelLogTime(entry.createdAt,day,today,trial)}
     remove={parent?()=>void save("travel",{travel:{type:"erase",archived:true,id:trip.id,date:day,entryId:entry.id??"original"}}):undefined}/>)}
   </section>;
  })}
 </details>;
}

export function TripEditor({edit,s,save,close,future=false,autoLocate=false,trial=false}:{future?:boolean;autoLocate?:boolean;trial?:boolean;edit:Editor;s:Season;save:Save;close:()=>void}){
 async function commit(change:object,files:File[]=[]){
  const travel=edit.type==="log"?{...change,id:edit.trip.id,date:edit.date}:change;
  if(await save("travel",{travel,files}))close();
 }
 if(edit.type==="log")return <LogEditor date={edit.date} place={edit.trip.title} entry={edit.entry} commit={commit} close={close} future={future} autoLocate={autoLocate} trial={trial}/>;
 return <PlanEditor trip={edit.trip} s={s} commit={commit} close={close}/>;
}

type EditorActions={commit:(change:object,files?:File[])=>Promise<void>;close:()=>void};
function PlanEditor({trip,s,commit,close}:EditorActions&{trip?:HolidayTrip;s:Season}){
 const [title,name]=useState(trip?.title??""),[start,from]=useState(trip?.start??""),[end,to]=useState(trip?.end??"");
 const [text,write]=useState(trip?.plan??"");
 const preview=text.trim()&&start&&end&&start<=end&&start>=s.calendar.home&&end<=s.calendar.end?tripItinerary(start,end,text):null;
 return <div className={css.tripEditor+" "+css.rose}>
  <label>旅行名称<input maxLength={60} value={title} placeholder="例如：去雪乡看雪" onChange={e=>name(e.target.value)}/></label>
  <div className={css.grid}>
   <label>出发日期<input type="date" min={s.calendar.home} max={s.calendar.end} value={start} onChange={e=>{from(e.target.value);if(end<e.target.value)to("")}}/></label>
   <label>返回日期<input type="date" min={start||s.calendar.home} max={s.calendar.end} value={end} onChange={e=>to(e.target.value)}/></label>
  </div>
  <label>行程安排（选填）<textarea rows={3} maxLength={1000} placeholder="想去哪里，想和家人一起做什么？" value={text} onChange={e=>write(e.target.value)}/></label>
  {preview?.scheduled?<small role="status">已整理出 {preview.scheduled} 天行程{preview.notes.length?"，另有 "+preview.notes.length+" 条备注":""}。保存后可按日查看。</small>:<small>可粘贴行程表，或每天写一行，如「2/3 滑雪，入住：山脚小屋」。</small>}
  <small>旅行不会自动调整作业和日奖。需要休息时，记得在作业计划里留出这几天。</small>
  <div className={css.wrap}><button className={btn} disabled={!title.trim()||!start||!end||start>end} onClick={()=>commit({type:"plan",id:trip?.id,title,start,end,plan:text})}>保存行程</button>
   <button className="text-button" onClick={close}>取消</button>
   {trip&&<DeleteTrip trip={trip} remove={commit}/>}</div>
 </div>
}

export function LogEditor({date,place,entry,commit,close,future=false,autoLocate=false,trial=false,daily=false}:EditorActions&{
 date:string;place:string;entry?:TravelEntry;future?:boolean;autoLocate?:boolean;trial?:boolean;daily?:boolean
}){
 const [title,name]=useState(entry?.title??""),[text,write]=useState(entry?.text??"");
 const [location,setLocation]=useState(entry?.location??"");
 const bodyId=useId(),[voiceBusy,setVoiceBusy]=useState(false);
 const [files,pick]=useState<File[]>([]),[keep,retain]=useState(entry?.photos??[]);
 const form=useRef<HTMLDivElement>(null);
 useEffect(()=>{form.current?.scrollIntoView({block:"nearest"})},[]);
 const count=keep.length+files.length;
 return <div ref={form} className={css.tripEditor}>
  {!daily&&<b>{md(date)} · {place}</b>}
  <Album daily={daily} ids={keep} remove={id=>retain(keep.filter(k=>k!==id))}/>
  <div className={css.newPhotos}>{files.map((f,i)=><NewPhoto key={i} file={f} remove={()=>pick(files.filter((_,n)=>n!==i))}/>)}</div>
  <PhotoActions travel daily={daily} count={count} disabled={count>=3} add={more=>pick([...files,...more])}/>
  <small role="status">{count>3?"最多 3 张，请移除多选的照片。":count+" / 3 张照片 · 可以只放照片，也可以只写感想。"}</small>
  <label>标题（选填）<input maxLength={60} value={title} placeholder="给这一刻起个名字" onChange={e=>name(e.target.value)}/></label>
  <div className={css.voiceBody}>
   {trial?<label htmlFor={bodyId}>正文</label>:<ReadingReplyVoice journal inputId={bodyId} active disabled={text.length>=1500} onBusy={setVoiceBusy}
    onText={words=>write(current=>current+(current&&!current.endsWith("\n")?"\n":"")+words)}/>}
   <textarea id={bodyId} rows={3} maxLength={1500} placeholder={future?"这一天最期待什么？":"今天看到了什么？有什么事让你特别开心或好奇？"} value={text} onChange={e=>write(e.target.value)}/>
   {text.length>1500&&<small role="alert">正文超过 1500 字，请精简后再保存。</small>}
  </div>
  <TripLocation placeholder={daily?"例如：学校操场、小区花园":undefined} auto={autoLocate&&!entry} value={location} change={setLocation}/>
  <div className={css.wrap}><button className={btn} disabled={voiceBusy||text.length>1500||count>3||(!text.trim()&&!count&&!title.trim())} onClick={()=>commit({type:entry?"log":"append",entryId:entry?(entry.id??"original"):undefined,title,text,location,keep},files)}>保存日志</button>
   <button className="text-button" onClick={close}>取消</button>
   {entry&&<button className="text-button" onClick={()=>{if(confirm("删除这一条日志和它的照片？同一天的其他记录会保留。"))void commit({type:"erase",entryId:entry.id??"original"})}}>删除日志</button>}</div>
 </div>
}

export function HolidayTrips({s,day,today,save,selectDay,trial}:{s:Season;day:string;today:string;save:Save;selectDay?:(d:string)=>void;trial?:boolean}){
 const [edit,set]=useState<Extract<Editor,{type:"log"}>>();
 const [logsOpen,setLogsOpen]=useState(false);
 const logToggle=useRef<HTMLButtonElement>(null);
 const active=s.trips?.find(t=>t.start<=day&&day<=t.end);
 const [message,report]=useState("");
 if(!active)return null;
 const entries=travelEntries(active.entries[day]);
 const write=(entry?:TravelEntry)=>{report("");set({type:"log",trip:active,date:day,entry})};
 const logTitle=<>沿途日志{entries.length>0&&<span className={css.logCount}>{entries.length} 条</span>}</>;
 function collapseLogs(){
  setLogsOpen(false);
  report("");
  logToggle.current?.focus({preventScroll:true});
  logToggle.current?.scrollIntoView({block:"nearest"});
 }
 const dateLabel=active.start===active.end?md(day):md(active.start)+" – "+md(active.end);
 const editor=edit&&<TripEditor key={edit.entry?.id??(edit.entry?"original":"new")} edit={edit} s={s} trial={trial} future={day>today} autoLocate={!trial&&day===today} close={()=>set(undefined)} save={async(a,data)=>{
   const ok=await save(a,data);
   if(ok){
    setLogsOpen(true);
    report((data.travel as {type:string}).type==="erase"?"已删除这条日志。":edit.entry?"已更新这条日志。":"已记入 "+md(day)+" 的沿途日志。");
   }
   return ok;
 }}/>;
 return <section className={css.rose+" "+css.travel} aria-label="假期旅行手记">
  <header className={css.tripCover}>
   <div><h4>{active.title}</h4><small><CalendarDays size={15}/>{dateLabel}</small></div>
   <TripLandscape summer={s.calendar.kind==="暑假"}/>
  </header>
  <Itinerary trip={active} day={day} editing={!!edit} selectDay={selectDay}/>
  <div className={css.planHeader+" "+css.logHeader}><h4>
   {entries.length&&!edit?<button ref={logToggle} type="button" className={css.logToggle} aria-expanded={logsOpen}
    onClick={()=>logsOpen?collapseLogs():setLogsOpen(true)}>
    <NotebookPen size={17}/>{logTitle}<ChevronDown size={15}/>
   </button>:<><NotebookPen size={17}/> {logTitle}</>}
  </h4>
   {!edit&&<button className={btn+" "+css.logAdd} onClick={()=>write()}><Camera size={16}/>添加日志</button>}
  </div>
  {message&&<small role="status">{message}</small>}
  {!entries.length&&!edit&&<p>{day>today?"可以提前写下期待，到了这天再添加照片和感想。":"随手拍张照片，写下这一刻。一天可以记很多次。"}</p>}
  {editor}
  {logsOpen&&!edit&&entries.length>0&&<div className={css.tripLogs}>
   {entries.map((entry,index)=><TripLog key={entry.id??"original"} entry={entry} number={index+1}
    date={md(day)} place={active.title} time={travelLogTime(entry.createdAt,day,today,trial)} edit={()=>write(entry)}
    remove={async()=>{
     report("");
     if(await save("travel",{travel:{type:"erase",id:active.id,date:day,entryId:entry.id??"original"}}))report("已删除这条日志。");
    }}/>)}
   <button type="button" className={"text-button "+css.collapseLogs} onClick={collapseLogs}><ChevronUp size={16}/>收起当天日志</button>
  </div>}
 </section>
}
