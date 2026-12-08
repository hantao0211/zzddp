import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkRewards} from "../src/server/homework/rewards";
import {HomeworkDeadlineSettingsSchema,deadlineMatch,deadlineRule,type HomeworkDeadlineRule} from "../src/domain/homework-deadlines";
import {homeworkCompletedAt} from "../src/domain/homework-completed-at";
import {DailyReportSchema} from "../src/domain/homework";
import type {Viewer} from "../src/domain/accounts";
const parent:Viewer={id:"synthetic-parent",name:"模拟家长",username:"parent",role:"parent"};
const child:Viewer={...parent,id:"synthetic-child",role:"child"};
const date="2026-12-11";
const at=(s:string)=>Date.parse(s+"+08:00");
function rule():HomeworkDeadlineRule{return{id:randomUUID(),name:"模拟限时任务",kind:"weekly",weekday:5,startsOn:date,endsOn:null,enabled:true,tiers:[{dayOffset:0,time:"21:00",points:4},{dayOffset:1,time:"21:00",points:2}]};}
function fixture(){const directory=mkdtempSync(join(tmpdir(),"xb-deadline-test-"));let now=at("2026-12-10T10:00:00");const clock=()=>now;let reading=new ReadingStore(join(directory,"reading"),clock);const homework=new HomeworkStore(join(directory,"homework"),clock,null,true);
 const r=rule();reading.deadlines.save({revision:0,rules:[r]},parent);reading.enableHomeworkRewards();
 return{r,homework,get reading(){return reading;},set(s:string){now=at(s);},reopen(){reading.close();reading=new ReadingStore(join(directory,"reading"),clock);},cleanup(){reading.close();homework.close();rmSync(directory,{recursive:true,force:true});},seed(){
  const memo=homework.begin({date,kind:"memo",files:[{name:"memo.png",size:1,sha256:"a".repeat(64)}]});homework.stored(memo.files[0].id,"image/png");homework.setStatus(memo.id,"processed","");
  const upload=homework.begin({date,kind:"homework",files:[{name:"answer.png",size:1,sha256:"b".repeat(64)}]});const file=upload.files[0];homework.stored(file.id,"image/png");homework.setPages(file.id,[{id:"test-page",file_id:file.id,number:1}]);homework.setStatus(upload.id,"processed","");
  const evidence={fileId:"test-page",page:1,excerpt:"模拟有效作答"};const report=DailyReportSchema.parse({date,memoId:memo.id,updatedAt:"",tasks:[{id:memo.id+":task:0",subject:"数学",title:"模拟作业",requirement:"完成一页",format:"written",coverage:"complete",evidence:[evidence],memoEvidence:[],missing:[],writtenCompletion:{version:"written-v2",status:"done",reason:"均已作答",parts:[{label:"第1题",status:"answered",evidence}]}}],unclassified:[],uncertainties:[],unassigned:[]});
  homework.bump(date);homework.db.exec("UPDATE jobs SET status='done'");homework.publish({id:-1,date,revision:homework.revision(date),kind:"organize",upload_id:null,attempts:1},report,"processed","");return{snapshot:homework.snapshot(date),file,report};
 }};
}
test("deadline is exclusive, later tier replaces earlier tier, no dates before batch day",()=>{
 const r=rule();assert.equal(deadlineMatch(date,r,at(date+"T20:59:59"))?.points,4);assert.equal(deadlineMatch(date,r,at(date+"T21:00:00"))?.points,2);assert.equal(deadlineMatch(date,r,at("2026-12-12T20:59:59"))?.points,2);assert.equal(deadlineMatch(date,r,at("2026-12-12T21:00:00")),undefined);assert.equal(deadlineMatch(date,r,at("2026-12-10T20:00:00")),undefined);assert.equal(deadlineMatch(date,r,NaN),undefined);
});
test("date rule overrides weekly without stacking; conflicting rules and malformed tiers rejected",()=>{
 const a=rule(),b={...rule(),kind:"dates" as const,endsOn:date};assert.equal(deadlineRule(date,[a,b])?.id,b.id);assert.equal(deadlineRule("2026-12-12",[a,b]),undefined);
 assert.ok(HomeworkDeadlineSettingsSchema.safeParse({revision:0,rules:[a,b]}).success);
 for(const rules of [[a,rule()],[{...a,tiers:[...a.tiers].reverse()}],[{...a,tiers:[{dayOffset:0,time:"25:00",points:2}]}],[{...a,kind:"dates"}]])assert.equal(HomeworkDeadlineSettingsSchema.safeParse({revision:0,rules}).success,false);
});
test("parent-only, concurrent edits, next-day rules retain prior-day terms after disable and restart",()=>{
 const f=fixture();try{assert.throws(()=>f.reading.deadlines.save({revision:1,rules:[]},child));assert.throws(()=>f.reading.deadlines.save({revision:0,rules:[]},parent));assert.equal(f.reading.deadlines.plan("2026-12-10"),null);
 f.set(date+"T10:00:00");f.reading.deadlines.save({revision:1,rules:[]},parent);assert.equal(f.reading.deadlines.plan(date)?.rule.id,f.r.id);assert.equal(f.reading.deadlines.plan("2026-12-18"),null);f.reopen();assert.equal(f.reading.deadlines.plan(date)?.rule.id,f.r.id);
 }finally{f.cleanup();}
});
test("late AI confirmation and restarts preserve received-before-deadline credit exactly once",()=>{
 const f=fixture();try{f.set(date+"T20:58:00");f.seed();const worker=new HomeworkRewards(f.homework,f.reading);f.set("2026-12-13T10:00:00");worker.tick();assert.equal(f.reading.balance(),5);worker.tick();assert.equal(f.reading.balance(),5);f.reopen();new HomeworkRewards(f.homework,f.reading).tick();assert.equal(f.reading.balance(),5);assert.equal(f.reading.deadlines.status(date)?.state,"earned");assert.equal(f.reading.deadlines.status(date)?.points,4);
 }finally{f.cleanup();}
});
test("already credited base reward does not suppress missing timed award; base can be disabled",()=>{
 const f=fixture();try{f.set(date+"T20:00:00");f.seed();f.reading.creditHomework(date,0);assert.equal(f.reading.balance(),1);new HomeworkRewards(f.homework,f.reading).tick();assert.equal(f.reading.balance(),5);assert.equal(f.reading.homeworkRewardStatus(date).points,1);
 }finally{f.cleanup();}
 const g=fixture();try{g.reading.setHomeworkRewardRules({dailyPoints:0},parent);g.set(date+"T20:00:00");g.seed();new HomeworkRewards(g.homework,g.reading).tick();assert.equal(g.reading.balance(),4);}finally{g.cleanup();}
});
test("required receipt time is upload completion, not begin time; retry does not rewrite receipt",()=>{
 const f=fixture();try{f.set(date+"T20:59:00");const {file}=f.seed();const old=f.homework.db.prepare("SELECT stored_at FROM upload_receipts WHERE file_id=?").get(file.id)!.stored_at;
 f.set(date+"T21:02:00");f.homework.stored(file.id,"image/png");assert.equal(f.homework.db.prepare("SELECT stored_at FROM upload_receipts WHERE file_id=?").get(file.id)!.stored_at,old);
 // Simulate the actual final byte arriving after the boundary while upload began earlier.
 f.homework.db.prepare("UPDATE upload_receipts SET stored_at=? WHERE file_id=?").run(new Date(at(date+"T21:01:00")).toISOString(),file.id);
 new HomeworkRewards(f.homework,f.reading).tick();assert.equal(f.reading.balance(),3);
 }finally{f.cleanup();}
});
test("optional later photo ignored, required later part included, unknown evidence cannot earn",()=>{
 const f=fixture();try{f.set(date+"T20:00:00");const{snapshot}=f.seed();const original=homeworkCompletedAt(snapshot);
 const extra={...structuredClone(snapshot.uploads.find(u=>u.kind==="homework")!),id:"optional",files:[{id:"optional-file",name:"extra",size:1,stored:true,storedAt:new Date(at("2026-12-13T10:00:00")).toISOString(),pages:[{id:"optional-page",number:1}]}]};snapshot.uploads.push(extra);snapshot.report!.tasks[0].evidence.push({fileId:"optional-page",page:1,excerpt:"可选照片"});assert.equal(homeworkCompletedAt(snapshot),original);
 snapshot.report!.tasks[0].writtenCompletion!.parts.push({label:"必要第二题",status:"answered",evidence:{fileId:"optional-page",page:1,excerpt:"必要作答"}});assert.equal(homeworkCompletedAt(snapshot),at("2026-12-13T10:00:00"));
 extra.files[0].storedAt="";assert.ok(Number.isNaN(homeworkCompletedAt(snapshot)));assert.equal(f.reading.transaction(()=>f.reading.deadlines.credit(date,NaN)),0);
 }finally{f.cleanup();}
});
test("partial completion waits; family confirms original page later without losing early submission",()=>{
 const f=fixture();try{f.set(date+"T20:00:00");const{report}=f.seed();report.tasks[0].writtenCompletion!.status="unclear";f.homework.publish({id:-1,date,revision:f.homework.revision(date),kind:"organize",upload_id:null,attempts:1},report,"processed","");const worker=new HomeworkRewards(f.homework,f.reading);worker.tick();assert.equal(f.reading.balance(),0);
 f.set("2026-12-13T10:00:00");const token=f.homework.snapshot(date).completionFeedback![report.tasks[0].id].token;f.homework.feedback.submit({date,taskId:report.tasks[0].id,token,reason:"writing",note:"",confirm:true,previousId:null},parent);worker.tick();assert.equal(f.reading.balance(),5);
 }finally{f.cleanup();}
});
test("cross-day deadline bonus doubles only for a card active at actual completion; future times rejected",()=>{
 const f=fixture();try{f.set("2026-12-12T19:00:00");f.reading.db.prepare("INSERT INTO boost_cards VALUES(?,?,?,?,?,?)").run(randomUUID(),date,3,f.reading.time(),at("2026-12-12T18:00:00"),at("2026-12-12T21:00:00"));assert.equal(f.reading.transaction(()=>f.reading.deadlines.credit(date,at("2026-12-12T20:00:00"))),0);assert.equal(f.reading.transaction(()=>f.reading.deadlines.credit(date,at("2026-12-12T19:00:00"))),4);assert.equal(f.reading.deadlines.status(date)?.points,4);assert.equal(f.reading.transaction(()=>f.reading.deadlines.credit(date,at("2026-12-12T19:00:00"))),0);
 }finally{f.cleanup();}
});
test("ledger failure rolls back award receipt and next delivery can recover",()=>{
 const f=fixture();try{f.set(date+"T20:00:00");const original=f.reading.award.bind(f.reading);f.reading.award=()=>{throw Error("synthetic failure");};assert.throws(()=>f.reading.transaction(()=>f.reading.deadlines.credit(date,at(date+"T20:00:00"))));assert.equal(f.reading.db.prepare("SELECT count(*) AS n FROM homework_deadline_awards").get()!.n,0);f.reading.award=original;assert.equal(f.reading.transaction(()=>f.reading.deadlines.credit(date,at(date+"T20:00:00"))),4);
 }finally{f.cleanup();}
});
