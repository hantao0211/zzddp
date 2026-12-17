import test from "node:test";
import assert from "node:assert/strict";
import {buildPlan,emptyWork,newCalendar} from "../src/domain/season";
import {scheduleDates} from "../src/domain/season-schedule";

const from="2026-07-01";
const calendar=newCalendar("暑假",from,"2026-07-31");
const work={...emptyWork(),title:"暑假作业",count:28};
test("28 pages in a single daily selection, respecting breaks and skipping return days",()=>{
 const c=structuredClone(calendar);
 c.deadlines[2]="2026-07-30";c.breaks=[{date:"2026-07-10",mode:"返校",note:""}];
 const off=["2026-07-03"];
 const {dates,error}=scheduleDates(c,work,from,off,{mode:"daily"});
 assert.equal(error,"");assert.equal(dates.length,28);
 assert.equal(dates.at(-1),"2026-07-30");
 assert.ok(!dates.includes(off[0])&&!dates.includes("2026-07-10"));
 const result=buildPlan(c,{work:[{...work,dates}],off,notes:""});
 assert.deepEqual(result.tasks.map(t=>t.date),dates);
 assert.equal(result.tasks.at(-1)?.range?.to,28);
});
test("weekday shortage suggests a batch and never silently assigns weekends",()=>{
 const range={mode:"weekdays" as const,start:"2026-07-06",end:"2026-07-24"};
 const few=scheduleDates(calendar,work,from,[],range);
 assert.match(few.error,/只有 15 天/);assert.equal(few.suggested,2);
 const ok=scheduleDates(calendar,{...work,batch:few.suggested},from,[],range);
 assert.equal(ok.error,"");assert.equal(ok.dates.length,14);
 assert.equal(ok.dates[0],range.start);assert.equal(ok.dates.at(-1),"2026-07-23");
 assert.ok(ok.dates.every(day=>![0,6].includes(new Date(day).getUTCDay())));
});
test("respects school due date, last partial batch and simulation date",()=>{
 const w={...work,due:"2026-07-10",batch:5};
 const ok=scheduleDates(calendar,w,"2026-07-05",[],{mode:"daily"});
 assert.equal(ok.error,"");assert.equal(ok.dates.length,6);assert.equal(ok.dates.at(-1),w.due);
 for(const start of ["2026-06-30","2026-07-11"])assert.ok(scheduleDates(calendar,w,from,[],{mode:"daily",start}).error);
 assert.ok(scheduleDates(calendar,w,"2026-07-11",[],{mode:"daily"}).error);
});
