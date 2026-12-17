import {addDays} from "./growth-economy";
import {canPlan,type Calendar,type Work} from "./season";

export type Schedule={mode:"daily"|"weekdays";start?:string;end?:string};

// Resolve shortcuts into the same explicit dates the child can select manually.
export function scheduleDates(calendar:Calendar,work:Work,from:string,off:string[],rule:Schedule){
 const deadline=calendar.deadlines[2];
 const high=work.due&&work.due<deadline?work.due:deadline;
 const start=rule.start||from,end=rule.end||high;
 const slots:string[]=[];
 // Iterate the bounded calendar, never a free-form input range.
 for(let d=from;d<=high;d=addDays(d,1)){
  if(d<start||d>end||!canPlan(calendar,d,off))continue;
  const weekday=new Date(d+"T00:00:00Z").getUTCDay();
  if(rule.mode==="weekdays"&&(weekday===0||weekday===6))continue;
  slots.push(d);
 }
 const count=work.batch>0?Math.ceil(work.count/work.batch):0;
 const dates=slots.slice(0,count);
 const suggested=slots.length?Math.ceil(work.count/slots.length):0;
 let error="";
 if(start>end)error="开始日不能晚于结束日。";
 else if(start<from||end>high)error="请选择可用范围内的日期。";
 else if(!slots.length)error="这段时间没有可用的学习日，请换个日期或安排方式。";
 else if(count>slots.length)error="需要 "+count+" 天，只有 "+slots.length+" 天可用。请增加每次数量或调整日期。";
 return {dates,error,suggested,high};
}
