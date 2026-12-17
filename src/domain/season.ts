import {z} from "zod";
import {DaySchema as day} from "./calendar";
import {addDays,weekOf} from "./growth-economy";

export const modes=["学习","休息","返校","托班"] as const;
export const subjects=["英语","语文","数学"] as const;
const seasonPoints=z.number().int().min(0).max(100);
const seasonShort=z.string().trim().min(1).max(100);
const seasonTest=z.object({date:day,end:day,confirmed:z.boolean(),finished:z.boolean(),goal:seasonShort,letter:z.string().trim().max(160)});
export const CalendarSchema=z.object({
 kind:z.enum(["寒假","暑假"]),home:day,start:day,end:day,back:day,
 breaks:z.array(z.object({date:day,mode:z.enum(modes),note:z.string().max(80)})).max(140),
 deadlines:z.tuple([day,day,day]),prizes:z.tuple([seasonPoints,seasonPoints,seasonPoints]),early:seasonPoints,daily:seasonPoints,
 dailyEarly:seasonPoints.optional(),dailyLate:seasonPoints.optional(),dailyLater:seasonPoints.optional(),
 preview:seasonPoints,effort:seasonPoints,reflection:seasonPoints,minutes:z.number().int().min(10).max(240),
 exams:z.tuple([seasonTest,seasonTest,seasonTest])
}).superRefine((c,ctx)=>{
 const err=(message:string)=>ctx.addIssue({code:"custom",message});
 const [a,b,d]=c.deadlines;
 if(!(c.home<=c.start&&c.start<=a&&a<b&&b<d&&d<=c.end&&c.end<c.back&&c.back<=addDays(c.home,140)))err("请按居家、放假、三次截止、假期结束、开学的顺序安排，最多 140 天。");
 if(c.breaks.some(x=>x.date<c.home||x.date>=c.back)||new Set(c.breaks.map(x=>x.date)).size!==c.breaks.length)err("特别安排应在居家至开学前，每天只设置一次。");
 if(c.exams.some(x=>x.end<x.date||x.end>=c.back||x.date<addDays(c.home,-100)))err("请核对各科考期，结束日不能早于开始日。");
});
export type Calendar=z.infer<typeof CalendarSchema>;
export function newCalendar(kind:Calendar["kind"],start:string,end:string,home=start):Calendar{
 const length=Math.round((Date.parse(end)-Date.parse(start))/86400000);
 return {kind,start,end,home,back:addDays(end,1),breaks:[],deadlines:[addDays(start,Math.floor(length/3)),addDays(start,Math.floor(2*length/3)),addDays(end,-2)],prizes:[3,5,8],early:2,daily:2,dailyEarly:3,dailyLate:1,dailyLater:0,effort:2,reflection:5,preview:1,minutes:45,
 exams:subjects.map((_,i)=>({date:addDays(home,i?-4:-11),end:addDays(home,i?-3:-11),confirmed:false,finished:false,goal:["复习 5 个常错单词，隔天再拼一次","整理两组易混字，各造一句","讲懂 3 道容易漏单位的题"][i],letter:"认真回头看，你又多学会了一件事！"})) as Calendar["exams"]};
}
export function defaultSummerCalendar(year:number){
 const c=newCalendar("暑假",year+"-07-01",year+"-08-30");
 c.deadlines[2]=c.end;
 return c;
}
export const workSubjects=["语文","数学","英语","其他"] as const;
export const workSchema=z.object({title:seasonShort,subject:z.enum(workSubjects).optional(),unit:z.enum(["页","篇","次","项","课","题"]),from:z.number().int().min(1).max(9999),count:z.number().int().min(1).max(1000),batch:z.number().int().min(1).max(1000),minutes:z.number().int().min(1).max(180),oral:z.boolean(),due:day.nullable(),dates:z.array(day).max(140)});
export const draftSchema=z.object({work:z.array(workSchema).min(1).max(60),off:z.array(day).max(140),notes:z.string().max(800)});
export type Draft=z.infer<typeof draftSchema>;
export type Work=Draft["work"][number];
// A missing subject keeps automatic selection live while editing the title.
export function workSubject(w:Pick<Work,"title"|"subject">){
 if(w.subject)return w.subject;
 const name=w.title.trim();
 const named=subjects.filter(subject=>name.includes(subject));
 if(named.length)return named.length===1?named[0]:undefined;
 const matches=([
  ["语文",/生字|拼音|古诗|文言文|成语|汉字|语文园地|看图写话|字词默写/],
  ["数学",/口算|竖式|脱式|速算|计算题|应用题|解方程|小数乘除|乘法口诀/],
  ["英语",/英文|单词|词汇表|音标|自然拼读|英语听力|\b(?:english|phonics|unit\s*\d+|raz)\b/i]
 ] as const).filter(([,pattern])=>pattern.test(name));
 return matches.length===1?matches[0][0]:undefined;
}
export function workHeading(w:Pick<Work,"title"|"subject">){
 const subject=workSubject(w),name=w.title.trim();
 if(!subject||!name||name.includes(subject))return name;
 return subject+" · "+name;
}
export function emptyWork():Work{return {title:"",unit:"页",from:1,count:1,batch:1,minutes:15,oral:false,due:null,dates:[]}}
export type PlanTask={rewardDate?:string;subject?:Work["subject"];range?:{book:string;unit:string;from:number;to:number};id:string;title:string;date:string;stage:number;minutes:number;oral:boolean;due:string|null;done?:string;received?:string;photos?:string[];help?:string;note?:string;pending?:boolean};
export type Stamp={text:string;approved?:boolean;message?:string;claimed?:boolean;returned?:string};
export const SprintSchema=z.object({
 review:z.number().int().min(0).max(9999),
 practice:z.number().int().min(0).max(999)
}).refine(g=>g.review+g.practice>0,"至少选一个冲刺目标。");
export type Sprint=z.infer<typeof SprintSchema>;
export type PersonalPlan={id:string;title:string;dates:string[];done:string[];completedOn?:Record<string,string>};
export type HolidayEvent={id:string;date:string;title:string;done:boolean};
export type Season={archivedTrips?:import("./season-travel").HolidayTrip[];events?:HolidayEvent[];trips?:import("./season-travel").HolidayTrip[];personal?:PersonalPlan[];repairs?:Record<string,number>;planning?:"school"|"student"|"review";scanKinds?:Record<string,"school"|"student">;sprint?:Sprint;id:string;rev:number;calendar:Calendar;draft?:Draft;tasks:PlanTask[];frozen?:Calendar;scans:string[];stamps:Record<string,Stamp>;previews:Record<string,string>;claims:Record<string,number>;off:string[];approved:boolean;proposed?:PlanTask[]};
export type SeasonView={dayAwards?:Record<string,number>;dailyDate?:string;progress?:Record<string,Sprint>;list:Season[];today:string;weekStart:string;practice:number;next:number;daily:number;earned?:number};
export const seasonActive=(c:Calendar,day:string)=>day>=c.home&&day<c.back;
// A stable id lets the first real edit create the same season that the family viewed.
export const summerDay=(day:string)=>day.slice(5)>="07-01"&&day.slice(5)<="08-30";
const annualPrefix="f59f6778-5121-4d18-aec0-73640000";
export function annualSummer(year:number):Season{
 return {id:annualPrefix+year,rev:0,calendar:defaultSummerCalendar(year),tasks:[],scans:[],stamps:{},previews:{},claims:{},off:[],approved:false};
}
export function summerById(id:string){
 if(id.startsWith(annualPrefix)&&/^20\d\d$/.test(id.slice(annualPrefix.length)))return annualSummer(Number(id.slice(-4)));
}
export function seasonForDay(list:Season[],day:string){
 return list.find(s=>seasonActive(s.calendar,day))??(summerDay(day)?annualSummer(Number(day.slice(0,4))):undefined);
}
export function seasonMode(c:Calendar,date:string){
 return c.breaks.find(x=>x.date===date)?.mode??(date<c.start||date>c.end?"准备":"学习");
}
export const canPlan=(c:Calendar,d:string,off:string[])=>seasonActive(c,d)&&!off.includes(d)&&["学习","托班"].includes(seasonMode(c,d));
const personalAction=z.discriminatedUnion("type",[
 z.object({type:z.literal("event"),title:seasonShort,date:day}),
 z.object({type:z.literal("eventCheck"),id:z.string().uuid(),done:z.boolean()}),
 z.object({type:z.literal("eventRemove"),id:z.string().uuid()}),
 z.object({type:z.literal("add"),title:seasonShort,start:day,end:day,mode:z.enum(["once","daily","weekdays"])}),
 z.object({type:z.literal("check"),id:z.string().uuid(),date:day,done:z.boolean()}),
 z.object({type:z.literal("remove"),id:z.string().uuid()})
]);

