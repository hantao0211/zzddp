"use client";
import {useState,type ReactNode} from "react";
import {CalendarDays,ChevronRight,Footprints} from "lucide-react";
import {holidayGoals,type GoalPeriod} from "@/domain/season-goals";
import type {Season,SeasonView} from "@/domain/season";
import css from "./season-journal.module.css";

const md=(date:string)=>date.slice(5).replace("-","/");
const periods=[["day","日目标"],["week","周目标"],["month","月目标"]] as const;

export function HolidayGoals({s,v,day,selectDay,children}:{s:Season;v:SeasonView;day:string;selectDay?:(d:string)=>void;children:ReactNode}){
 const [period,set]=useState<GoalPeriod>("day");
 const g=holidayGoals(s,day,period,v.dayAwards);
 const labels=[s.calendar.kind+"作业","提升任务"];
 const remaining=g.total-g.done;
 return <section className={css.goals} aria-label="假期目标">
  <div className={css.periods} role="group" aria-label="目标范围">
   {periods.map(([key,name])=><button key={key} type="button" aria-pressed={key===period} onClick={()=>set(key)}>{name}</button>)}
  </div>
  <div className={css.row}>
   <strong><CalendarDays size={16}/> {g.start===g.end?md(day):md(g.start)+" – "+md(g.end)}</strong>
   <b className={css.ok}>{!g.total?"没有安排任务":!remaining?"全部完成啦！":g.done+" / "+g.total+" 项完成"}</b>
  </div>
  {!!g.total&&<div className={css.goalLines}>{[g.school,g.extra].map(({done,total},i)=>
   <div key={i}><div className={css.row}><span>{labels[i]}</span><b>{total?done+" / "+total:"未安排"}</b></div>
    {!!total&&<progress aria-label={labels[i]} value={done} max={total}/>}</div>)}</div>}
  {period==="day"?<>
   {g.next&&<p className={css.next}>下一项 · {g.next.title}</p>}
   {!!g.pending&&<small>{g.pending} 项已交，等家长核对，不用重复提交。</small>}
   {children}
  </>:<>
   <div className={css.row}><span>日奖{g.paidDays?"达成 "+g.paidDays+" 天":""}</span>
    {g.points?<b className={css.points}><Footprints size={16}/>累计 +{g.points} 个小脚步</b>:<small>暂无日奖到账</small>}</div>
   {!!g.days.length&&<details key={period}><summary>查看{period==="week"?"本周":"本月"}任务 · {g.days.length} 天</summary>
    {g.days.map(d=><button type="button" className={css.goalDay} key={d.date} onClick={()=>{set("day");if(d.date!==day)selectDay?.(d.date)}}>
     <b>{md(d.date)}</b><span>{d.items.map(x=>(x.done?"✓ ":x.pending?"待核对 · ":"")+x.title).join("、")||"原计划日"}</span>
     <small>{d.items.length?d.done+"/"+d.items.length:""}{d.points>0&&" · +"+d.points}</small><ChevronRight size={15}/></button>)}
   </details>}
  </>}
 </section>
}
