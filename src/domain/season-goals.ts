import {addDays,weekOf} from "./growth-economy";
import type {Season} from "./season";

export type GoalPeriod="day"|"week"|"month";
type Item={title:string;done:boolean;pending?:boolean;extra:boolean};
export function holidayGoals(s:Season,day:string,period:GoalPeriod,awards:Record<string,number>={}){
 const monday=weekOf(day),first=day.slice(0,8)+"01";
 const monthEnd=addDays(addDays(first,31).slice(0,8)+"01",-1);
 const start=[s.calendar.home,period==="day"?day:period==="week"?monday:first].sort()[1];
 const end=[s.calendar.end,period==="day"?day:period==="week"?addDays(monday,6):monthEnd].sort()[0];
 const rows=new Map<string,Item[]>();
 function add(date:string,item:Item){
  if(date<start||date>end)return;
  if(!rows.has(date))rows.set(date,[]);
  rows.get(date)!.push(item);
 }
 for(const t of s.tasks)if(s.approved)add(t.date,{title:t.title,done:!!t.done,pending:t.pending,extra:false});
 for(const p of s.personal??[])for(const d of p.dates)add(d,{title:p.title,done:p.done.includes(d),extra:true});
 // Work follows the rescheduled date. Receipts stay with the original plan day.
 for(const d of Object.keys(awards))if(d>=start&&d<=end&&!rows.has(d))rows.set(d,[]);
 const days=[...rows.keys()].sort().map(date=>{
  const items=rows.get(date)!;
  return {date,items,done:items.filter(x=>x.done).length,points:awards[date]??0};
 });
 const all=days.flatMap(d=>d.items);
 function count(items:Item[]){return {done:items.filter(t=>t.done).length,total:items.length}}
 return {start,end,days,school:count(all.filter(t=>!t.extra)),extra:count(all.filter(t=>t.extra)),...count(all),
  points:days.reduce((n,d)=>n+d.points,0),paidDays:days.filter(d=>d.points>0).length,
  pending:all.filter(t=>t.pending&&!t.done).length,next:all.find(t=>!t.done&&!t.pending)};
}
