import assert from "node:assert/strict";
import test from "node:test";
import {createHash} from "node:crypto";
import {createServer} from "node:http";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkHTTP} from "../src/server/homework/http";
import {GradingQuestionSchema,type GradingReading} from "../src/domain/grading";
const date="2026-12-07";
function fixture(){
 const directory=mkdtempSync(join(tmpdir(),"xiaobu-adopt-round-")),store=new HomeworkStore(directory,Date.now,null,false,true);
 const u=store.begin({date,kind:"homework",files:[{name:"synthetic.png",size:1,sha256:"a".repeat(64)}]});
 const file=u.files[0].id,page=file+"-p1";store.stored(file,"image/png");store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(u.id);
 store.recognized(store.claim()!,{pages:[{fileId:page,readable:true,subject:"语文",book:"模拟默写",printedPage:"1",content:"模拟全文",uncertainties:[]}]},["语文"],false,0,"Synthetic fixture");store.db.exec("UPDATE jobs SET status='done'");
 store.transaction(()=>store.grading.queueDay(date,null));const run=store.grading.claim()!;
 const raw=GradingQuestionSchema.parse({kind:"objective",label:"第1题",question:"默写模拟段落",studentAnswer:"模拟全文",expectedAnswer:"模拟全文",verdict:"correct",confidence:"high",explanation:"模拟核对依据",knowledgePoints:["默写"],cause:"原因待确认",causeExplanation:"",nextStep:"",evidence:[{fileId:page,page:1,excerpt:"模拟手写"}]});
 const id=createHash("sha256").update(run.id+":"+raw.label).digest("hex");
 const q={...raw,id,verdict:"uncertain" as const,verification:"uncertain" as const};
 const adjacent={...raw,id:"adjacent",label:"第2题",verification:"agreed" as const};
 store.grading.save(run,{version:"grading-v2",scopeComplete:true,note:"",questions:[q,adjacent]});
 function cache(key:string,value:unknown){store.db.prepare("INSERT OR REPLACE INTO analysis_cache(key,result) VALUES(?,?)").run(key,JSON.stringify(value));}
 function reading(stage:GradingReading["stage"],changes:Partial<typeof raw>={},duplicates=false){
  const content={...raw,...changes};
  if(stage==="inspection")cache(`grade-first:grading-v2:${run.id}`,{scopeComplete:true,note:"",questions:[content]});
  else if(stage==="crossModel")cache(`grade-cross:grading-v2:${run.id}`,[{...content,questionId:id}]);
  else {const key=stage==="verification"?"grade-verify-blind-v2":`grade-focus-blind-v2-${stage==="focusOne"?"one":"two"}`;cache(`${key}:grading-v2:${run.id}`,{scopeComplete:true,omittedLabels:[],checks:Array.from({length:duplicates?2:1},()=>({...content,questionId:id}))});}
 }
 const batch=()=>store.grading.results(date).batches[0];
 const propose=(stage:GradingReading["stage"])=>store.grading.proposeReadingReview(run.id,id,batch().reviewVersions![id],stage);
 return {store,run,id,q,raw,adjacent,batch,reading,propose,close(){store.close();rmSync(directory,{recursive:true,force:true});}};
}
for(const stage of ["inspection","verification","focusOne","focusTwo","crossModel"] as const)test(`parent adopts saved ${stage} without AI, truncation or changing adjacent questions`,()=>{
 const f=fixture();try{
  const long="模拟完整作答。".repeat(180);f.reading(stage,{studentAnswer:long,expectedAnswer:long});
  const cacheBefore=f.store.db.prepare("SELECT * FROM analysis_cache ORDER BY key").all();
  const p=f.propose(stage);assert.equal(p.original,long);assert.equal(p.adoptedStage,stage);assert.equal(p.applied,false);assert.equal(f.batch().result!.questions[0].verdict,"uncertain");
  const receipt=f.store.grading.confirmReview(p.id,"synthetic-parent");assert.equal(receipt.applied,true);assert.deepEqual(f.store.grading.confirmReview(p.id,"synthetic-parent"),receipt);
  const b=f.batch(),q=b.result!.questions[0];assert.equal(q.studentAnswer,long);assert.equal(q.verdict,"correct");assert.equal(q.verification,"agreed");assert.equal(q.familyReview?.adoptedStage,stage);assert.deepEqual(b.result!.questions[1],f.adjacent);
  assert.equal(b.readings![f.id][0].studentAnswer,long);assert.equal(b.readings![f.id][0].stage,stage);assert.equal(f.store.grading.summary(date).uncertain,0);
  assert.deepEqual(f.store.db.prepare("SELECT * FROM analysis_cache ORDER BY key").all(),cacheBefore);
  const audit=f.store.db.prepare("SELECT * FROM grading_reviews").all();assert.equal(audit.length,1);assert.equal(JSON.parse(String(audit[0].previous_question)).verdict,"uncertain");assert.equal(JSON.parse(String(audit[0].reason)).review.adoptedStage,stage);
  assert.equal(f.store.db.prepare("SELECT revision FROM task_completion_versions WHERE date=?").get(date)?.revision,1);
  assert.equal(f.store.db.prepare("SELECT COUNT(*) n FROM learned_memories").get()?.n,0);
 }finally{f.close();}
});
test("adoption synchronizes wrong/correct/blank/feedback with mistakes and retains all saved rounds",()=>{
 const f=fixture();try{
  f.reading("inspection",{verdict:"wrong"});f.reading("verification");f.reading("focusOne",{verdict:"blank",studentAnswer:""});f.reading("focusTwo",{kind:"subjective",verdict:"feedback"});
  let p=f.propose("inspection");f.store.grading.confirmReview(p.id,"parent");assert.equal(f.store.grading.mistakes(null).total,1);
  p=f.propose("verification");f.store.grading.confirmReview(p.id,"parent");assert.equal(f.store.grading.mistakes(null).total,0);assert.equal(f.batch().readings![f.id].length,4);
  p=f.propose("focusOne");f.store.grading.confirmReview(p.id,"parent");assert.equal(f.batch().result!.questions[0].verdict,"blank");assert.equal(f.store.grading.summary(date).blank,1);
  p=f.propose("focusTwo");f.store.grading.confirmReview(p.id,"parent");assert.equal(f.batch().result!.questions[0].verification,"subjective");assert.equal(f.store.grading.mistakes(null).total,0);
 }finally{f.close();}
});
test("missing, ambiguous, unresolved, stale and changed source results cannot be adopted",()=>{
 const f=fixture();try{
  assert.throws(()=>f.propose("crossModel"));f.reading("verification",{},true);assert.throws(()=>f.propose("verification"));
  f.reading("verification",{verdict:"uncertain"});assert.throws(()=>f.propose("verification"));
  f.reading("verification");assert.throws(()=>f.store.grading.proposeReadingReview(f.run.id,f.id,"0".repeat(64),"verification"));
  const preview=f.propose("verification");f.reading("verification",{studentAnswer:"另一份模拟全文"});assert.throws(()=>f.store.grading.confirmReview(preview.id,"parent"));assert.equal(f.batch().result!.questions[0].verdict,"uncertain");assert.equal(f.store.db.prepare("SELECT COUNT(*) n FROM grading_reviews").get()?.n,0);
  const fresh=f.propose("verification");f.store.db.prepare("UPDATE grading_runs SET active=0 WHERE id=?").run(f.run.id);assert.throws(()=>f.store.grading.confirmReview(fresh.id,"parent"));
 }finally{f.close();}
});
test("adoption rejects signature records and source readings mixed with adjacent calculations",()=>{
 const f=fixture();try{
  f.reading("verification",{studentAnswer:"5，7",expectedAnswer:"5"});
  let result=f.batch().result!;result.questions[0].question="2+3";f.store.db.prepare("UPDATE grading_runs SET result=? WHERE id=?").run(JSON.stringify(result),f.run.id);assert.throws(()=>f.propose("verification"));
  result.questions[0]={...result.questions[0],label:"家长签名",question:"请家长签名",knowledgePoints:[]};f.store.db.prepare("UPDATE grading_runs SET result=? WHERE id=?").run(JSON.stringify(result),f.run.id);assert.throws(()=>f.propose("verification"));
 }finally{f.close();}
});
test("only a parent can request or confirm a round; clients cannot inject result fields",async()=>{
 const f=fixture();f.reading("verification");let role:"child"|"parent"="child",ticks=0;
 const http=new HomeworkHTTP(f.store,{tick(){ticks++;}} as never),server=createServer((req,res)=>void http.handle(req,res,{id:"synthetic-parent",username:"synthetic",name:"模拟家长",role}));
 await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
 const send=(path:string,body:unknown)=>fetch(`http://127.0.0.1:${(server.address() as {port:number}).port}/assistant-api/learning/grading/${path}`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 try{
  const input={runId:f.run.id,questionId:f.id,base:f.batch().reviewVersions![f.id],stage:"verification"};
  assert.equal((await send("adopt-reading",input)).status,403);role="parent";assert.equal((await send("adopt-reading",{...input,original:"forged"})).status,400);
  const p=await (await send("adopt-reading",input)).json();role="child";assert.equal((await send("confirm",{id:p.id})).status,403);role="parent";assert.equal((await send("confirm",{id:p.id})).status,200);assert.equal(ticks,1);assert.equal(f.batch().result!.questions[0].verdict,"correct");
 }finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));f.close();}
});
