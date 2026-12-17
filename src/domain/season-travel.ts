import {z} from "zod";
import {DaySchema} from "./calendar";
import type {Season} from "./season";

export type TravelEntry={id?:string;createdAt?:string;title?:string;location?:string;text:string;photos:string[]};
// Keep the first entry in its original shape so older journals need no migration.
type TravelDay=TravelEntry&{more?:TravelEntry[]};
export function travelEntries(day?:TravelDay):TravelEntry[]{
 if(!day)return [];
 const {more=[],...first}=day;
 return [first,...more];
}
export type HolidayTrip={id:string;title:string;start:string;end:string;plan:string;entries:Record<string,TravelDay>};
const tripIdSchema=z.string().uuid();
const logFields={title:z.string().trim().max(60).optional(),location:z.string().trim().max(60).optional(),text:z.string().trim().max(1500),keep:z.array(z.string().max(160)).max(3)};
const travelLogFields={id:tripIdSchema,date:DaySchema,...logFields};
export const dailyChangeSchema=z.discriminatedUnion("type",[
 z.object({type:z.literal("append"),...logFields}).strict(),
 z.object({type:z.literal("log"),...logFields,entryId:tripIdSchema}).strict(),
 z.object({type:z.literal("erase"),entryId:tripIdSchema}).strict()
]);
export type DailyJournalView={day:string;today:string;rev:number;entries:TravelEntry[];prev?:string;next?:string};
const travelEntryKey=z.union([tripIdSchema,z.literal("original")]).optional();
const travelChangeSchema=z.discriminatedUnion("type",[
 z.object({type:z.literal("plan"),id:tripIdSchema.optional(),title:z.string().trim().min(1).max(60),start:DaySchema,end:DaySchema,plan:z.string().trim().max(1000)}),
 z.object({type:z.literal("remove"),id:tripIdSchema,keepJournal:z.literal(true).optional()}),
 z.object({type:z.literal("restore"),id:tripIdSchema}),
 z.object({type:z.literal("discardJournal"),id:tripIdSchema,confirmed:z.literal(true)}).strict(),
 z.object({type:z.literal("append"),...travelLogFields}),
 z.object({type:z.literal("log"),...travelLogFields,entryId:travelEntryKey}),
 z.object({type:z.literal("erase"),id:tripIdSchema,date:DaySchema,entryId:travelEntryKey,archived:z.literal(true).optional()})
]);
export const savedTripsForDay=(s:Season,day:string)=>(s.archivedTrips??[]).filter(trip=>trip.start<=day&&day<=trip.end);
// Photo cleanup must use all dates, even when the UI shows only one day.
export const travelPhotos=(s:Season)=>[...s.trips??[],...s.archivedTrips??[]].flatMap(t=>Object.values(t.entries).flatMap(travelEntries).flatMap(e=>e.photos));

