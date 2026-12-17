import {useState} from "react";
import {BedDouble,ChevronRight,Map as MapIcon,X} from "lucide-react";
import {tripItinerary,type ItineraryDay} from "@/domain/trip-itinerary";
import {travelEntries,type HolidayTrip} from "@/domain/season-travel";
import {TripDialog} from "./trip-dialog";
import css from "./trip-reader.module.css";

const md=(d:string)=>d.slice(5).replace("-","/");
function DayPlan({item}:{item:ItineraryDay}){
 return <span className={css.dayPlan}>
  {item.activities.map((line,i)=><span key={i}>{line}</span>)}
  {!!item.stays.length&&<small><BedDouble size={16}/> 入住 · {item.stays.join("、")}</small>}
  {!item.activities.length&&!item.stays.length&&<small>这天没有单独安排行程</small>}
 </span>
}

export function Itinerary({trip,day,editing,selectDay}:{trip:HolidayTrip;day:string;editing:boolean;selectDay?:(d:string)=>void}){
 const [open,setOpen]=useState(false);
 const {days,notes,scheduled}=tripItinerary(trip.start,trip.end,trip.plan);
 const current=days.find(d=>d.date===day);
 if(!current)return null;
 function choose(date:string){
  setOpen(false);
  if(date!==day)selectDay?.(date);
 }
 return <>
  <div className={css.today}>
   <div className={css.dayStamp}>
    <b>第{current.number}天</b>
    <time dateTime={day}>{md(day)}</time>
   </div>
   <div className={css.dayBody}>
    <div className={css.dayHeading}>
     <h4>当天行程</h4>
     <button type="button" className={css.routeBar} aria-haspopup="dialog" disabled={editing} onClick={()=>setOpen(true)}>
      总行程 <ChevronRight size={16}/>
     </button>
    </div>
    {scheduled||!notes.length?<DayPlan item={current}/>:<p>{notes.join("\n")}</p>}
   </div>
  </div>
  {open&&<TripDialog label="总行程" close={()=>setOpen(false)}>
   <header className={css.toolbar}>
    <h2><MapIcon size={19}/> 总行程</h2>
    <button type="button" aria-label="关闭总行程" onClick={()=>setOpen(false)}><X size={21}/></button>
   </header>
   <div className={css.timeline}>
    <p>{trip.title} · {days.length} 天</p>
    {days.map(item=>{
     const count=travelEntries(trip.entries[item.date]).length;
     return <button type="button" key={item.date} aria-current={item===current?"date":undefined} onClick={()=>choose(item.date)}>
      <span className={css.stopDate}>{md(item.date)}<small>第{item.number}天</small></span>
      <span><DayPlan item={item}/>{count>0&&<small className={css.noteCount}>日志 {count} 条</small>}</span><ChevronRight size={16}/>
     </button>
    })}
    {!!notes.length&&<p>{notes.join("\n")}</p>}
   </div>
  </TripDialog>}
 </>
}
