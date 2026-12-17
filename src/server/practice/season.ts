import {DailyJournalStore} from "./daily-journal";
import {randomUUID,createHash} from "node:crypto";
import {z} from "zod";
import {creditSeasonDay} from "../homework/rewards";
import {changePersonal,seasonForDay,summerById,annualSummer,repairDifference,planDay,movePlanTask,sameSchoolWork,SprintSchema,sprintWindow,CalendarSchema,seasonActive,buildPlan,canPlan,currentStage,draftSchema,examStart,stageInfo,seasonWeekly,type Season,type SeasonView,type PlanTask} from "../../domain/season";
import {addDays,weekOf} from "../../domain/growth-economy";
import {DaySchema} from "../../domain/calendar";
import {isParent,type Viewer} from "../../domain/accounts";
import type {StructuredAI,AIImage} from "../ai/provider";
import {HomeworkError} from "../homework/store";
import {HomeworkExecution} from "../homework/execution";
import type {PracticeStore} from "./store";
import {parsePracticeUpload} from "./upload";
import {changeTravel,travelPhotos} from "../../domain/season-travel";

const seasonInput=z.object({travel:z.unknown().optional(),personal:z.unknown().optional(),source:z.enum(["school","student"]).optional(),sprint:SprintSchema.optional(),action:z.enum(["travel","personal","repair","schoolList","planSave","sprint","calendar","scan","draft","approve","return","move","submit","accept","redo","preview","stage","effort","endorse","revise","stamp"]),
 id:z.string().uuid().optional(),rev:z.number().int().nonnegative(),calendar:CalendarSchema.optional(),draft:draftSchema.optional(),
 task:z.string().max(100).optional(),index:z.number().int().min(0).max(3).optional(),date:DaySchema.optional(),
 text:z.string().trim().max(600).default(""),photos:z.array(z.object({name:z.string(),image:z.string()})).max(3).default([]),
 school:z.number().int().min(0).max(3).default(0),help:z.boolean().default(false)});