// Return the scheduled day only for a new check-off. The server supplies the actual day.
export function changePersonal(s:Season,raw:unknown,today:string,newId:()=>string){
 const parsed=personalAction.safeParse(raw);
 if(!parsed.success)throw Error("请填写计划名称和有效日期。");
 const p=parsed.data,c=s.calendar,all=s.personal??[];
 if(today>=c.back)throw Error("假期已结束，可以回看原有计划。");
 // Reminders must never become learning tasks or trigger a daily award.
 if(p.type==="event"){
  const events=s.events??[];
  if(p.date<today||p.date<c.home||p.date>c.end)throw Error("请选择假期内今天或之后的日期。");
  if(events.some(e=>e.title===p.title&&e.date===p.date))throw Error("这一天已有同名安排。");
  if(events.length>=100)throw Error("本假期已有 100 条单次安排，请先整理。");
  s.events=[...events,{id:newId(),title:p.title,date:p.date,done:false}].sort((a,b)=>a.date.localeCompare(b.date));
  return;
 }
 if(p.type==="eventCheck"||p.type==="eventRemove"){
  const event=s.events?.find(e=>e.id===p.id);
  if(!event)throw Error("这项安排已更新，请刷新。");
  if(p.type==="eventRemove")s.events=s.events!.filter(e=>e!==event);
  else{
   if(today<event.date)throw Error("到了安排当天就能勾选完成。");
   event.done=p.done;
  }
  return;
 }
 if(p.type==="add"){
  if(p.start<today||p.start<c.home||p.end>c.end||p.start>p.end||p.mode==="once"&&p.start!==p.end)
   throw Error("请在假期内选择今天或之后的日期，结束日不能早于开始日。");
  const dates:string[]=[];
  for(let d=p.start;d<=p.end;d=addDays(d,1)){
   const weekday=new Date(d+"T00:00:00Z").getUTCDay();
   if(p.mode==="weekdays"&&(weekday===0||weekday===6))continue;
   if(canPlan(c,d,s.off))dates.push(d);
  }
  if(!dates.length)throw Error("这段时间没有可安排的学习日，请换个日期。");
  if(all.some(x=>x.title===p.title&&x.dates.some(d=>dates.includes(d))))throw Error("这几天已有同名计划，请核对日期。");
  if(all.length>=100)throw Error("本假期已有 100 条个人计划，请先整理。");
  s.personal=[...all,{id:newId(),title:p.title,dates,done:[]}];
  return;
 }
 const item=all.find(x=>x.id===p.id);
 if(!item)throw Error("这项计划已更新，请刷新。");
 if(p.type==="remove"){s.personal=all.filter(x=>x!==item);return}
 if(!item.dates.includes(p.date)||!seasonActive(c,today))throw Error("请在假期内勾选已安排的提升任务。");
 if(p.done===item.done.includes(p.date))return;
 if(!p.done){
  item.done=item.done.filter(d=>d!==p.date);
  if(item.completedOn)delete item.completedOn[p.date];
  return;
 }
 item.done.push(p.date);
 (item.completedOn??={})[p.date]=today;
 return p.date;
}
export const examStart=(c:Calendar)=>addDays(c.exams.map(e=>e.date).sort()[0],-28);
export const seasonWeekly=(s:Season,date:string)=>Object.keys(s.previews).filter(d=>weekOf(date)===weekOf(d)).length;
export function sprintWindow(c:Calendar,today:string){
 const start=examStart(c),plannedEnd=c.exams.map(e=>e.end).sort().at(-1)!;
 const tentative=c.exams.some(e=>!e.confirmed&&!e.finished);
 // An estimated date is a reminder, never proof that a subject is finished.
 const finished=c.exams.every(e=>e.finished||e.confirmed&&today>e.end);
 const end=finished||!tentative?plannedEnd:addDays(c.back,-1);
 return {start,plannedEnd,tentative,closed:finished||today>=c.back,through:today<end?today:end};
}
export type SprintActivity="review"|"practice";
// A child's schedule can change the pace, never the assigned work.
export function sameSchoolWork(a:Draft,b:Draft){
 const fixed=(d:Draft)=>d.work.map(w=>[w.title,w.subject,w.from,w.count,w.unit,w.due,w.oral]);
 return JSON.stringify(fixed(a))===JSON.stringify(fixed(b));
}
export function buildPlan(c:Calendar,d:Draft,existing:PlanTask[]=[],from=c.home){
 const days:string[]=[],tasks:PlanTask[]=[],warnings:string[]=[];
 const minutes=new Map<string,number>();
 for(const t of existing)minutes.set(t.date,(minutes.get(t.date)||0)+t.minutes);
 for(let date=from;date<=c.deadlines[2];date=addDays(date,1))if(canPlan(c,date,d.off))days.push(date);
 const seen=new Set<string>();
 for(const {range} of existing)if(range)for(let i=range.from;i<=range.to;i++)seen.add(range.book+"-"+range.unit+i);
 for(const [index,w] of d.work.entries()){
  const n=Math.ceil(w.count/w.batch);
  if(n+tasks.length>400)throw Error("计划超过 400 项，请调整每次的数量。");
  const heading=workHeading(w),subject=workSubject(w);
  const key=heading.replace(/\s/g,"");
  for(let i=w.from;i<w.from+w.count;i++){
   const id=key+"-"+w.unit+i;
   if(seen.has(id))throw Error(w.title+" 的第 "+i+w.unit+" 重复了，请核对范围。");
   seen.add(id);
  }
  if(w.dates.length>n)throw Error(w.title+" 指定的日期多于所需次数，请核对每次数量。");
  const available=days.filter(day=>!w.due||day<=w.due);
  if(!available.length)throw Error(w.title+" 截止前没有学习日，请调整休息日或截止日期。");
  if(w.dates.some(day=>!available.includes(day)))throw Error(w.title+" 的指定日遇到休息、返校或超过期限，请改期。");
  if(!w.dates.length&&n>available.length)warnings.push(w.title+" 有一天需做多份，可调整每次数量。");
  const dates=[...w.dates].sort();
  const last=dates.at(-1);
  const remaining=last?available.filter(day=>day>=last):available;
  // Reserve the child's explicit dates first, then distribute the remainder over the lightest days.
  for(let i=dates.length;i<n;i++){
   const score=(day:string)=>(minutes.get(day)||0)+dates.filter(a=>a===day).length*500;
   const pool=remaining.filter(day=>!dates.includes(day));
   const options=pool.length?pool:remaining;
   const min=Math.min(...options.map(score));
   const best=options.filter(day=>score(day)===min);
   const target=available[Math.floor(i*available.length/n)];
   dates.push(best.find(day=>day>=target)??best.at(-1)!);
  }
  dates.sort();
  dates.forEach((date,i)=>{
   const a=w.from+w.batch*i,b=Math.min(a+w.batch-1,w.from+w.count-1);
   const title=heading+" · 第 "+a+(a===b?"":"–"+b)+w.unit;
   const stage=c.deadlines.findIndex(t=>date<=t);
   if(existing.some(t=>t.title===title))throw Error(title+" 已在计划中。");
   tasks.push({subject,range:{book:key,unit:w.unit,from:a,to:b},id:(existing.length+index)+"-"+i,title,date,stage,minutes:w.minutes,oral:w.oral,due:w.due});
   minutes.set(date,(minutes.get(date)||0)+w.minutes);
  });
 }
 for(const [date,n] of minutes)if(n>c.minutes)warnings.push(date.slice(5)+" 已排 "+n+" 分钟，超过 "+c.minutes+" 分钟。");
 return {tasks:tasks.sort((a,b)=>a.date.localeCompare(b.date)),warnings};
}
// A late reschedule keeps the original daily deadline. Other days' work still counts.
export function movePlanTask(task:PlanTask,date:string,today:string){
 if(task.date<today)task.rewardDate??=task.date;
 task.date=date;
}
export const planDay=(t:PlanTask)=>t.rewardDate??t.date;

