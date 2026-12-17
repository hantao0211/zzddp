"use client";
import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ChevronLeft,ChevronRight,Footprints} from "lucide-react";
import {addDays,weekOf} from "@/domain/growth-economy";
import {travelPhotos} from "@/domain/season-travel";
import {currentStage,stageInfo,planDay} from "@/domain/season";
import {summerTrial,trialChange} from "@/domain/season-trial";
import {CalendarEditor,Holiday} from "./season-journal";
import {RewardCelebration} from "./reading-achievements";
import css from "./season-journal.module.css";

export function SummerTrial(){
 const from=new URLSearchParams(window.location.search).get("from")??"";
 const back=from>="2026-07-01"&&from<="2026-08-30"&&/^2026-0[78]-\d{2}$/.test(from)?"/?studyDate="+from:"/admin/";
 const [state,setState]=useState(()=>summerTrial());
 const s=state.season,{start,end}=s.calendar;
 const [day,setDay]=useState(start),[session,restart]=useState(0);
 const [target,setTarget]=useState("");
 const due=target||day;
 const [error,warn]=useState(""),[earned,celebrate]=useState(0);
 const settings=useRef<HTMLDetailsElement>(null);
 const photos=useRef(new Map<string,number>());
 useEffect(()=>{
  const local=photos.current;
  const restore=(event:PageTransitionEvent)=>{if(event.persisted)window.location.reload()};
  window.addEventListener("pageshow",restore);
  return ()=>{
   window.removeEventListener("pageshow",restore);
   local.forEach((_,url)=>URL.revokeObjectURL(url));
   local.clear();
  };
 },[]);
 const jump=(to:string)=>{if(to>=start&&to<=end){setTarget("");setDay(to);warn("")}};
 function reset(sample=false){
  photos.current.forEach((_,url)=>URL.revokeObjectURL(url));
  photos.current.clear();restart(n=>n+1);setState(summerTrial(sample));jump(start);celebrate(0);
 }
 async function save(action:string,data:Record<string,unknown>={}){
  const urls:string[]=[];
  try{
   const files:File[]=Array.isArray(data.files)?data.files:[];
   const local=photos.current;
   const bytes=[...local.values(),...files.map(f=>f.size)].reduce((a,b)=>a+b,0);
   if(local.size+files.length>10||bytes>30*1024*1024)throw Error("试用最多保留 10 张、共 30 MB 照片。请减少照片或重新开始。");
   for(const file of files){
    if(!file.type.startsWith("image/"))throw Error("请选择照片。");
    urls.push(URL.createObjectURL(file));
   }
   const next=trialChange(state,day,action,data,urls);
   urls.forEach((url,i)=>local.set(url,files[i].size));
   const used=new Set([...travelPhotos(next.season),...next.season.scans,...next.season.tasks.flatMap(t=>t.photos??[])]);
   for(const url of local.keys())if(!used.has(url)){URL.revokeObjectURL(url);local.delete(url)}
   setState(next);warn("");
   if(["schoolList","planSave","draft","approve","accept"].includes(action)||action==="submit"&&next.season.tasks.some(t=>t.id===data.task&&t.done)){
    window.scrollTo(0,0);
   }
   if(action==="stage"||action==="repair")celebrate(next.points-state.points);
   return true;
  }catch(e){
   urls.forEach(url=>URL.revokeObjectURL(url));
   warn((e as Error).message);window.scrollTo(0,0);return false;
  }
 }
 const group=s.tasks.filter(t=>planDay(t)===due);
 const stage=currentStage(s);
 const ready=stage!==undefined&&stageInfo(s,stage).ready;
 const extra=(s.personal??[]).filter(item=>item.dates.includes(due));
 const hint=group.some(t=>t.pending)?"答卷已留在本页，点「已核对，确认完成」模拟家长核对。"
  :group.length&&!extra.length?"在「假期提升计划」里给当天加一项任务。两类都完成才有日奖。"
  :extra.some(item=>!item.done.includes(due))?"做完提升任务后记得勾选。暑假作业和提升任务都完成才有日奖。"
  :ready?"这站已完成，点下方「领取」收下阶段奖励。"
  :group.some(t=>!t.done)?"在下方交作业或打卡。书面作业可选照片，再由你核对。"
  :group.length?"当天计划已完成，可在下方查看日奖。":"这天没有计划任务，切换到有任务的日期即可交作业。";
 const traveling=s.trips?.some(t=>t.start<=due&&due<=t.end);
 const dates=[...new Set([...s.tasks.flatMap(t=>[planDay(t),t.date]),...(s.personal??[]).flatMap(item=>item.dates),...(s.events??[]).map(e=>e.date),...(s.trips??[]).flatMap(t=>Array.from({length:1+(Date.parse(t.end)-Date.parse(t.start))/86400000},(_,i)=>addDays(t.start,i)))])].sort();
 const beforePlan=!s.events?.length&&!s.trips?.length&&!s.personal?.length&&!s.approved&&!s.draft&&!s.proposed&&!Object.keys(s.previews).length;
 const nextDay=[...s.tasks.filter(t=>!t.done).map(t=>t.date),...(s.personal??[]).flatMap(item=>item.dates.filter(d=>!item.done.includes(d)))].filter(d=>d>day).sort()[0];
 return <div className={css.journal+" "+css.stack+" "+css.trial}>
  <div className={css.row}><a className="text-button" href={back}><ArrowLeft size={16}/> 退出测试</a>
   <button className="text-button" onClick={()=>{if(confirm("清空本页试用记录，回到 7 月 1 日？"))reset()}}>重新开始</button></div>
  <section className={css.sand}>
   <div className={css.row}><h3>2026 暑假流程测试</h3><b className={css.points}><Footprints size={16}/>模拟 +{state.points} 小脚步</b></div>
   <small>仅本页有效，刷新或退出会清空。照片由你核对，不上传，不影响正式计划和余额。</small>
   <div className={css.trialDate}>
    <button className="button compact secondary" aria-label="前一天" disabled={day===start} onClick={()=>jump(addDays(day,-1))}><ChevronLeft size={18}/></button>
    <input type="date" aria-label="模拟日期" min={start} max={end} value={day} onChange={e=>jump(e.target.value)}/>
    <button className="button compact secondary" aria-label="后一天" disabled={day===end} onClick={()=>jump(addDays(day,1))}><ChevronRight size={18}/></button>
   </div>
   {!!dates.length&&<><div className={css.row}>
    <label>查看计划日<select value={target} onChange={e=>setTarget(e.target.value)}>
     <option value="">跟随模拟日期</option>
     {dates.map(d=><option key={d} value={d}>{d}</option>)}
    </select></label>
   </div>
   {s.approved&&!traveling&&<small role="status">{hint}</small>}</>}
   {!traveling&&nextDay&&<button className="text-button" onClick={()=>jump(nextDay)}>下个任务日 · {nextDay.slice(5).replace("-","/")} →</button>}
  </section>
  {error&&<p role="alert">{error}</p>}
  {beforePlan&&<details key={"settings-"+session} ref={settings}><summary>调整试用日历与奖励 · 07/01 – 08/30</summary>
   <CalendarEditor initial={s.calendar} trial save={async(_,data)=>{
    const ok=await save("trialCalendar",data);
    if(ok&&settings.current)settings.current.open=false;
    return ok;
   }}/></details>}
  <Holiday key={"plan-"+session} trial parent day={due} selectDay={setTarget} s={s} save={save} example={()=>{if(!s.rev||confirm("载入默认示例将重置试用设置和预习记录，继续吗？"))reset(true)}}
   v={{today:day,dayAwards:state.daily,list:[s],dailyDate:due,daily:state.daily[due]??0,practice:0,next:0,weekStart:weekOf(day)}}/>
  {earned>0&&<RewardCelebration points={earned} preview close={()=>celebrate(0)}/>}
 </div>;
}