function seasonCheck(value:unknown,message:string):asserts value{if(!value)throw new HomeworkError(409,message)}
const seasonRecognition=z.object({work:z.array(z.object({title:z.string(),unit:z.enum(["页","篇","次","项","课","题"]),from:z.number().int(),count:z.number().int(),batch:z.number().int(),minutes:z.number().int(),oral:z.boolean(),due:z.string().nullable(),dates:z.array(z.string())})),off:z.array(z.string()),notes:z.string()});
const seasonSchedule=z.object({
 arrangements:z.array(z.object({index:z.number().int(),batch:z.number().int().nullable(),minutes:z.number().int().nullable(),dates:z.array(z.string())})),
 off:z.array(z.string()),notes:z.string()
});
const seasonInspected=z.object({complete:z.boolean(),reason:z.string().max(400)});
export class SeasonStore{
 readonly journal:DailyJournalStore;
 private execution?:HomeworkExecution;
 private busy=new Set<string>();
 constructor(private store:PracticeStore,ai?:()=>StructuredAI){
  this.journal=new DailyJournalStore(store.reading);
  if(ai)this.execution=new HomeworkExecution(store.homework,ai);
  this.db.exec(`CREATE TABLE IF NOT EXISTS school_seasons(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS school_season_photos(id TEXT PRIMARY KEY,season TEXT NOT NULL,sha TEXT NOT NULL,content BLOB NOT NULL,UNIQUE(season,sha));`);
 }
 private get reading(){return this.store.reading}
 private get db(){return this.reading.db}
 list():Season[]{return this.db.prepare("SELECT body FROM school_seasons").all().map(r=>JSON.parse(String(r.body)) as Season).sort((a,b)=>b.calendar.start.localeCompare(a.calendar.start))}
 // Only the exam view needs to resolve the full, current mistake set.
 private sprintProgress(list:Season[],today:string){
  const marks=this.store.db.prepare("SELECT mistake_id,date(updated_at,'+8 hours') AS day FROM mistake_review_marks").all();
  const days=new Map(marks.map(row=>[String(row.mistake_id),String(row.day)]));
  const valid=this.store.reviewStates(days.size?this.store.candidates().filter(q=>days.has(q.id)):[]);
  const reviewed=[...days].filter(([id])=>valid.get(id)?.view.reviewed).map(([,day])=>day);
  const receipts=this.db.prepare("SELECT count(*) n FROM practice_reward_receipts WHERE day BETWEEN ? AND ?");
  return Object.fromEntries(list.map(s=>{
   const {start,through:end}=sprintWindow(s.calendar,today);
   const review=reviewed.filter(day=>start<=day&&day<=end).length;
   const practice=Number(receipts.get(start,end)?.n);
   return [s.id,{review,practice}];
  }));
 }
 private paid(day:string){
  return Number(this.db.prepare("SELECT sum(points) n FROM ledger WHERE event_key IN (?,?)").get("homework:"+day,"homework-repair:"+day)?.n??0);
 }
 view(day:string,withProgress=false,settings=false):SeasonView{
  const today=this.reading.today(),weekStart=weekOf(day);
  const practice=Number(this.db.prepare("SELECT count(*) n FROM practice_reward_receipts WHERE day BETWEEN ? AND ?").get(weekStart,addDays(weekStart,6))?.n);
  const daily=this.paid(day);
  const list=this.list();
  const year=Number(day.slice(0,4))+(day.slice(5)>"08-30"?1:0);
  const selected=seasonForDay(list,settings&&year<=2099?year+"-07-01":day);
  if(selected?.rev===0&&!withProgress)list.push(selected);
  const dayAwards:Record<string,number>={};
  if(selected?.approved&&!withProgress&&!settings){
   const {home,end}=selected.calendar;
   const rows=this.db.prepare(`SELECT substr(event_key,-10) AS due,sum(points) AS total FROM ledger
    WHERE (event_key BETWEEN ? AND ? OR event_key BETWEEN ? AND ?) AND kind='homework'
    AND (label LIKE '%假每日计划奖励%' OR label LIKE '%假补作业卡%') GROUP BY due`)
    .all("homework:"+home,"homework:"+end,"homework-repair:"+home,"homework-repair:"+end);
   for(const r of rows)dayAwards[String(r.due)]=Number(r.total);
  }
  return {list,dayAwards,dailyDate:day,progress:withProgress&&list.length?this.sprintProgress(list,today):undefined,today,weekStart,practice,next:this.store.rewards.next(today),daily};
 }
 photo(id:string){
  const r=this.db.prepare("SELECT content FROM school_season_photos WHERE id=? UNION ALL SELECT content FROM daily_journal_photos WHERE id=?").get(id,id);
  if(!r)throw new HomeworkError(404,"照片不存在。");
  return Buffer.from(r.content as Uint8Array);
 }
 private current(id:string,rev:number){
  const list=this.list();
  const fallback=summerById(id);
  const s=list.find(x=>x.id===id)??(fallback&&seasonForDay(list,fallback.calendar.start));
  seasonCheck(s?.id===id&&s.rev===rev,"这份计划已更新，请刷新后再操作。");
  return s;
 }
 private write(s:Season,actor:string,action:string){
  s.rev++;
  this.db.prepare("INSERT OR REPLACE INTO school_seasons VALUES(?,?,?)").run(s.id,s.rev,JSON.stringify(s));
  this.reading.audit(actor,"season-"+action,s.id+":"+s.rev);
 }
 async change(raw:unknown,viewer:Viewer){
  const p=seasonInput.parse(raw),parent=isParent(viewer),today=this.reading.today(),actor=viewer.id;
  if(["calendar","approve","return","accept","redo","endorse","revise"].includes(p.action)&&!parent)throw new HomeworkError(403,"请家长登录后确认。");
  if(p.action==="calendar"){
   const c=p.calendar;seasonCheck(c,"请补齐日期。");
   return this.reading.transaction(()=>{
    const s:Season=p.id?this.current(p.id,p.rev):{id:randomUUID(),rev:0,calendar:c,tasks:[],scans:[],stamps:{},previews:{},claims:{},off:[],approved:false};
    seasonCheck(c.kind===s.calendar.kind,"请分别设置寒假和暑假。");
    const year=Number(c.start.slice(0,4));
    if(c.kind==="暑假"){
     const fixed=annualSummer(year).calendar;
     seasonCheck(c.start===s.calendar.start&&c.home===fixed.home&&c.start===fixed.start&&c.end===fixed.end&&c.back===fixed.back,"暑假固定为每年 7 月 1 日至 8 月 30 日。");
    }else{
     for(let y=Number(c.home.slice(0,4));y<=Number(c.back.slice(0,4));y++){
      seasonCheck(c.home>y+"-08-30"||c.back<=y+"-07-01","寒假安排不能与每年 7 月 1 日至 8 月 30 日的暑假重叠。");
     }
    }
    seasonCheck(!this.list().some(x=>x.id!==s.id&&c.home<x.calendar.back&&x.calendar.home<c.back),"两个假期的日期不能重叠。");
    if(s.approved){
     seasonCheck(s.tasks.every(t=>t.done||canPlan(c,t.date,s.off)),"请先移走这天尚未完成的任务，再设休息或返校。");
     seasonCheck((["deadlines","prizes","daily","dailyEarly","dailyLate","dailyLater","early","preview"] as const).every(k=>JSON.stringify(c[k])===JSON.stringify(s.calendar[k])),"计划确认后阶段截止和假期奖励已锁定。");
    }
    seasonCheck(!s.proposed,"请先处理待确认的试排计划。");
    seasonCheck(!s.events?.some(e=>e.date<c.home||e.date>c.end),"请先调整假期范围外的单次安排。");
    seasonCheck(!s.trips?.some(t=>t.start<c.home||t.end>c.end),"请先调整旅行日期，保留已有日志。");
    s.calendar=c;this.write(s,actor,p.action);return this.view(today);
   });
  }
  seasonCheck(p.id,"请选择假期。");
  const id=p.id,s=this.current(id,p.rev),c=s.calendar,r=s.frozen??c,idx=p.index??0;
  const task=s.tasks.find(x=>x.id===p.task);
  if(today>=c.back&&["scan","schoolList","planSave","draft","move"].includes(p.action))throw new HomeworkError(409,"这次假期已结束，可以回看原有记录。");
  const photos=p.photos.length?parsePracticeUpload({photos:p.photos}):[];
  const images:AIImage[]=photos.map((x,i)=>({fileId:(i<p.school?"school-":"student-")+i,mimeType:"image/jpeg",base64:x.bytes.toString("base64")}));
  const canWork=seasonActive(c,today);
  let scan:Season["draft"],proof:z.infer<typeof seasonInspected>|undefined;
  if(p.action==="scan"||p.action==="submit"&&photos.length&&!p.help){
   if(p.action==="submit")seasonCheck(canWork&&task&&!task.done&&!task.pending,"任务已更新或今天还未进入假期。");
   else{
    seasonCheck(!s.proposed,"请先处理待确认的计划。");
    seasonCheck(images.length&&p.school<=images.length,"请选择作业清单或计划照片。");
    seasonCheck(!p.source||p.school===(p.source==="school"?images.length:0),"请分开选择作业清单和手写计划。");
    seasonCheck(p.source||!s.planning,"请刷新后分开录入清单和计划。");
    if(p.source==="student")seasonCheck(s.draft&&s.planning!=="school","请先核对学校布置的作业。");
    if(p.draft&&s.draft&&p.source==="student")seasonCheck(sameSchoolWork(s.draft,p.draft),"作业清单有变化，请重新核对。");
    seasonCheck(!photos.some(x=>this.db.prepare("SELECT 1 FROM school_season_photos WHERE season=? AND sha=?").get(id,x.sha)),"这张照片已经保存过，请直接查看原图或换一张。");
   }
   seasonCheck(!this.busy.has(id),"正在核对照片，请稍等。");
   this.busy.add(id);
   try{
    const ai=this.execution?.forJob(undefined,undefined,{date:today,title:p.action==="scan"?"假期计划整理":"假期作业完成检查",runId:"season:"+randomUUID()});
    if(p.action==="scan"){
     seasonCheck(ai,"暂时无法识别，可手动排计划。");
     if(p.source==="student"&&s.draft){
      const base=p.draft??s.draft;
      const data=await ai.run("season_plan",seasonSchedule,{mode:"student",calendar:c,schoolWork:base.work.map((w,index)=>({index,...w})),notes:p.text},images);
      const pace=new Map(data.arrangements.map(row=>[row.index,row]));
      seasonCheck(pace.size===data.arrangements.length&&[...pace.keys()].every(i=>!!base.work[i]),"请核对计划中的作业名称。");
      const work=base.work.map((w,i)=>{
       const row=pace.get(i);
       return row?{...w,batch:row.batch??w.batch,minutes:row.minutes??w.minutes,dates:row.dates.length?[...row.dates].sort():w.dates}:w;
      });
      const missing=work.filter((_,i)=>!pace.has(i)).map(w=>w.title);
      const notes=[missing.length?"请自己安排："+missing.join("、"):"",data.notes].filter(Boolean).join("。").slice(0,800);
      scan=draftSchema.parse({work,off:[...new Set([...base.off,...data.off])].sort(),notes});
     }else{
      const data=await ai.run("season_plan",seasonRecognition,{mode:p.source??"legacy",calendar:c,schoolPhotos:p.school,previous:p.source?null:s.draft??null,notes:p.text},images);
      scan=draftSchema.parse(data);
      if(p.source==="school"){
       const base=p.draft??s.draft;
       scan=draftSchema.parse({...scan,work:[...(base?.work??[]),...scan.work],off:base?.off??[],notes:[base?.notes,scan.notes].filter(Boolean).join("。").slice(0,800)});
      }
     }
    }else if(ai)proof=await ai.run("season_check",seasonInspected,{task:task!.title},images);
   }catch(e){
    if(p.action==="scan")throw new HomeworkError(409,"本次没有读清计划。照片仍在选择区，可重试或手动填写。");
    proof={complete:false,reason:"自动检查未完成，照片已收到，请家长核对。"};
   }finally{this.busy.delete(id)}
  }
  return this.reading.transaction(()=>{
   this.current(id,p.rev);
   let earned=0;
   const savePhotos=(travel=false)=>{
    const bucket=travel?"travel:"+id:id;
    const used=Number(this.db.prepare("SELECT coalesce(sum(length(content)),0) n FROM school_season_photos").get()?.n);
    seasonCheck(used+photos.reduce((a,b)=>a+b.bytes.length,0)<=500*1024*1024,"假期照片空间已满，请家长整理。");
    return photos.map(photo=>{
     const old=this.db.prepare("SELECT id FROM school_season_photos WHERE season=? AND sha=?").get(bucket,photo.sha);
     if(old)return String(old.id);
     const key=randomUUID();this.db.prepare("INSERT INTO school_season_photos VALUES(?,?,?,?)").run(key,bucket,photo.sha,photo.bytes);return key;
    });
   };
   const award=(key:string,n:number,label:string,kind="homework",date=today)=>{
    earned+=this.reading.award(key,date,n,label,kind,actor);
   };
   const finish=(t:PlanTask)=>{
    const day=t.received||today;
    t.done=day;t.pending=false;t.help=undefined;
    const due=planDay(t);
    earned+=creditSeasonDay(this.reading,s,due,actor);
   };
   switch(p.action){
    case "travel":{
     const change=p.travel as {type?:string;archived?:boolean}|undefined;
     if(!parent&&(change?.type==="discardJournal"||change?.archived===true))throw new HomeworkError(403,"请家长登录后删除已保留的手记或日志。");
     const before=new Set(travelPhotos(s));
     try{changeTravel(s,p.travel,savePhotos(true),randomUUID,this.reading.now())}catch(e){throw new HomeworkError(409,(e as Error).message)}
     const retained=new Set(travelPhotos(s));
     for(const key of before)if(!retained.has(key))this.db.prepare("DELETE FROM school_season_photos WHERE season=? AND id=?").run("travel:"+id,key);
     break;
    }
    case "personal":{
     let due:string|undefined;
     try{due=changePersonal(s,p.personal,today,randomUUID)}catch(e){throw new HomeworkError(409,(e as Error).message)}
     if(due)earned+=creditSeasonDay(this.reading,s,due,actor);
     break;
    }
    case "repair":{
     const due=p.date;
     seasonCheck(due&&seasonActive(c,due),"请选择本假期的计划日。");
     const delta=repairDifference(s,due,today,this.paid(due));
     seasonCheck(delta>0,"请先补齐当天的"+c.kind+"作业和提升任务。仅可在本假期内补一次有差额的日奖。");
     earned+=creditSeasonDay(this.reading,s,due,actor);
     award("homework-repair:"+due,delta,c.kind+"补作业卡 · "+due.slice(5));
     (s.repairs??={})[due]=delta;
     break;
    }
    case "scan":{
     seasonCheck(!s.proposed&&scan,"请先处理现有计划。");
     const ids=savePhotos();
     ids.forEach((key,i)=>(s.scanKinds??={})[key]=i<p.school?"school":"student");
     s.scans=[...new Set([...s.scans,...ids])];s.draft=scan;
     if(p.source)s.planning=p.source;
     break;
    }
    case "schoolList":
     seasonCheck(!s.proposed&&p.draft,"请先核对学校作业。");
     s.draft=p.draft;s.planning="student";break;
    case "planSave":case "draft":{
     seasonCheck(p.draft&&!s.proposed,"请先处理现有计划。");
     const draft=p.draft;
     if(s.planning&&s.draft){
      seasonCheck(s.planning!=="school"&&sameSchoolWork(s.draft,draft),"作业总量有变化，请先核对作业清单。");
     }
     if(p.action==="planSave"){s.draft=draft;s.planning="review";break}
     seasonCheck(!draft.off.some(d=>!seasonActive(c,d)||s.tasks.some(t=>t.date===d&&!t.done)),"请核对休息日，已安排作业的日期需先换一天。");
     const off=[...new Set([...s.off,...draft.off])];
     let built;
     try{built=buildPlan(c,{...draft,off},s.tasks,today>c.home?today:c.home)}catch(e){throw new HomeworkError(409,(e as Error).message)}
     seasonCheck(!built.tasks.some(t=>s.claims[t.stage]!==undefined),"请把新增作业排在尚未领奖的阶段。");
     s.proposed=built.tasks;s.draft=draft;break;
    }
    case "return":seasonCheck(s.proposed,"没有待确认的计划。");delete s.proposed;s.planning="student";break;
    case "approve":
     seasonCheck(s.proposed&&s.draft,"请先提交试排计划。");
     seasonCheck(!s.proposed.some(t=>s.claims[t.stage]!==undefined),"本阶段已经领奖，请返回修改日期。");
     s.tasks.push(...s.proposed);s.off=[...new Set([...s.off,...s.draft.off])];s.approved=true;s.frozen??=c;
     delete s.proposed;delete s.draft;delete s.planning;break;
    case "move":{
     seasonCheck(task&&!task.done&&!task.pending&&p.date&&p.date>=today&&canPlan(c,p.date,s.off),"请选择可用的学习日，只能移动尚未提交的任务。");
     seasonCheck(!task.due||p.date<=task.due,"超过学校规定的截止日期。");
     seasonCheck(!s.proposed,"请先处理待确认的计划。");
     const load=s.tasks.filter(t=>t!==task&&t.date===p.date).reduce((a,t)=>a+t.minutes,task.minutes);
     seasonCheck(load<=c.minutes||parent,"当天任务较多，请换一天或请家长调整。");
     movePlanTask(task,p.date,today);break;
    }
    case "submit":
     seasonCheck(canWork&&task&&!task.done&&!task.pending,"当前无法提交这项任务。");
     seasonCheck(task.oral||photos.length||p.help||parent,"请拍下这项作业，或选择需要帮助。");
     task.photos=savePhotos();
     seasonCheck(!task.photos.some(id=>s.scans.includes(id)),"这是清单或计划照片，请上传实际完成的作业。");task.received=today;
     task.note=proof?.reason||p.text;
     if(p.help||(!task.oral&&!proof?.complete&&!(!photos.length&&parent))){
      task.pending=true;task.help=p.help?"需要帮助":proof?.reason||"照片已收到，请家长核对。";
     }else finish(task);
     break;
    case "accept":case "redo":
     seasonCheck(task?.pending&&!task.done,"这项任务已经处理。");
     if(p.action==="accept")finish(task);
     else{task.pending=false;task.note=p.text||"请补充这项作业。";delete task.received;delete task.help;}
     break;
    case "preview":
     seasonCheck(canWork&&p.text.length>=2&&!s.previews[today],"请写下预习内容，每天只能记一次。");
     seasonCheck(seasonWeekly(s,today)<2&&Object.keys(s.previews).length<8,"本周或假期的预习奖励已达上限。");
     s.previews[today]=p.text;award("season:"+id+":preview:"+today,r.preview,"下学期预习");break;
    case "stage":{
     const info=stageInfo(s,idx);
     seasonCheck(currentStage(s)===idx&&info.ready,"请先完成当前阶段，每一站只领一次。");
     s.claims[idx]=info.points;award("season:"+id+":stage:"+idx,info.points,c.kind+"第 "+(idx+1)+" 站"+(info.early?" · 提前完成":""));break;
    }
    case "sprint":
     seasonCheck(p.sprint,"请先设置冲刺目标。");
     seasonCheck(!sprintWindow(c,today).closed,"这次冲刺已结束。");
     s.sprint=p.sprint;break;
    case "effort":
     seasonCheck(today>=examStart(c)&&!s.stamps[idx]?.approved&&p.text,"请先记下这次的收获。");
     seasonCheck(idx!==3||c.exams.every(e=>e.finished||e.confirmed&&today>e.end),"各科考完后再做期末回顾。");
     s.stamps[idx]={text:p.text};break;
    case "revise":case "endorse":{
     const stamp=s.stamps[idx];seasonCheck(stamp&&!stamp.approved,"这枚章已经处理。");
     if(p.action==="revise")stamp.returned=p.text||"再补充一点你的收获吧。";
     else{stamp.approved=true;stamp.message=p.text||c.exams[idx]?.letter||"谢谢你认真回顾这一学期！";delete stamp.returned;}
     break;
    }
    case "stamp":{
     const stamp=s.stamps[idx];seasonCheck(stamp?.approved&&!stamp.claimed,"家长确认后才能领取，每枚章只领一次。");
     stamp.claimed=true;award("season:"+id+":stamp:"+idx,idx===3?c.reflection:c.effort,idx===3?"期末回顾":"期末努力章 · "+["英语","语文","数学"][idx],"exam_goal");break;
    }
   }
   this.write(s,actor,p.action);return {...this.view(today,["sprint","effort","revise","endorse","stamp"].includes(p.action)),earned};
  });
 }
}
