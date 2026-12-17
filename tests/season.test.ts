import {DailyReportSchema} from "../src/domain/homework";
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {seasonActive,seasonMode,buildPlan,newCalendar,emptyWork,stageInfo,CalendarSchema,type Draft} from "../src/domain/season";
import {HomeworkStore} from "../src/server/homework/store";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeStore} from "../src/server/practice/store";
import {PracticeHTTP} from "../src/server/practice/http";
import {HomeworkRewards} from "../src/server/homework/rewards";
import type {StructuredAI} from "../src/server/ai/provider";
import type {Viewer} from "../src/domain/accounts";
import {createServer} from "node:http";

const parent:Viewer={role:"parent",name:"模拟",id:randomUUID(),username:"parent"},child:Viewer={...parent,id:randomUUID(),role:"child"};
const winter=()=>newCalendar("寒假","2027-01-23","2027-02-21","2027-01-18");
const draft:Draft={work:[{...emptyWork(),title:"读书",oral:true,count:3,dates:["2027-01-23","2027-02-02","2027-02-18"]}],off:[],notes:""};
const jpg=[{name:"试验.jpg",image:Buffer.from([255,216,255,224,1,2,3]).toString("base64")}];
function fixture(ai?:()=>StructuredAI){
 const dir=mkdtempSync(join(tmpdir(),"season-fixture-"));
 let now=Date.parse("2027-01-23T10:00:00+08:00");
 const h=new HomeworkStore(join(dir,"home"),()=>now),r=new ReadingStore(join(dir,"read"),()=>now),p=new PracticeStore(h,r),http=new PracticeHTTP(p,ai),service=http.seasons;
 const current=()=>service.list()[0];
 const save=(action:string,extra:Record<string,unknown>={},who=parent)=>service.change({action,id:current()?.id,rev:current()?.rev||0,...extra},who);
 const start=()=>save("calendar",{calendar:winter()});
 return {http,h,r,p,service,current,save,start,time:(d:string)=>{now=Date.parse(d+"T10:00:00+08:00")},close(){h.close();r.close();rmSync(dir,{recursive:true,force:true})}};
}
test("calendar covers preparation, exceptions, switch back and summer",()=>{
 const c=winter();assert.ok(!seasonActive(c,"2027-01-17"));assert.ok(seasonActive(c,c.home));
 assert.equal(seasonMode(c,c.home),"准备");assert.equal(seasonMode(c,c.start),"学习");
 c.breaks.push({date:c.start,mode:"返校",note:"领作业"});assert.equal(seasonMode(c,c.start),"返校");
 assert.equal(seasonActive(c,c.back),false);
 assert.equal(CalendarSchema.safeParse({...c,back:c.end}).success,false);
 assert.ok(CalendarSchema.safeParse(newCalendar("暑假","2027-07-01","2027-08-31")).success);
});
test("calendar honors explicit dates, rest, conflicts, quantities and load",()=>{
 const c=winter(),w={...emptyWork(),title:"练习册",from:3,count:5,batch:2,minutes:55,dates:["2027-01-25"]};
 const d={...draft,work:[w],off:["2027-01-23"]};
 const result=buildPlan(c,d);
 assert.equal(result.tasks.length,3);assert.ok(result.tasks.some(x=>x.date==="2027-01-25"));
 assert.ok(result.tasks.every(t=>!d.off.includes(t.date)));assert.match(result.tasks.at(-1)!.title,/第 7页/);
 assert.ok(result.warnings.length);assert.throws(()=>buildPlan(c,{...d,work:[w,w]}),/重复/);
 assert.throws(()=>buildPlan(c,{...d,off:w.dates}),/指定日/);
});
test("parent approves, revision conflicts, shared homework key, no duplicate stages or late-forward credit",async()=>{
 const f=fixture();try{
  await assert.rejects(f.save("calendar",{calendar:winter()},child),/家长/);await f.start();
  const reward=new HomeworkRewards(f.h,f.r);assert.equal(reward.vacation(f.r.today()),true);assert.equal(reward.vacation("2027-02-22"),false);
  await f.save("draft",{draft},child);await assert.rejects(f.save("approve",{},child),/家长/);
  await f.save("approve");const t=f.current().tasks;assert.equal(t.length,3);
  await assert.rejects(f.save("stage",{index:0},child));
  await assert.rejects(f.save("submit",{task:t[0].id,rev:1},child),/刷新/);
  await f.save("submit",{task:t[0].id},child);
  assert.equal(f.r.balance(),0);f.r.creditHomework(f.r.today(),1);assert.equal(f.r.balance(),0);
  await assert.rejects(f.save("submit",{task:t[0].id},child));
  assert.equal((await f.save("stage",{index:0},child)).earned,5);
  await assert.rejects(f.save("stage",{index:0},child));
  await f.save("submit",{task:t[2].id},child);assert.equal(f.r.balance(),5);
  await assert.rejects(f.save("stage",{index:2},child));
  f.time("2027-02-15");await f.save("submit",{task:t[1].id},child);
  assert.equal(stageInfo(f.current(),1).early,false);
  assert.equal((await f.save("stage",{index:1})).earned,5);assert.equal((await f.save("stage",{index:2})).earned,10);
  f.time("2027-02-22");await assert.rejects(f.save("preview",{text:"读新课"}));
 }finally{f.close()}
});
test("photo evidence, family confirmation preserves received day and cannot self-approve",async()=>{
 const f=fixture();try{
  await f.start();await f.save("draft",{draft:{...draft,work:[{...draft.work[0],oral:false}]}});await f.save("approve");
  const task=f.current().tasks[0].id;
  await assert.rejects(f.save("submit",{task},child));
  await f.save("submit",{task,photos:jpg},child);assert.equal(f.current().tasks[0].pending,true);
  assert.ok(f.service.photo(f.current().tasks[0].photos![0]).length);
  await assert.rejects(f.save("accept",{task},child));
  f.time("2027-02-03");await f.save("accept",{task});
  assert.equal(f.current().tasks[0].done,"2027-01-23");assert.ok(stageInfo(f.current(),0).early);
 }finally{f.close()}
});
test("exam endorsement, child stamp, retrospective and preview caps",async()=>{
 const f=fixture();try{
  await f.start();await f.save("effort",{index:0,text:"单词复习"},child);
  await assert.rejects(f.save("stamp",{index:0},child));await assert.rejects(f.save("endorse",{index:0},child));await f.save("endorse",{index:0});
  assert.equal((await f.save("stamp",{index:0},child)).earned,2);
  await assert.rejects(f.save("stamp",{index:0},child));
  await assert.rejects(f.save("effort",{index:3,text:"想法"},child));
  await f.save("calendar",{calendar:{...winter(),exams:winter().exams.map(e=>({...e,finished:true}))}});
  await f.save("effort",{index:3,text:"期末收获"},child);await f.save("endorse",{index:3});await f.save("stamp",{index:3},child);
  for(const d of ["2027-01-23","2027-01-24","2027-01-25","2027-01-26","2027-02-01","2027-02-02","2027-02-08","2027-02-09"]){
   f.time(d);await f.save("preview",{text:"新课笔记"},child);await assert.rejects(f.save("preview",{text:"再记一次"},child));
   if(d==="2027-01-26"){f.time("2027-01-27");await assert.rejects(f.save("preview",{text:"上限"},child))}
  }
  f.time("2027-02-15");await assert.rejects(f.save("preview",{text:"上限"},child));assert.equal(f.r.balance(),15);
 }finally{f.close()}
});
test("season HTTP uses real routing and mock model without issuing points for plan scans",async()=>{
 const calls:string[]=[];
 const f=fixture(()=>({async run(task,schema){calls.push(task);return schema.parse(task==="season_plan"?draft:{complete:true,reason:"写完了"})}}));
 const server=createServer((req,res)=>void f.http.handle(req,res,parent));
 try{
  await f.start();await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));const address=server.address() as {port:number};
  const url="http://127.0.0.1:"+address.port+"/assistant-api/learning/practice/season";
  const post=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"scan",id:f.current().id,rev:1,photos:jpg,school:1})});
  assert.equal(post.status,200);assert.equal((await (await fetch(url)).json()).list[0].draft.work.length,1);
  assert.equal(f.r.balance(),0);assert.deepEqual(calls,["season_plan"]);
  assert.equal((await (await fetch(url+"?area=home")).json()).progress,undefined);
  assert.deepEqual((await (await fetch(url+"?area=exams")).json()).progress[f.current().id],{review:0,practice:0});
 }finally{server.close();f.close()}
});
test("explicit first page stays put and additions cannot reuse approved page ranges",()=>{
 const w={...emptyWork(),title:"计算",from:3,count:5,batch:2,dates:["2027-02-12"]};
 const {tasks}=buildPlan(winter(),{...draft,work:[w]});
 assert.equal(tasks[0].date,"2027-02-12");assert.match(tasks[0].title,/3–4/);
 assert.throws(()=>buildPlan(winter(),{...draft,work:[{...w,from:4,count:1}]},tasks),/重复/);
});
test("no recycling the plan as evidence, no change in approved prizes, return for correction",async()=>{
 const f=fixture(()=>({async run(task,schema){return schema.parse(task==="season_plan"?draft:{complete:true,reason:"写完了"})}}));
 try{
  await f.start();await f.save("scan",{photos:jpg,school:1});
  await f.save("draft",{draft:{...draft,work:[{...draft.work[0],oral:false}]}});await f.save("approve");
  await assert.rejects(f.save("calendar",{calendar:{...winter(),daily:5}}),/锁定/);
  const task=f.current().tasks[0].id;
  await assert.rejects(f.save("submit",{task,photos:jpg},child),/计划照片/);
  await f.save("submit",{task,help:true,text:"第 3 题"},child);await f.save("redo",{task,text:"只补第 3 题"});
  assert.equal(f.current().tasks[0].pending,false);assert.equal(f.r.balance(),0);
  await f.save("submit",{task,photos:[{...jpg[0],image:Buffer.from([255,216,255,224,4,5,6]).toString("base64")}]},child);
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});

test("child sets either or both sprint goals without changing the family plan, stamps or balance",async()=>{
 const f=fixture();try{
  f.time("2026-12-16");await f.start();const original=f.current();
  assert.equal(original.sprint,undefined);
  for(const sprint of [{review:0,practice:0},{review:-1,practice:3},{review:1.5,practice:2},{review:5,practice:1000}]){
   await assert.rejects(f.save("sprint",{sprint},child));
  }
  const sprint={review:12,practice:0};
  await f.save("sprint",{sprint},child);
  assert.deepEqual(f.current(),{...original,rev:original.rev+1,sprint});
  await assert.rejects(f.save("sprint",{sprint,rev:original.rev},child),/刷新/);
  await f.save("sprint",{sprint:{review:0,practice:2}},child);
  assert.deepEqual(f.current().sprint,{review:0,practice:2});
  assert.equal(f.r.balance(),0);
  f.time("2027-01-16");
  await f.save("sprint",{sprint},child); // The dates are still tentative.
  const confirmed=winter();confirmed.exams.forEach(e=>e.confirmed=true);
  await f.save("calendar",{calendar:confirmed});
  await assert.rejects(f.save("sprint",{sprint},child),/结束/);
  assert.deepEqual(f.current().sprint,sprint);
 }finally{f.close()}
});
test("sprint counts current review marks once and completed sheets, including zero points, only in its Shanghai date window",async()=>{
 const f=fixture();try{
  f.time("2026-12-09");const calendar=winter();calendar.exams.forEach(e=>e.confirmed=true);await f.save("calendar",{calendar});
  const id=f.current().id;
  const progress=()=>f.service.view(f.r.today(),true).progress![id];
  const add=(key:string)=>{
   f.h.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?)")
    .run(key,f.r.today(),f.r.today(),"数学","课堂练习","fake",JSON.stringify({question:"2+3",expectedAnswer:"5"}));
   const stamp=f.p.reviewStates(f.p.candidates()).get(key)!.view.reviewStamp;
   return {id:key,stamp};
  };
  const receipt=(key:string)=>f.r.db.prepare("INSERT INTO practice_reward_receipts VALUES(?,?,?,?)").run(key,f.r.today(),"数学",0);
  f.p.markReviewed({reviewed:true,items:[add("before")]},child);receipt("before");
  f.time("2026-12-10");const a=add("a"),b=add("b");
  f.p.markReviewed({reviewed:true,items:[a,b]},child);
  f.p.markReviewed({reviewed:true,items:[a]},child);receipt("first");receipt("second");
  assert.equal(f.service.view(f.r.today()).progress,undefined);
  const result=await f.save("sprint",{sprint:{review:4,practice:2}},child);
  assert.deepEqual(result.progress![id],{review:2,practice:2});
  f.p.markReviewed({reviewed:false,items:[b]},child);assert.equal(progress().review,1);
  f.h.db.prepare("UPDATE grading_mistakes SET last_date='2026-12-11' WHERE id='a'").run();
  assert.equal(progress().review,0);
  f.time("2027-01-15");receipt("last");f.p.markReviewed({reviewed:true,items:[add("last")]},child);
  f.time("2027-01-16");receipt("late");f.p.markReviewed({reviewed:true,items:[add("late")]},child);
  assert.deepEqual(progress(),{review:1,practice:3});
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});
test("the child sets the pace without replacing, shrinking or expanding the school list",async()=>{
 const work={...emptyWork(),title:"数学练习册",from:3,count:36,batch:1,due:"2027-02-19"};
 const f=fixture(()=>({async run(task,schema,meta){
  assert.equal(task,"season_plan");
  return schema.parse((meta as {mode:string}).mode==="school"?{work:[work],off:[],notes:""}:{
   arrangements:[{index:0,dates:["2027-01-25","2027-01-27"],batch:2,minutes:12,count:30,oral:true}],
   work:[{title:"跳绳"}],off:["2027-01-26"],notes:"只写了前两天"
  });
 }}));
 const schoolPhoto={photos:jpg,source:"school",school:1};
 const photo={name:"计划.jpg",image:Buffer.from([255,216,255,224,8,1,3]).toString("base64")};
 try{
  await f.start();await assert.rejects(f.save("scan",{source:"student",photos:[photo]},child));
  await f.save("scan",schoolPhoto,child);
  assert.equal(f.current().planning,"school");
  await f.save("schoolList",{draft:f.current().draft},child);
  await f.save("scan",{source:"student",photos:[photo]},child);
  const s=f.current(),plan=s.draft!;
  assert.deepEqual(s.scans.map(x=>s.scanKinds![x]),["school","student"]);
  assert.equal(plan.work.length,1);assert.equal(plan.work[0].count,36);assert.equal(plan.work[0].oral,false);assert.equal(plan.work[0].minutes,12);
  await assert.rejects(f.save("draft",{draft:{...plan,work:[{...work,count:30}]}},child),/清单/);
  await assert.rejects(f.save("draft",{draft:{...plan,work:[work,{...work,title:"跳绳"}]}},child),/清单/);
  await f.save("planSave",{draft:plan},child);assert.equal(f.current().planning,"review");
  await f.save("draft",{draft:plan},child);await f.save("approve");
  const tasks=f.current().tasks;
  assert.equal(tasks.length,18);assert.equal(tasks[0].date,"2027-01-25");assert.equal(tasks[1].date,"2027-01-27");
  assert.equal(tasks.at(-1)!.range!.to,38);assert.ok(tasks.every(t=>t.date!=="2027-01-26"&&t.date<=work.due));
  assert.equal(f.r.balance(),0);assert.equal(f.current().scans.length,2);
 }finally{f.close()}
});
test("a family activity cannot be inserted by an unmatched scan, and school drafts survive a retry",async()=>{
 const f=fixture(()=>({async run(task,schema){return schema.parse({arrangements:[{index:99,dates:[],batch:1,minutes:10}],off:[],notes:""})}}));
 try{
  await f.start();await f.save("schoolList",{draft},child);
  await assert.rejects(f.save("scan",{photos:jpg,source:"student"},child));
  await assert.rejects(f.save("scan",{photos:jpg,source:"family"},child));
  assert.deepEqual(f.current().draft,draft);assert.equal(f.current().scans.length,0);
  await f.save("planSave",{draft},child);await f.save("draft",{draft},child);await f.save("return");
  assert.equal(f.current().planning,"student");
  await f.save("draft",{draft},child);await f.save("approve");
  await f.save("submit",{task:f.current().tasks[0].id},child);
  assert.equal(f.r.balance(),0);assert.equal((await f.save("stage",{index:0},child)).earned,5);
 }finally{f.close()}
});

test("manual subjects distinguish identically titled books and cannot be changed at the scheduling step",async()=>{
 const f=fixture();try{
  await f.start();
  const a:Draft={...draft,work:[{...emptyWork(),title:"寒假练习册",subject:"英语"},{...emptyWork(),title:"寒假练习册",subject:"数学"}]};
  await f.save("schoolList",{draft:a},child);
  assert.equal(f.current().draft!.work[0].subject,"英语");
  const changed=structuredClone(a);changed.work[0].subject="语文";
  await assert.rejects(f.save("planSave",{draft:changed},child),/清单/);
  await f.save("planSave",{draft:a},child);
  await f.save("draft",{draft:a},child);await f.save("approve");
  const tasks=f.current().tasks;
  assert.deepEqual(tasks.map(t=>t.subject).sort(),["数学","英语"]);
  assert.ok(tasks.every(t=>t.title.startsWith(t.subject+" · ")));
 }finally{f.close()}
});
test("automatic subject follows unambiguous titles and respects manual overrides",()=>{
 const work=["Unit 3 抄写","口算练习","古诗背诵","语文作业","其他练习","中英文单词和古诗"].map(title=>({...emptyWork(),title}));
 const rows=buildPlan(winter(),{...draft,work:[...work,{...emptyWork(),title:"单词",subject:"其他"}]}).tasks;
 const find=(part:string)=>rows.find(t=>t.title.includes(part))!;
 assert.equal(find("Unit").subject,"英语");assert.equal(find("口算").subject,"数学");
 assert.equal(find("背诵").subject,"语文");assert.equal(find("语文作业").title,"语文作业 · 第 1页");
 assert.equal(find("其他练习").subject,undefined);assert.equal(find("中英文").subject,undefined);
 assert.equal(find("其他 · 单词").subject,"其他");
});
test("daily award depends on last valid submission, not delayed confirmation or late rescheduling",async()=>{
 const f=fixture();try{
  await f.start();
  const work=["英语","数学","语文","额外任务"].map((title,i)=>({...emptyWork(),title,oral:true,dates:[["2027-01-23","2027-01-23","2027-01-24","2027-01-25"][i]]}));
  await f.save("draft",{draft:{...draft,work}},child);await f.save("approve");
  const [a,b,c,d]=f.current().tasks;
  await (await addOutside(f,"2027-01-23"))();
  await f.save("submit",{task:a.id},child);
  await f.save("submit",{task:b.id,help:true,text:"核对"},child);
  assert.equal(f.r.balance(),0);
  f.time("2027-01-26");await f.save("accept",{task:b.id});
  assert.equal(f.service.view("2027-01-23").daily,2);
  await f.save("submit",{task:c.id},child);
  await f.save("move",{task:d.id,date:"2027-01-26"},child);
  await f.save("submit",{task:d.id},child);
  assert.equal(f.r.balance(),2);assert.equal(f.service.view("2027-01-26").daily,0);
  assert.ok(stageInfo(f.current(),0).ready);
 }finally{f.close()}
});

async function addOutside(f:ReturnType<typeof fixture>,date:string,title="练习书法"){
 await f.save("personal",{personal:{type:"add",title,start:date,end:date,mode:"once"}},child);
 const id=f.current().personal!.at(-1)!.id;
 return (done=true)=>f.save("personal",{personal:{type:"check",id,date,done}},child);
}
function completeOrdinary(store:HomeworkStore,date:string){
 const written=false;
 const memo=store.begin({date,kind:"memo",files:[{name:"synthetic.png",size:1,sha256:"a".repeat(64)}]});const file=memo.files[0];store.stored(file.id,"image/png");store.setPages(file.id,[{id:file.id+'-p1',file_id:file.id,number:1}]);store.finalize(memo.id);const job=store.claim()!;
 const assignments=[{subject:"语文",title:"复习单元六",requirement:"复习单元六，无额外书面要求。",format:"other",evidence:[{fileId:file.id+'-p1',page:1,excerpt:"复习单元六"}]},...(written?[{subject:"数学",title:"数学练习册P74",requirement:"完成练习册P74",format:"written",evidence:[{fileId:file.id+'-p1',page:1,excerpt:"数学P74"}]}]:[])];
 store.recognized(job,{date,readable:true,assignments,uncertainties:[]},["语文"],false,0,"");store.db.exec("UPDATE jobs SET status='done'");store.bump(date);store.db.exec("UPDATE jobs SET status='done'");
 const report=DailyReportSchema.parse({date,memoId:memo.id,updatedAt:"",tasks:assignments.map((a,i)=>({...a,id:`${memo.id}:task:${i}`,memoEvidence:a.evidence,evidence:[],coverage:"none",missing:["没有上传照片"]})),unclassified:[],unassigned:[],uncertainties:[]});store.publish({id:-1,date,kind:"organize",upload_id:null,revision:store.revision(date),attempts:1},report,"processed","");
 const task=store.snapshot(date).report!.tasks[0];
 store.completions.set(date,task.id,task.completionToken!,true,child);
}
test("both sources required, independent scheduled days, two winter repairs for differences only",async()=>{
 const f=fixture();try{
  const rewards=new HomeworkRewards(f.h,f.r);
  await f.start();
  const dates=["2027-01-23","2027-01-24","2027-01-25","2027-01-26","2027-01-27"];
  const work=dates.map((date,i)=>({...emptyWork(),title:"任务"+i,oral:true,dates:[date]}));
  await f.save("draft",{draft:{...draft,work}},child);await f.save("approve");
  const tasks=f.current().tasks;
  const extra=[];
  for(const date of dates)extra.push(await addOutside(f,date));
  const card=()=>f.r.wallet.state().types.find(x=>x.kind==="season_repair")?.available;
  const submit=(index:number)=>f.save("submit",{task:tasks[index].id},child);
  const repair=(i:number)=>f.save("repair",{date:dates[i]},child);
  assert.equal(card(),2);
  await extra[0]();rewards.tick();assert.equal(f.r.balance(),0);
  await submit(3);assert.equal(f.r.balance(),0);
  await extra[3]();rewards.tick();rewards.tick();
  assert.equal(f.service.view(dates[3]).daily,3);
  await extra[4]();await submit(4);rewards.tick();
  assert.equal(f.r.balance(),6);await assert.rejects(repair(4));
  f.time(dates[1]);await assert.rejects(repair(0));
  await submit(0);assert.equal(f.r.balance(),7);
  assert.equal((await repair(0)).earned,1);assert.equal(card(),1);await assert.rejects(repair(0));
  f.time(dates[4]);await submit(1);await assert.rejects(repair(1));
  await extra[1]();rewards.tick();assert.equal(f.r.balance(),8);
  assert.equal((await repair(1)).earned,2);assert.equal(card(),0);
  assert.equal(f.service.view(dates[1]).daily,2);assert.equal(f.r.homeworkRewardStatus(dates[1]).earned,true);
  assert.equal(f.service.view(dates[1]).dayAwards?.[dates[0]],2);assert.equal(f.service.view(dates[1]).dayAwards?.[dates[1]],2);
  await extra[2]();await submit(2);await assert.rejects(repair(2));rewards.tick();
  assert.equal(f.r.balance(),10);
  f.time("2027-02-22");assert.equal(card(),undefined);
 }finally{f.close()}
});

import {HomeworkHTTP} from "../src/server/homework/http";
test("homework and plan APIs switch to real annual summers without creating rows on read; winter needs a parent",async()=>{
 const f=fixture(),rewards=new HomeworkRewards(f.h,f.r),http=new HomeworkHTTP(f.h,rewards,f.http);
 const server=createServer((req,res)=>void http.handle(req,res,child));
 try{
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+(server.address() as {port:number}).port+"/assistant-api/learning/";
  const get=async(path:string)=>{const res=await fetch(url+path);assert.equal(res.status,200);return res.json()};
  for(const year of [2026,2027,2032]){
   for(const suffix of ["06-30","07-01","08-30","08-31","01-23"]){
    const date=year+"-"+suffix,active=suffix==="07-01"||suffix==="08-30";
    const state=await get("state?date="+date),view=await get("practice/season?area=home&day="+date);
    assert.equal(state.vacation,active);
    assert.equal(state.vacationName,active?"我的暑假手账":undefined);
    assert.equal(view.list.length,Number(active));
    if(active)assert.equal(view.list[0].calendar.start,year+"-07-01");
   }
  }
  assert.equal(f.service.list().length,0);
  const settings=await get("practice/season?day=2026-12-16&area=settings");
  assert.equal(settings.list[0].calendar.start,"2027-07-01");
  assert.equal(f.service.list().length,0);
  await assert.rejects(f.save("calendar",{calendar:winter()},child));
  await assert.rejects(f.save("calendar",{calendar:newCalendar("寒假","2027-06-15","2027-07-01")}),/重叠/);
  await f.start();
  assert.equal((await get("state?date=2027-01-23")).vacationName,"我的寒假手账");
  assert.equal((await get("state?date=2027-07-01")).vacationName,"我的暑假手账");
  assert.equal(f.r.balance(),0);assert.equal(f.service.list().length,1);
 }finally{server.close();f.close()}
});

test("implicit summer supports real plans, persisted changes, joint rewards and three cards",async()=>{
 const f=fixture();try{
  const rewards=new HomeworkRewards(f.h,f.r),date="2027-07-01";
  const cards=()=>f.r.wallet.state().types.find(t=>t.kind==="season_repair")?.available;
  f.time("2027-06-30");assert.equal(cards(),undefined);
  f.time(date);assert.equal(cards(),3);
  completeOrdinary(f.h,date);rewards.tick();assert.equal(f.r.creditHomework(date,1),0);assert.equal(f.r.balance(),0);
  const s=f.service.view(date).list[0];
  const work=[{...emptyWork(),title:"朗读课文",oral:true,dates:[date]}];
  const body={id:s.id,rev:0,draft:{...draft,work}};
  await f.save("draft",body,child);await assert.rejects(f.save("draft",body,child),/刷新/);
  await f.save("approve");await f.save("submit",{task:f.current().tasks[0].id},child);
  rewards.tick();assert.equal(f.r.balance(),0);
  await (await addOutside(f,date))();
  rewards.tick();assert.equal(f.r.balance(),2);
  const reloaded=new PracticeHTTP(f.p).seasons;
  assert.equal(reloaded.list().length,1);assert.equal(reloaded.view(date).list[0].tasks[0].done,date);
  f.time("2027-08-30");assert.equal(cards(),3);
  f.time("2027-08-31");assert.equal(cards(),undefined);assert.equal(rewards.vacation(f.r.today()),false);
  const other=reloaded.view("2028-07-01").list.find(x=>x.calendar.start==="2028-07-01")!;
  assert.notEqual(other.id,s.id);assert.equal(other.tasks.length,0);
  await assert.rejects(f.save("calendar",{id:other.id,rev:0,calendar:{...other.calendar,back:"2028-09-01"}}),/固定/);
  await f.save("calendar",{id:other.id,rev:0,calendar:{...other.calendar,daily:6}});
  assert.equal(reloaded.view("2028-07-01").list.filter(x=>x.id===other.id).length,1);
  assert.equal(reloaded.list().find(x=>x.id===other.id)?.calendar.daily,6);
 }finally{f.close()}
});

test("both holiday lists control daily points while school stages and preview limits stay independent",async()=>{
 const f=fixture();try{
  await f.start();
  const save=(personal:Record<string,unknown>)=>f.save("personal",{personal},child);
  const date=f.r.today(),add={type:"add",title:"练习书法",start:date,end:"2027-01-25",mode:"daily"};
  await save(add);
  const item=f.current().personal![0];assert.deepEqual(item.dates,[date,"2027-01-24","2027-01-25"]);
  assert.equal(f.current().tasks.length,0);assert.equal(f.current().approved,false);
  await assert.rejects(save(add),/同名/);
  const check={type:"check",id:item.id,date,done:true};
  await assert.rejects(save({...check,date:"2027-01-26"}),/提升任务/);
  await save(check);await save(check);
  assert.deepEqual(f.current().personal![0].done,[date]);assert.equal(f.r.balance(),0);
  await assert.rejects(f.save("stage",{index:0},child));
  completeOrdinary(f.h,date);new HomeworkRewards(f.h,f.r).tick();assert.equal(f.r.balance(),0);
  await save({...check,done:false});assert.deepEqual(f.current().personal![0].done,[]);
  await f.save("draft",{draft},child);await f.save("approve");
  await f.save("submit",{task:f.current().tasks[0].id},child);assert.equal(f.r.balance(),0);
  assert.equal((await f.save("stage",{index:0},child)).earned,5);
  assert.equal((await save(check)).earned,2);
  await save({...check,done:false});await save(check);
  await save({type:"remove",id:item.id});assert.equal(f.r.balance(),7);
  assert.equal(f.current().personal!.length,0);assert.equal(f.current().tasks.length,3);
  await f.save("preview",{text:"预习分数"},child);
  await assert.rejects(f.save("preview",{text:"重复记录"},child));
  assert.equal(f.r.balance(),8);
 }finally{f.close()}
});

test("all outside tasks required, last actual check-off controls late tier and repeats do not pay again",async()=>{
 const f=fixture();try{
  await f.start();
  const date=f.r.today();
  const first=await addOutside(f,date),second=await addOutside(f,date,"听写");
  await f.save("draft",{draft},child);await f.save("approve");
  await first();await f.save("submit",{task:f.current().tasks[0].id},child);
  assert.equal(f.r.balance(),0);
  f.time("2027-01-24");await first();
  assert.equal(f.current().personal![0].completedOn![date],date);
  assert.equal((await second()).earned,1);
  await second();assert.equal(f.r.balance(),1);
  assert.equal(f.service.view(date).daily,1);
 }finally{f.close()}
});

import {holidayGoals} from "../src/domain/season-goals";
import {summerTrial,trialChange} from "../src/domain/season-trial";
test("holiday goals follow scheduled work, Monday weeks and calendar months, including pending and moved items",()=>{
 const s=summerTrial(true).season;
 const a=s.tasks[0];a.done="2026-07-01";
 s.tasks[1]={...s.tasks[1],date:"2026-08-01",rewardDate:"2026-07-31",pending:true};
 s.personal=[{id:"p",title:"练字",dates:["2026-07-31","2026-08-01","2026-08-03"],done:["2026-07-31"]}];
 const receipts={"2026-07-01":2,"2026-07-31":1};
 const week=holidayGoals(s,"2026-08-01","week",receipts);
 assert.deepEqual([week.start,week.end,week.total,week.done,week.pending,week.points],["2026-07-27","2026-08-02",3,1,1,1]);
 assert.equal(week.next?.title,"练字");
 const month=holidayGoals(s,"2026-07-04","month",receipts);
 assert.deepEqual([month.start,month.end,month.total,month.done,month.points,month.paidDays],["2026-07-01","2026-07-31",2,2,3,2]);
 assert.equal(holidayGoals(s,"2026-07-04","day").total,0);
 assert.equal(holidayGoals(s,"2026-08-25","month").end,"2026-08-30");
});
test("travel logs can be reviewed, edited and removed without submitting homework or awarding points",async()=>{
 const f=fixture(()=>{throw Error("旅行照片不调用 AI")});
 try{
  await f.start();
  const plan={type:"plan",title:"看雪",start:"2027-01-23",end:"2027-01-25",plan:"在雪地上找脚印"};
  await f.save("travel",{travel:plan},child);
  const id=f.current().trips![0].id;
  const log={type:"log",id,date:plan.start,text:"发现了小鸟的脚印",keep:[]};
  await assert.rejects(f.save("travel",{travel:{...log,date:"2027-01-26"},photos:jpg},child),/旅行范围/);
  await assert.rejects(f.save("travel",{travel:plan}),/已有旅行/);
  await f.save("travel",{travel:log,photos:jpg},child);
  const entry=()=>f.current().trips![0].entries[plan.start];
  const photo=entry().photos[0];
  assert.equal(f.service.photo(photo).toString("base64"),jpg[0].image);
  await assert.rejects(f.save("travel",{travel:{...log,keep:[randomUUID()]}}),/不属于/);
  await assert.rejects(f.save("travel",{travel:{...plan,id,start:plan.end}}),/覆盖/);
  await assert.rejects(f.save("travel",{travel:{type:"remove",id}}),/日志/);
  await f.save("travel",{travel:{...log,text:"补了一句话",keep:[photo]}},child);
  assert.equal(entry().text,"补了一句话");
  assert.equal(f.current().tasks.length,0);assert.equal(f.r.balance(),0);
  f.time("2027-02-22");
  assert.equal(f.service.view(plan.start).list[0].trips![0].entries[plan.start].photos[0],photo);
  await f.save("travel",{travel:{type:"erase",id,date:plan.start}});
  assert.throws(()=>f.service.photo(photo),/不存在/);
  await f.save("travel",{travel:{type:"remove",id}});
  assert.deepEqual(f.current().trips,[]);
 }finally{f.close()}
});
test("future trip days allow independent notes and edits with the original timestamp and photos",async()=>{
 const f=fixture(()=>{throw Error("旅行照片不调用 AI")});
 try{
  await f.start();
  const date="2027-01-28";
  await f.save("travel",{travel:{type:"plan",title:"雪山",start:date,end:"2027-01-30",plan:""}},child);
  const trip=()=>f.current().trips![0],id=trip().id;
  const logs=()=>travelEntries(trip().entries[date]);
  const note={type:"append",id,date,keep:[],text:"期待看雪"};
  await assert.rejects(f.save("travel",{travel:{...note,date:"2027-01-27"}},child),/旅行范围/);
  await f.save("travel",{travel:note,photos:jpg},child);
  const original=logs()[0];
  await f.save("travel",{travel:{...note,text:"准备好手套"}},child);
  await f.save("travel",{travel:{...note,type:"log",entryId:original.id,keep:original.photos,text:"期待滑雪"}},child);
  assert.deepEqual(logs()[0],{...original,text:"期待滑雪"});
  assert.equal(logs()[1].text,"准备好手套");
  assert.equal(f.r.balance(),0);
  f.time(date);
  await f.save("travel",{travel:{type:"erase",id,date,entryId:original.id}},child);
  assert.deepEqual(logs().map(e=>e.text),["准备好手套"]);
 }finally{f.close()}
});
test("trial keeps travel photos local and out of the plan and reward totals",()=>{
 const day="2026-07-01";
 const trip=trialChange(summerTrial(),day,"travel",{travel:{type:"plan",title:"旅行",start:day,end:day,plan:""}});
 const next=trialChange(trip,day,"travel",{travel:{type:"log",id:trip.season.trips![0].id,date:day,text:"",keep:[]}},["blob:local"]);
 assert.equal(next.season.trips![0].entries[day].photos[0],"blob:local");
 assert.equal(next.points,0);assert.equal(holidayGoals(next.season,day,"week").total,0);
});
test("single reminders work on rest days and can be undone without changing learning goals or paying a day award",async()=>{
 const f=fixture();
 try{
  const calendar=winter(),date=calendar.start;
  calendar.breaks.push({date,mode:"休息",note:""});
  await f.save("calendar",{calendar});
  const remind=(personal:object)=>f.save("personal",{personal},child);
  const event={type:"event",date,title:"参观博物馆"};
  await remind(event);
  await assert.rejects(remind(event),/同名安排/);
  await assert.rejects(remind({...event,date:calendar.back}),/日期/);
  const id=f.current().events![0].id;
  for(const done of [true,false]){
   assert.equal((await remind({type:"eventCheck",id,done})).earned,0);
   assert.equal(f.current().events![0].done,done);
   assert.equal(holidayGoals(f.current(),date,"month").total,0);
  }
  await remind({type:"eventRemove",id});
  assert.deepEqual(f.current().events,[]);
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});
test("reminders and travel do not stand in for improvement work, or block a legitimate daily reward",()=>{
 const date="2026-07-01";
 let t=summerTrial(true);
 const change=(personal:object)=>{t=trialChange(t,date,"personal",{personal})};
 t=trialChange(t,date,"travel",{travel:{type:"plan",title:"旅行",start:date,end:date,plan:""}});
 change({type:"event",title:"看演出",date});
 change({type:"eventCheck",id:t.season.events![0].id,done:true});
 t=trialChange(t,date,"submit",{task:t.season.tasks[0].id});
 assert.equal(t.points,0);
 change({type:"eventCheck",id:t.season.events![0].id,done:false});
 change({type:"add",title:"练字",mode:"once",start:date,end:date});
 change({type:"check",id:t.season.personal![0].id,date,done:true});
 assert.equal(t.points,2);
 assert.equal(holidayGoals(t.season,date,"day").total,2);
});

import {changeTravel,travelEntries,travelPhotos,savedTripsForDay} from "../src/domain/season-travel";
test("same day entries are independent and ordered, with stable times, day isolation and reference-safe photo removal",async()=>{
 const f=fixture();
 try{
  await f.start();
  const date="2027-01-23",tomorrow="2027-01-24";
  await f.save("travel",{travel:{type:"plan",title:"旅行",start:date,end:tomorrow,plan:""}});
  const trip=()=>f.current().trips![0];
  const id=trip().id;
  const log=(text:string,photos=jpg)=>f.save("travel",{travel:{type:"append",id,date,text,keep:[]},photos},child);
  const entries=()=>travelEntries(trip().entries[date]);
  await log("出发");await log("到达");await log("休息",[]);
  const [first,second,third]=entries();
  assert.deepEqual(entries().map(e=>e.text),["出发","到达","休息"]);
  assert.equal(first.createdAt,"2027-01-23T02:00:00.000Z");
  assert.notEqual(first.id,second.id);
  assert.equal(first.photos[0],second.photos[0]);
  f.time(tomorrow);
  await f.save("travel",{travel:{type:"append",id,date:tomorrow,text:"新的一天",keep:[]}});
  await assert.rejects(f.save("travel",{travel:{type:"erase",id,date:tomorrow,entryId:first.id}}),/找不到/);
  await assert.rejects(f.save("travel",{travel:{type:"erase",id,date}}),/刷新/);
  await assert.rejects(f.save("travel",{travel:{type:"log",id,date,entryId:third.id,text:"",keep:first.photos}}),/照片不属于/);
  await f.save("travel",{travel:{type:"log",id,date,entryId:second.id,text:"到达旅馆",keep:second.photos}});
  assert.deepEqual(entries()[1],{...second,text:"到达旅馆"});
  const erase=(entryId:string)=>f.save("travel",{travel:{type:"erase",id,date,entryId}});
  await erase(first.id!);
  assert.equal(f.service.photo(second.photos[0]).toString("base64"),jpg[0].image);
  assert.equal(entries()[0].id,second.id);
  await erase(second.id!);assert.throws(()=>f.service.photo(first.photos[0]),/不存在/);
  assert.deepEqual(entries(),[third]);await erase(third.id!);
  assert.equal(trip().entries[date],undefined);assert.equal(trip().entries[tomorrow].text,"新的一天");
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});
test("appending to an existing untimed journal retains the original entry and its photos",()=>{
 const s=summerTrial().season,date="2026-07-01",id=randomUUID();
 const old={text:"旧日志",photos:["blob:old"]};
 const trip={id,start:date,end:date,title:"一日游",plan:"",entries:{[date]:old}};
 s.trips=[trip];
 changeTravel(s,{type:"append",date,id,text:"新日志",keep:[]},["blob:new"],randomUUID);
 assert.deepEqual(travelEntries(trip.entries[date])[0],old);
 assert.deepEqual(travelPhotos(s),["blob:old","blob:new"]);
 changeTravel(s,{type:"erase",date,id,entryId:"original"},[],randomUUID);
 assert.deepEqual(travelPhotos(s),["blob:new"]);
 assert.equal(trip.entries[date].text,"新日志");
});

test("travel log locations are optional, editable and kept separate per entry",async()=>{
 const f=fixture();
 try{
  await f.start();
  const date="2027-01-23";
  await f.save("travel",{travel:{type:"plan",title:"雪国",start:date,end:date,plan:""}});
  const trip=()=>f.current().trips![0],id=trip().id;
  const logs=()=>travelEntries(trip().entries[date]);
  const add={type:"append",id,date,text:"下雪了",keep:[]};
  await assert.rejects(f.save("travel",{travel:{...add,location:"雪".repeat(61)}},child),/日志内容/);
  await f.save("travel",{travel:{...add,location:"  山脚  "},photos:jpg},child);
  await f.save("travel",{travel:add},child);
  const [first,second]=logs();
  assert.equal(first.location,"山脚");
  assert.equal(second.location,undefined);
  const edit={...add,type:"log",entryId:first.id,keep:first.photos};
  await f.save("travel",{travel:edit},child);
  assert.deepEqual(logs()[0],first);
  await f.save("travel",{travel:{...edit,location:"山顶"}},child);
  assert.deepEqual(logs(),[{...first,location:"山顶"},second]);
  await f.save("travel",{travel:{...edit,location:""}},child);
  assert.equal(logs()[0].location,undefined);
  assert.deepEqual(logs()[0].photos,first.photos);
  assert.equal(logs()[0].createdAt,first.createdAt);
 }finally{f.close()}
});

test("travel log titles survive older edits and can be cleared without changing photos or timestamps",async()=>{
 const f=fixture();
 try{
  await f.start();
  const date="2027-01-23";
  await f.save("travel",{travel:{type:"plan",title:"雪国",start:date,end:date,plan:""}});
  const trip=()=>f.current().trips![0],id=trip().id;
  const log={type:"append",id,date,text:"第一次看雪。",keep:[],title:"  车站的雪  "};
  await assert.rejects(f.save("travel",{travel:{...log,title:"雪".repeat(61)}},child),/日志内容/);
  await f.save("travel",{travel:log,photos:jpg},child);
  const original=trip().entries[date];
  assert.equal(original.title,"车站的雪");
  const edit={type:"log",entryId:original.id,id,date,keep:original.photos,text:"雪花落在手心里。"};
  await f.save("travel",{travel:edit},child);
  assert.deepEqual(trip().entries[date],{...original,text:edit.text});
  await f.save("travel",{travel:{...edit,title:"新标题"}},child);
  assert.deepEqual(trip().entries[date],{...original,text:edit.text,title:"新标题"});
  await f.save("travel",{travel:{...edit,title:""}},child);
  assert.equal(trip().entries[date].title,undefined);
  await f.save("travel",{travel:{...log,title:"小雪人",text:""}},child);
  assert.equal(travelEntries(trip().entries[date])[1].title,"小雪人");
  await assert.rejects(f.save("travel",{travel:{...log,title:" ",text:""}},child),/标题/);
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});

test("removing a trip frees dates and keeps multi-entry journals, shared photos and reward state",async()=>{
 const f=fixture(()=>{throw Error("行程不调用 AI")});
 try{
  await f.start();
  const plan={type:"plan",title:"山中",start:"2027-01-23",end:"2027-01-25",plan:"坐火车"};
  await f.save("travel",{travel:plan},child);
  const id=f.current().trips![0].id;
  const log={type:"append",id,date:plan.start,text:"出发",keep:[]};
  await f.save("travel",{travel:log,photos:jpg},child);
  await f.save("travel",{travel:{...log,text:"到站"}},child);
  await f.save("travel",{travel:{...log,date:plan.end,text:"回家"}},child);
  const trip=f.current().trips![0],photo=trip.entries[plan.start].photos[0];
  const remove={type:"remove",id,keepJournal:true},restore={type:"restore",id};
  await assert.rejects(f.save("travel",{travel:remove,rev:f.current().rev-1}));
  await f.save("travel",{travel:remove},child);
  assert.deepEqual(f.current().trips,[]);
  assert.deepEqual(f.current().archivedTrips,[trip]);
  assert.equal(f.service.photo(photo).toString("base64"),jpg[0].image);
  await assert.rejects(f.save("travel",{travel:remove}),/找不到/);
  await assert.rejects(f.save("travel",{travel:log}),/找不到/);
  await f.save("travel",{travel:plan});
  await assert.rejects(f.save("travel",{travel:restore}),/重叠/);
  const other=f.current().trips![0].id;
  await f.save("travel",{travel:{...log,id:other},photos:jpg});
  await f.save("travel",{travel:{type:"erase",id:other,date:plan.start}});
  assert.equal(f.service.photo(photo).toString("base64"),jpg[0].image);
  await f.save("travel",{travel:{type:"remove",id:other}});
  await f.save("travel",{travel:restore},child);
  assert.deepEqual(f.current().trips,[trip]);
  assert.deepEqual(f.current().archivedTrips,[]);
  await assert.rejects(f.save("travel",{travel:restore}),/更新/);
  assert.equal(f.r.balance(),0);assert.equal(f.current().tasks.length,0);
 }finally{f.close()}
});

test("saved journals follow the selected date and only parents can discard an individual archived entry or the entire journal",async()=>{
 const f=fixture();
 try{
  await f.start();
  const plan={type:"plan",title:"滑雪",start:"2027-02-02",end:"2027-02-13",plan:""};
  await f.save("travel",{travel:plan});
  const id=f.current().trips![0].id;
  const log={type:"append",id,date:plan.start,text:"出发",keep:[]};
  await f.save("travel",{travel:log,photos:jpg},child);
  await f.save("travel",{travel:{...log,text:"到站"}},child);
  await f.save("travel",{travel:{...log,date:plan.end,text:"回家"},photos:jpg},child);
  const trip=f.current().trips![0],first=trip.entries[plan.start],photo=first.photos[0];
  const discard={type:"discardJournal",id,confirmed:true};
  await assert.rejects(f.save("travel",{travel:discard}));
  await f.save("travel",{travel:{type:"remove",id,keepJournal:true}});
  for(const day of ["2027-01-23","2027-02-01","2027-02-14"])assert.deepEqual(savedTripsForDay(f.current(),day),[]);
  for(const day of [plan.start,"2027-02-03",plan.end])assert.deepEqual(savedTripsForDay(f.current(),day),[trip]);
  const erase={type:"erase",id,date:plan.start,archived:true,entryId:first.id??"original"};
  await assert.rejects(f.save("travel",{travel:erase},child),/家长/);
  await assert.rejects(f.save("travel",{travel:discard},child),/家长/);
  await assert.rejects(f.save("travel",{travel:{type:"discardJournal",id}}));
  await assert.rejects(f.save("travel",{travel:{...erase,entryId:undefined}}));
  await assert.rejects(f.save("travel",{travel:{...erase,date:plan.end}}));
  await assert.rejects(f.save("travel",{travel:discard,rev:f.current().rev-1}));
  assert.deepEqual(f.current().archivedTrips,[trip]);
  await f.save("travel",{travel:erase});
  const saved=f.current().archivedTrips![0];
  assert.deepEqual(travelEntries(saved.entries[plan.start]).map(e=>e.text),["到站"]);
  assert.deepEqual(saved.entries[plan.end],trip.entries[plan.end]);
  assert.equal(f.service.photo(photo).toString("base64"),jpg[0].image);
  await f.save("travel",{travel:plan});
  const active=f.current().trips;
  await f.save("travel",{travel:discard});
  assert.deepEqual(f.current().archivedTrips,[]);
  assert.deepEqual(f.current().trips,active);
  assert.throws(()=>f.service.photo(photo),/不存在/);
  assert.equal(f.r.balance(),0);
 }finally{f.close()}
});

test("removing the last saved entry keeps the original itinerary restorable",async()=>{
 const f=fixture();
 try{
  await f.start();
  const date="2027-02-02";
  await f.save("travel",{travel:{type:"plan",title:"雪山",start:date,end:date,plan:"看雪"}});
  const id=f.current().trips![0].id;
  await f.save("travel",{travel:{type:"append",id,date,text:"雪",keep:[]}});
  const entryId=f.current().trips![0].entries[date].id??"original";
  await f.save("travel",{travel:{type:"remove",id,keepJournal:true}});
  await f.save("travel",{travel:{type:"erase",id,date,entryId,archived:true}});
  assert.deepEqual(savedTripsForDay(f.current(),date)[0].entries,{});
  await f.save("travel",{travel:{type:"restore",id}});
  assert.equal(f.current().trips![0].plan,"看雪");
 }finally{f.close()}
});


test("a child can keep multiple daily logs without a school season, with day navigation and no points",()=>{
 const f=fixture(()=>{throw Error("日志不调用 AI")});
 try{
  const j=f.service.journal,day="2026-12-16",change={type:"append",text:"第一条",keep:[]};
  const first=j.change({day,rev:0,change},child);
  const second=j.change({day,rev:1,change:{...change,text:"第二条",title:"放学了",location:"公园"}},child);
  assert.deepEqual(second.entries.map(x=>x.text),["第一条","第二条"]);
  const entryId=first.entries[0].id;
  assert.throws(()=>j.change({day,rev:1,change:{type:"erase",entryId}},parent),/已更新/);
  const updated=j.change({day,rev:2,change:{...change,type:"log",entryId,text:"修改后"}},child);
  assert.deepEqual(updated.entries[0],{...first.entries[0],text:"修改后"});
  assert.deepEqual(updated.entries[1],second.entries[1]);
  const nextDay="2027-02-02";
  j.change({day:nextDay,rev:0,change},parent);
  const between=j.view("2027-01-01");
  assert.deepEqual(between.entries,[]);assert.equal(between.prev,day);assert.equal(between.next,nextDay);
  assert.throws(()=>j.change({day:nextDay,rev:1,change:{type:"erase",entryId}},child),/找不到/);
  j.change({day:nextDay,rev:1,change:{type:"erase",entryId:j.view(nextDay).entries[0].id}},child);
  assert.equal(j.view(day).next,undefined);
  assert.throws(()=>j.change({day:nextDay,rev:0,change},child),/已更新/);
  assert.deepEqual(f.service.list(),[]);assert.equal(f.r.balance(),0);
 }finally{f.close()}
});

test("daily photos are independent from trips, reused on one day and cleaned up only after the final reference",async()=>{
 const f=fixture();
 try{
  await f.start();
  const j=f.service.journal,day="2027-02-02";
  await f.save("travel",{travel:{type:"plan",title:"雪",plan:"",start:day,end:day}});
  const id=f.current().trips![0].id;
  const change={type:"append",text:"",keep:[]};
  await f.save("travel",{travel:{...change,id,date:day},photos:jpg});
  const snapshot=f.current(),travel=snapshot.trips![0].entries[day].photos[0];
  const first=j.change({day,rev:0,change,photos:jpg},child).entries[0],photo=first.photos[0];
  assert.notEqual(travel,photo);
  assert.throws(()=>j.change({day,rev:1,change:{...change,keep:[travel]}},child),/不属于/);
  assert.throws(()=>j.change({day,rev:1,change:{...change,keep:[photo]}},child),/不属于/);
  const second=j.change({day,rev:1,change,photos:jpg},child).entries[1];
  assert.equal(second.photos[0],photo);
  j.change({day,rev:2,change:{type:"erase",entryId:first.id}},child);
  assert.equal(f.service.photo(photo).toString("base64"),jpg[0].image);
  j.change({day,rev:3,change:{type:"log",entryId:second.id,text:"仅留文字",keep:[]}},child);
  assert.throws(()=>f.service.photo(photo),/不存在/);
  assert.equal(f.service.photo(travel).toString("base64"),jpg[0].image);
  assert.deepEqual(f.current(),snapshot);assert.equal(f.r.balance(),0);
 }finally{f.close()}
});

test("daily journal HTTP requires a family viewer, validates input and never caches personal text",async()=>{
 const f=fixture(),http=new HomeworkHTTP(f.h,new HomeworkRewards(f.h,f.r),f.http);
 const server=createServer((req,res)=>void http.handle(req,res,req.headers["x-test-child"]?child:undefined));
 try{
  await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
  const url="http://127.0.0.1:"+(server.address() as {port:number}).port+"/assistant-api/learning/practice/journal";
  const day="2026-12-12",headers={"x-test-child":"1","content-type":"application/json"};
  assert.equal((await fetch(url+"?day="+day)).status,403);
  assert.equal((await fetch(url+"?day=2026-02-31",{headers})).status,400);
  const post=(change:object)=>fetch(url,{method:"POST",headers,body:JSON.stringify({day,rev:0,change})});
  assert.equal((await post({type:"discardJournal",id:randomUUID(),confirmed:true})).status,400);
  assert.equal((await post({type:"append",text:" ",keep:[]})).status,409);
  const result=await post({type:"append",text:"早安",keep:[]});
  assert.equal(result.status,200);assert.match(result.headers.get("cache-control")??"",/no-store/);
  assert.equal((await (await fetch(url+"?day="+day,{headers})).json()).entries[0].text,"早安");
 }finally{server.close();f.close()}
});
