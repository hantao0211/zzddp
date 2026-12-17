import {changeTravel} from "./season-travel";
import {changePersonal,repairDifference,planDay,seasonDayResult,movePlanTask,CalendarSchema,buildPlan,canPlan,currentStage,draftSchema,emptyWork,defaultSummerCalendar,sameSchoolWork,seasonActive,seasonWeekly,stageInfo,type Season} from "./season";

export type Trial={season:Season;daily:Record<string,number>;points:number};
export function summerTrial(sample=false):Trial{
 const calendar=defaultSummerCalendar(2026);
 const season:Season={id:"trial",rev:0,calendar,tasks:[],scans:[],stamps:{},previews:{},claims:{},off:[],approved:false};
 if(sample){
  const work=[
   {...emptyWork(),title:"英语朗读",unit:"篇" as const,oral:true,dates:["2026-07-01"]},
   {...emptyWork(),title:"数学暑假作业",count:4,batch:2,dates:["2026-07-22","2026-08-11"]}
  ];
  season.tasks=buildPlan(calendar,{work,notes:"",off:[]}).tasks;
  season.approved=true;
 }
 return {season,daily:{},points:0};
}

function check(ok:unknown,message:string):asserts ok{if(!ok)throw Error(message)}

// Only local actions are supported. Never replay a trial action against a family account.
export function trialChange(state:Trial,day:string,action:string,data:Record<string,unknown>={},photos:string[]=[]):Trial{
 const next=structuredClone(state),s=next.season,c=s.calendar;
 check(seasonActive(c,day),"请选择 2026 年 7 月 1 日至 8 月 30 日的日期。");
 const task=s.tasks.find(t=>t.id===data.task);
 const text=String(data.text??"").trim();
 const settle=(due:string)=>{
  const result=seasonDayResult(s,due,day);
  if(result.complete&&next.daily[due]===undefined){next.daily[due]=result.points;next.points+=result.points}
 };
 const finish=()=>{
  check(task,"请先选择作业。");
  task.done=task.received||day;task.pending=false;delete task.help;
  settle(planDay(task));
 };
 switch(action){
  case "travel":changeTravel(s,data.travel,photos,()=>crypto.randomUUID());break;
  case "personal":{
   const due=changePersonal(s,data.personal,day,()=>crypto.randomUUID());
   if(due)settle(due);
   break;
  }
  case "repair":{
   const due=String(data.date);
   const delta=repairDifference(s,due,day,next.daily[due]??0);
   check(delta,"请先补完两项，且每个计划日只能用一张卡。");
   (s.repairs??={})[due]=delta;next.daily[due]=(next.daily[due]??0)+delta;next.points+=delta;break;
  }
  case "trialCalendar":{
   check(!s.personal?.length&&!s.draft&&!s.approved&&!s.proposed&&!Object.keys(s.previews).length,"已有试用记录，请先重新开始。");
   const calendar=CalendarSchema.parse(data.calendar);
   check(calendar.kind===c.kind&&calendar.start===c.start&&calendar.end===c.end&&calendar.home===c.home&&calendar.back===c.back,"试用仅限 2026 年 7 月 1 日至 8 月 30 日。");
   s.calendar=calendar;break;
  }
  case "scan":{
   const source=data.source;
   check(!s.proposed&&photos.length&&(source==="school"||source==="student"),"请先选择照片。");
   for(const url of photos){s.scans.push(url);(s.scanKinds??={})[url]=source}
   s.draft=data.draft?draftSchema.parse(data.draft):s.draft??{work:[emptyWork()],off:[],notes:""};
   s.planning=source;break;
  }
  case "schoolList":case "planSave":case "draft":{
   check(!s.proposed,"请先核对现有计划。");
   const draft=draftSchema.parse(data.draft);
   if(action==="schoolList"){s.draft=draft;s.planning="student";break}
   check(s.draft&&sameSchoolWork(s.draft,draft),"请先核对作业清单。");
   s.draft=draft;s.planning="review";
   if(action==="planSave")break;
   check(draft.off.every(d=>seasonActive(c,d)&&!s.tasks.some(t=>t.date===d&&!t.done)),"请核对休息日。");
   s.proposed=buildPlan(c,{...draft,off:[...s.off,...draft.off]},s.tasks,day).tasks;
   check(s.proposed.every(t=>s.claims[t.stage]===undefined),"请把新增作业排在尚未领奖的阶段。");
   break;
  }
  case "return":
   check(s.proposed,"没有待确认的计划。");delete s.proposed;s.planning="student";break;
  case "approve":
   check(s.draft&&s.proposed&&s.proposed.every(t=>s.claims[t.stage]===undefined),"请核对计划和阶段。");
   s.tasks.push(...s.proposed);s.approved=true;s.off=[...new Set([...s.off,...s.draft.off])];
   delete s.proposed;delete s.planning;delete s.draft;break;
  case "move":{
   const date=String(data.date);
   check(task&&!task.done&&!task.pending&&!s.proposed&&date>=day&&canPlan(c,date,s.off)&&(!task.due||date<=task.due),"请选择截止前可用的学习日。");
   movePlanTask(task,date,day);break;
  }
  case "submit":
   check(task&&!task.done&&!task.pending,"这项作业已经提交。");
   task.received=day;task.photos=photos;task.note=text;
   if(data.help||(!task.oral&&photos.length)){
    task.pending=true;task.help=data.help?"需要帮助":"试用照片仅在本页预览，请模拟家长核对。";
   }else finish();
   break;
  case "accept":case "redo":
   check(task?.pending&&!task.done,"这项作业已经处理。");
   if(action==="accept")finish();
   else{task.pending=false;task.note=text||"请补充这项作业。";delete task.received;delete task.help}
   break;
  case "preview":
   check(text.length>=2&&!s.previews[day]&&seasonWeekly(s,day)<2&&Object.keys(s.previews).length<8,"请核对预习内容和本周次数。");
   s.previews[day]=text;next.points+=c.preview;break;
  case "stage":{
   const i=currentStage(s);
   check(i!==undefined&&i===data.index&&stageInfo(s,i).ready,"当前阶段还不能领取。");
   s.claims[i]=stageInfo(s,i).points;next.points+=s.claims[i];break;
  }
  default:throw Error("试用中不支持这项操作。");
 }
 s.rev++;
 return next;
}
