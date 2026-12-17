import test from "node:test";
import assert from "node:assert/strict";
import {summerTrial,trialChange} from "../src/domain/season-trial";
import {emptyWork} from "../src/domain/season";

const first="2026-07-01",second="2026-07-22";
test("summer trial is isolated by session and date, without production actions",()=>{
 const a=summerTrial(true),b=summerTrial();
 for(const date of ["2026-06-30","2026-08-31","2026-12-16","2027-01-23"])
  assert.throws(()=>trialChange(a,date,"preview",{text:"学习预习"}));
 assert.throws(()=>trialChange(a,first,"calendar"));
 const c=trialChange(a,first,"preview",{text:"小数加法"});
 assert.equal(c.points,1);assert.equal(a.points,0);assert.deepEqual(b,summerTrial());
 assert.throws(()=>trialChange(c,first,"preview",{text:"再试一次"}));
 const d=trialChange(c,"2026-07-02","preview",{text:"小数减法"});
 assert.throws(()=>trialChange(d,"2026-07-03","preview",{text:"再试一次"}));
});
test("trial calendar changes stay in summer, respect breaks and lock after use",()=>{
 const a=summerTrial(),cal=a.season.calendar;
 const calendar={...cal,breaks:[{mode:"休息",note:"",date:first}],daily:3};
 const b=trialChange(a,first,"trialCalendar",{calendar});
 assert.equal(b.season.calendar.daily,3);assert.equal(a.season.calendar.daily,2);
 assert.throws(()=>trialChange(a,first,"trialCalendar",{calendar:{...cal,home:"2026-06-30"}}));
 const draft={work:[{...emptyWork(),title:"暑假作业"}],notes:"",off:[]};
 const c=trialChange(b,first,"schoolList",{draft});
 assert.throws(()=>trialChange(c,first,"trialCalendar",{calendar}));
 assert.equal(trialChange(c,first,"draft",{draft}).season.proposed?.[0].date,"2026-07-02");
});
test("school total, child schedule, return and parent approval",()=>{
 const draft={work:[{...emptyWork(),title:"假期作业",count:4,batch:2}],notes:"",off:[first]};
 let a=trialChange(summerTrial(),first,"scan",{source:"school"},["blob:local"]);
 assert.equal(a.season.scanKinds?.["blob:local"],"school");
 a=trialChange(a,first,"schoolList",{draft});
 assert.throws(()=>trialChange(a,first,"planSave",{draft:{...draft,work:[{...draft.work[0],count:2}]}}));
 a=trialChange(a,first,"planSave",{draft});
 a=trialChange(a,first,"draft",{draft});
 assert.equal(a.season.tasks.length,0);
 a=trialChange(a,first,"return");
 a=trialChange(a,first,"draft",{draft});
 a=trialChange(a,first,"approve");
 assert.equal(a.season.tasks.length,2);
 assert.ok(a.season.tasks.every(t=>t.date>first));
});
function withExtra(a:ReturnType<typeof summerTrial>,date:string){
 return trialChange(a,first,"personal",{personal:{type:"add",title:"额外练习",start:date,end:date,mode:"once"}});
}
function checkExtra(a:ReturnType<typeof summerTrial>,date:string,day=date){
 return trialChange(a,day,"personal",{personal:{type:"check",id:a.season.personal![0].id,date,done:true}});
}
test("daily and stage rewards are simulated once, early completion adds two",()=>{
 const a=checkExtra(withExtra(summerTrial(true),first),first),task=a.season.tasks[0].id;
 const b=trialChange(a,first,"submit",{task});
 assert.equal(b.points,2);
 assert.throws(()=>trialChange(b,first,"submit",{task}));
 const c=trialChange(b,first,"stage",{index:0});
 assert.equal(c.points,7);
 assert.throws(()=>trialChange(c,first,"stage",{index:0}));
 const d=trialChange(c,first,"submit",{task:c.season.tasks[1].id});
 assert.equal(d.points,7);
 const e=trialChange(a,"2026-07-21","submit",{task});
 assert.equal(trialChange(e,"2026-07-21","stage",{index:0}).points,3);
});
test("local photos wait for manual review and use submission day",()=>{
 let a=checkExtra(withExtra(summerTrial(true),second),second);
 const task=a.season.tasks[1].id;
 a=trialChange(a,second,"submit",{task},["blob:example"]);
 assert.equal(a.points,0);
 assert.throws(()=>trialChange(a,second,"move",{task,date:"2026-07-24"}));
 a=trialChange(a,second,"redo",{task});
 a=trialChange(a,second,"submit",{task},["blob:second"]);
 a=trialChange(a,"2026-07-23","accept",{task});
 assert.equal(a.daily[second],2);assert.deepEqual(a.season.tasks[1].photos,["blob:second"]);
 assert.throws(()=>trialChange(a,second,"accept",{task}));
});

test("summer includes August 30, late work progresses without daily points",()=>{
 const a=summerTrial(true);
 assert.equal(a.season.calendar.end,"2026-08-30");
 assert.equal(a.season.calendar.deadlines[2],"2026-08-30");
 const b=trialChange(a,"2026-08-30","submit",{task:a.season.tasks[0].id});
 assert.equal(b.points,0);assert.ok(b.season.tasks[0].done);
});
test("summer late completion, repair, and custom daily amounts",()=>{
 for(const [day,points] of [["2026-07-21",6],["2026-07-22",4],["2026-07-23",2],["2026-07-24",1]] as const){
  let a=withExtra(summerTrial(true),second);
  Object.assign(a.season.calendar,{dailyEarly:6,daily:4,dailyLate:2,dailyLater:1});
  a=trialChange(a,day,"submit",{task:a.season.tasks[1].id});
  assert.equal(a.points,0);
  a=checkExtra(a,second,day);
  assert.equal(a.points,points);
  if(day>second){
   const b=trialChange(a,day,"repair",{date:second});
   assert.equal(b.points,4);assert.throws(()=>trialChange(b,day,"repair",{date:second}));
  }else assert.throws(()=>trialChange(a,day,"repair",{date:second}));
 }
});

test("personal summer schedules skip weekends and rest days and cannot grant points alone",()=>{
 let a=summerTrial();
 a.season.calendar.breaks.push({date:"2026-07-02",mode:"休息",note:""});
 const add={type:"add",title:"背单词",start:first,end:"2026-07-06",mode:"weekdays"};
 a=trialChange(a,first,"personal",{personal:add});
 const item=a.season.personal![0];
 assert.deepEqual(item.dates,[first,"2026-07-03","2026-07-06"]);
 a=trialChange(a,first,"personal",{personal:{type:"check",id:item.id,date:first,done:true}});
 assert.deepEqual(a.season.personal![0].done,[first]);
 assert.equal(a.points,0);assert.equal(a.season.tasks.length,0);assert.deepEqual(a.daily,{});
 assert.throws(()=>trialChange(a,first,"personal",{personal:{...add,start:"2026-06-30"}}));
});