export function changeTravel(s:Season,raw:unknown,photos:string[],makeId:()=>string,now=Date.now()){
 const parsed=travelChangeSchema.safeParse(raw);
 if(!parsed.success)throw Error("请检查旅行名称、日期和日志内容。");
 const p=parsed.data, trips=s.trips??=[];
 const fromArchive=p.type==="discardJournal"||(p.type==="erase"&&p.archived);
 const trip=(fromArchive?s.archivedTrips??[]:trips).find(x=>x.id===p.id);
 if(p.type!=="log"&&p.type!=="append"&&photos.length)throw Error("请在旅行日志里添加照片。");
 if(p.type==="discardJournal"||(p.type==="erase"&&p.archived)){
  if(!trip||trips.some(t=>t.id===p.id))throw Error("手记已更新，请刷新后再操作。");
  if(p.type==="discardJournal"){
   s.archivedTrips=s.archivedTrips!.filter(t=>t!==trip);
   return;
  }
  if(!p.entryId)throw Error("请选择要删除的那条日志。");
 }
 if(p.type==="restore"){
  const archived=s.archivedTrips??[],saved=archived.find(t=>t.id===p.id);
  if(!saved||trip)throw Error("这次行程已更新，请刷新后查看。");
  if(saved.start<s.calendar.home||saved.end>s.calendar.end)throw Error("原行程超出了当前假期范围，日志仍可查看。");
  if(trips.some(t=>t.start<=saved.end&&t.end>=saved.start))throw Error("原日期已有旅行计划，请先调整重叠行程。");
  s.trips=[...trips,saved].sort((a,b)=>a.start.localeCompare(b.start));
  s.archivedTrips=archived.filter(t=>t!==saved);
  return;
 }
 if(p.type==="plan"){
  if(p.id&&!trip)throw Error("找不到这次旅行。");
  if(p.start<s.calendar.home||p.end>s.calendar.end||p.start>p.end)throw Error("请在本假期内选择出发和返回日期。");
  if(trips.some(t=>t!==trip&&t.start<=p.end&&t.end>=p.start))throw Error("这几天已有旅行计划，请调整日期。");
  if(trip&&Object.keys(trip.entries).some(d=>d<p.start||d>p.end))throw Error("新日期没有覆盖已有日志，请保留记录所在的日期。");
  const updated={id:trip?.id??makeId(),title:p.title,start:p.start,end:p.end,plan:p.plan,entries:trip?.entries??{}};
  s.trips=[...trips.filter(t=>t!==trip),updated].sort((a,b)=>a.start.localeCompare(b.start));
  return;
 }
 if(!trip)throw Error("找不到这次旅行。");
 if(p.type==="remove"){
  if(Object.keys(trip.entries).length){
   if(!p.keepJournal)throw Error("行程已有日志，请刷新后选择保留日志并删除行程。");
   s.archivedTrips=[trip,...s.archivedTrips??[]];
  }
  s.trips=trips.filter(t=>t!==trip);
  return;
 }
 if(p.date<trip.start||p.date>trip.end)throw Error("请选择这次旅行范围内的日期。");
 const entries=travelEntries(trip.entries[p.date]);
 updateLogEntries(entries,p,photos,makeId,now);
 const [first,...more]=entries;
 if(!first)delete trip.entries[p.date];
 else trip.entries[p.date]=more.length?{...first,more}:first;
}

type LogChange=Extract<z.infer<typeof travelChangeSchema>,{type:"append"|"log"|"erase"}>|z.infer<typeof dailyChangeSchema>;
export function updateLogEntries(entries:TravelEntry[],p:LogChange,photos:string[],makeId:()=>string,now:number){
 const entryId=p.type==="append"?undefined:p.entryId;
 if(p.type!=="append"&&!entryId&&entries.length>1)throw Error("请刷新后选择要处理的那一条日志。");
 const index=p.type==="append"?-1:entries.findIndex(e=>!entryId||(e.id??"original")===entryId);
 if(index<0&&(entryId||p.type==="erase"))throw Error("找不到这条日志，请刷新后重试。");
 if(p.type==="erase")entries.splice(index,1);
 else{
  const previous=entries[index];
  if(p.keep.some(key=>!previous?.photos.includes(key)))throw Error("照片不属于这篇日志，请刷新后重试。");
  const all=[...p.keep,...photos];
  if(all.length>3||new Set(all).size!==all.length)throw Error("每条日志最多放 3 张不同的照片。");
  // Older clients do not send a title. Only an explicit empty title clears it.
  const title=p.title??previous?.title;
  if(!all.length&&!p.text&&!title)throw Error("写个标题、记一句话，或选一张照片吧。");
  const next:TravelEntry={...(previous??{id:makeId(),createdAt:new Date(now).toISOString()}),text:p.text,photos:all};
  if(title)next.title=title;
  else delete next.title;
  if(p.location)next.location=p.location;
  else if(p.location==="")delete next.location;
  if(previous)entries[index]=next;
  else entries.push(next);
 }
}