export function dailyRates(c:Calendar){
 return {dailyEarly:c.dailyEarly??(c.daily?3:0),daily:c.daily,dailyLate:c.dailyLate??(c.daily?1:0),dailyLater:c.dailyLater??0};
}
export const dayRateLabels={dailyEarly:"提前 1 天及以上",daily:"按时完成",dailyLate:"晚 1 天",dailyLater:"晚 2 天及以上"};
export function dailyTier(due:string,actual:string):keyof typeof dayRateLabels{
 return actual<due?"dailyEarly":actual===due?"daily":actual===addDays(due,1)?"dailyLate":"dailyLater";
}
// Each scheduled day is an independent award. Later review cannot move a valid submission.
export function seasonDayResult(s:Season,due:string,today:string){
 const group=s.approved?s.tasks.filter(t=>planDay(t)===due):[];
 const hasPlan=group.length>0;
 const planDone=hasPlan&&group.every(t=>t.done);
 const extra=(s.personal??[]).filter(item=>item.dates.includes(due));
 const hasExtra=extra.length>0;
 const extraDone=hasExtra&&extra.every(item=>item.done.includes(due));
 const complete=planDone&&extraDone;
 // Older check-offs only stored the scheduled date and never allowed early completion.
 const actual=[...extra.map(item=>item.done.includes(due)?item.completedOn?.[due]??due:today),
  ...group.map(t=>t.done||t.received||today)].sort().at(-1)??today;
 const tier=dailyTier(due,actual);
 const points=hasPlan&&hasExtra?dailyRates(s.frozen??s.calendar)[tier]:0;
 return {hasPlan,planDone,hasExtra,extraDone,complete,actual,tier,points};
}
export function seasonCards(s:Season,today:string){
 const {start,end,kind}=s.calendar;
 const total=kind==="寒假"?2:3;
 return {total,available:today>=start&&today<=end?Math.max(0,total-Object.keys(s.repairs??{}).length):0};
}
export function repairDifference(s:Season,due:string,today:string,paid:number){
 const result=seasonDayResult(s,due,today);
 if(!result.complete||result.actual<=due||s.repairs?.[due]!==undefined||!seasonCards(s,today).available)return 0;
 return Math.max(0,(s.frozen??s.calendar).daily-Math.max(paid,result.points));
}
export function stageInfo(s:Season,i:number){
 const c=s.frozen??s.calendar,rows=s.tasks.filter(t=>t.stage===i);
 const count=rows.filter(t=>t.done).length,ready=count>0&&count===rows.length;
 const early=ready&&rows.every(t=>t.done!<c.deadlines[i]);
 return {count,total:rows.length,ready,early,points:c.prizes[i]+(early?c.early:0),deadline:c.deadlines[i]};
}
export function currentStage(s:Season){
 return [0,1,2].find(i=>s.tasks.some(t=>t.stage===i)&&s.claims[i]===undefined);
}
