"use client";
import {useEffect,useRef,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,NotebookPen,PenLine,X} from "lucide-react";
import type {DailyJournalView,TravelEntry} from "@/domain/season-travel";
import {DaySchema} from "@/domain/calendar";
import {deadlineDay} from "@/domain/homework-deadlines";
import {travelLogTime} from "@/domain/travel-log-time";
import {homeworkPost,homeworkRequest} from "@/services/homework-gateway";
import {prepareChatPhoto} from "@/services/chat-photo";
import {LogEditor} from "./holiday-trips";
import {TripLog} from "./trip-log";
import {JournalPin} from "./journal-pin";
import {TripDialog} from "./trip-dialog";
import reader from "./trip-reader.module.css";
import css from "./season-journal.module.css";

const endpoint="/practice/journal";
const short=(day:string)=>day.slice(5).replace("-","/");
type Props={day:string;selectDay:(day:string)=>void};

export function DailyJournal(props:Props){
 const [open,expand]=useState(false);
 // Keep the list open while browsing. Never carry a draft or its photos to a different date.
 return <JournalDay key={props.day} {...props} open={open} expand={expand}/>;
}

function JournalDate({day,selectDay}:Props){
 const previous=deadlineDay(day,-1),next=deadlineDay(day,1);
 return <div className={css.journalDate} role="group" aria-label="切换手记日期">
  <button type="button" aria-label="前一天" disabled={!DaySchema.safeParse(previous).success}
    onClick={()=>selectDay(previous)}><ChevronLeft size={18}/></button>
  <label>
   <CalendarDays size={16} aria-hidden="true"/>
   <time dateTime={day} aria-live="polite">{day.replaceAll("-","/")}</time>
   <input type="date" aria-label="选择手记日期" min="2000-01-01" max="2099-12-31" value={day}
    onChange={e=>{const date=e.currentTarget.value;if(date!==day&&DaySchema.safeParse(date).success)selectDay(date)}}/>
  </label>
  <button type="button" aria-label="后一天" disabled={!DaySchema.safeParse(next).success}
    onClick={()=>selectDay(next)}><ChevronRight size={18}/></button>
 </div>;
}

function JournalDay({day,selectDay,open,expand}:Props&{open:boolean;expand:(v:boolean)=>void}){
 const [view,setView]=useState<DailyJournalView>();
 const [editor,edit]=useState<{entry?:TravelEntry}>();
 const [error,fail]=useState(""),[notice,report]=useState("");
 const [busy,setBusy]=useState(false),[refresh,reload]=useState(0);
 const saving=useRef(false);
 const panel=useRef<HTMLElement>(null);
 useEffect(()=>{
  const controller=new AbortController();
  homeworkRequest<DailyJournalView>(endpoint+"?day="+day,{signal:controller.signal}).then(result=>{
   if(!controller.signal.aborted&&result.day===day)setView(result);
  }).catch(e=>{if(!controller.signal.aborted)fail(e.message)});
  return ()=>controller.abort();
 },[day,refresh]);
 async function commit(change:object,files:File[]=[]){
  if(saving.current||!view)return;
  saving.current=true;setBusy(true);fail("");report("");
  try{
   const photos=[];
   for(const file of files){
    const img=await prepareChatPhoto(file);
    photos.push({name:file.name.slice(0,140),image:img.base64});
   }
   const result=await homeworkPost<DailyJournalView>(endpoint,{day,rev:view.rev,change,photos});
   if(result.day!==day)throw Error("请刷新确认日志是否保存。");
   setView(result);edit(undefined);
   if(panel.current){
    expand(true);
    report("type" in change&&change.type==="erase"?"已删除这条日志。":editor?.entry?"已更新这条日志。":"已记入 "+short(day)+" 的日常手记。");
    panel.current.scrollTop=0;
   }
  }catch(e){fail(e instanceof Error?e.message:"保存失败，请重试。")}
  finally{saving.current=false;setBusy(false)}
 }
 const entries=view?.entries??[];
 const status=error?<small role="alert">{error} <button className="text-button" type="button" onClick={()=>{fail("");reload(n=>n+1)}}>重新读取</button></small>
  :busy||notice?<small role="status">{busy?"正在保存日志…":notice}</small>:null;
 const linkDate=(d:string)=>d.slice(0,4)===day.slice(0,4)?short(d):d.replaceAll("-","/");
 function close(){
  if(saving.current)return;
  if(editor&&!confirm("放弃还没保存的内容，关闭日常手记？"))return;
  edit(undefined);report("");expand(false);
 }
 return <>
  <JournalPin count={entries.length} open={open} show={()=>expand(true)}/>
  {open&&<TripDialog label="日常手记本" close={close}>
   <header className={reader.toolbar}>
    <h2><NotebookPen size={19}/>日常手记</h2>
    <button type="button" aria-label="关闭日常手记" disabled={busy} onClick={close}><X size={21}/></button>
   </header>
   <section ref={panel} className={css.journal+" "+css.dailySheet} aria-label="日常手记">
    <fieldset disabled={busy}>
     <div className={css.travel+" "+css.daily}>
      <div className={css.planHeader}>
       {editor?<h4><time dateTime={day}>{day.replaceAll("-","/")}</time></h4>:
        <JournalDate day={day} selectDay={selectDay}/>}
       {!editor&&entries.length>0&&<span className={css.logCount}>{entries.length} 条</span>}
       {editor?<small>家人可见</small>:<button type="button" disabled={!view} className={"button compact primary "+css.writeDaily}
        onClick={()=>{report("");edit({})}}><PenLine size={16}/>写日志</button>}
      </div>
      {!view&&!error&&<small role="status">正在打开手记…</small>}
      {editor&&view&&<LogEditor daily date={day} place="日常手记" entry={editor.entry} future={day>view.today}
       commit={commit} close={()=>{edit(undefined);fail("")}}/>}
      {status}
      {!editor&&view&&<div className={css.tripLogs}>
       {!entries.length&&<p>这一天还没有日志。拍张照片，或写下今天想留住的一刻吧。</p>}
       {entries.map((entry,index)=><TripLog daily key={entry.id} entry={entry} number={index+1}
        date={short(day)} place="日常手记" time={travelLogTime(entry.createdAt,day,view.today)}
        edit={()=>{report("");edit({entry})}}
        remove={()=>void commit({type:"erase",entryId:entry.id})}/>)}
       {(view.prev||view.next)&&<nav aria-label="翻看日常手记" className={css.dailyNav}>
        {view.prev&&<button aria-label={"上一篇日志日期 "+linkDate(view.prev)} type="button" className="text-button" onClick={()=>selectDay(view.prev!)}><ChevronLeft size={15}/>{linkDate(view.prev)}</button>}
        <b>{short(day)}</b>
        {view.next&&<button aria-label={"下一篇日志日期 "+linkDate(view.next)} type="button" className="text-button" onClick={()=>selectDay(view.next!)}>{linkDate(view.next)}<ChevronRight size={15}/></button>}
       </nav>}
      </div>}
     </div>
    </fieldset>
   </section>
  </TripDialog>}
 </>
}
