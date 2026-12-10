import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkWorker} from "../src/server/homework/worker";
import {DailyReportSchema} from "../src/domain/homework";
import {MemoRecognitionSchema,AI_INSTRUCTIONS} from "../src/domain/ai-contracts";
import {MemoEditSchema} from "../src/domain/clarifications";
import {isReceiptTask} from "../src/domain/submission-policy";
import {taskSubmission} from "../src/domain/task-submission";
import {isWrittenTask} from "../src/domain/written-completion";
import {ReceiptInspectionSchema,evaluateReceiptInspection} from "../src/domain/receipt-completion";
import {homeworkSummary} from "../src/domain/homework-summary";
import {isHomeworkDayComplete} from "../src/domain/homework-reward";
import {homeworkCompletedAt} from "../src/domain/homework-completed-at";
import type {Viewer} from "../src/domain/accounts";

const date="2026-11-20",parent:Viewer={id:"parent",name:"模拟家长",role:"parent",username:"qa"},child:Viewer={...parent,id:"child",role:"child"};
const evidence={fileId:"photo",page:1,excerpt:"回执底部签字栏可见手写笔迹"};
const receipt={title:"回执",requirement:"请家长阅读通知并签字。",format:"other"};
test("receipts have a distinct category across recognition, manual edits and legacy records; academic signatures stay academic",()=>{
 for(const value of [receipt,{...receipt,title:"安全告知书"},{...receipt,title:"通知签收"},{title:"行政事项",requirement:"家长签收",format:"receipt"}]){
  assert.ok(isReceiptTask(value));assert.equal(taskSubmission(value),"receipt");assert.equal(isWrittenTask(value),false);
 }
 for(const title of ["试卷签字","订正并签字","订签","阅读理解《一封回执》","完成练习册"]){const t={title,requirement:"按要求完成后签字",format:"written"};assert.equal(isReceiptTask(t),false);assert.ok(isWrittenTask(t));}
 assert.equal(isReceiptTask({title:"通知",requirement:"阅读通知，无需交材料",format:"reading"}),false);
 assert.equal(isReceiptTask({title:"天气",requirement:"今天下雨了",format:"other"}),false);
 assert.equal(MemoRecognitionSchema.parse({date,readable:true,assignments:[{...receipt,format:"receipt",subject:"语文",evidence:[evidence]}],uncertainties:[]}).assignments[0].format,"receipt");
 assert.ok(MemoEditSchema.safeParse({requestId:"11111111-1111-4111-8111-111111111111",date,revision:1,entryId:"memo:task:0",entry:{...receipt,format:"receipt",subject:"语文"}}).success);
 assert.match(AI_INSTRUCTIONS.assess_written_completion,/completionMode为receipt/);
});
test("only matched, visible required signatures finish a receipt; labels, dates, cropped fields and foreign documents do not",()=>{
 const value={documentMatched:true,scopeComplete:true,signatures:[{label:"家长签字栏",status:"present",evidence}]};
 const inspect=(change:Record<string,unknown>)=>evaluateReceiptInspection(ReceiptInspectionSchema.parse({...value,...change}));
 assert.equal(inspect({}).status,"done");
 assert.equal(inspect({signatures:[{...value.signatures[0],status:"missing"}]}).status,"incomplete");
 for(const change of [{scopeComplete:false},{documentMatched:false},{signatures:[]},{signatures:[{...value.signatures[0],status:"unclear"}]}])assert.equal(inspect(change).status,"unclear");
 assert.equal(inspect({signatures:[...value.signatures,{label:"另一份回执签字处",status:"missing",evidence}]}).status,"incomplete");
});

function fixture(withPhoto=true){
 const root=mkdtempSync(join(tmpdir(),"xb-receipt-")),now=()=>Date.parse(date+"T13:00:00+08:00"),store=new HomeworkStore(root,now,null,false,false);
 const record=(kind:"memo"|"homework")=>{
  const u=store.begin({date,kind,files:[{name:"synthetic.png",size:1,sha256:(kind==="memo"?"a":"b").repeat(64)}]});const file=u.files[0].id,page=file+"-p1";
  store.stored(file,"image/png");store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(u.id);
  store.recognized(store.claim()!,kind==="memo"?{date,readable:true,assignments:[{...receipt,subject:"语文",evidence:[{...evidence,fileId:page}]}],uncertainties:[]}:{pages:[{fileId:page,subject:"语文",readable:true,book:null,printedPage:null,content:"模拟通知回执；签字内容不转录",uncertainties:[]}]},["语文"],false,0,"");store.db.exec("UPDATE jobs SET status='done'");return{u,page};
 };
 const memo=record("memo"),photo=withPhoto?record("homework"):null;
 const report=DailyReportSchema.parse({date,memoId:memo.u.id,updatedAt:"",uncertainties:[],unassigned:[],tasks:[{...receipt,id:memo.u.id+":task:0",subject:"语文",coverage:photo?"complete":"none",evidence:photo?[{...evidence,fileId:photo.page}]:[],memoEvidence:[],missing:[]}]});
 store.publish({id:-1,date,revision:store.revision(date),kind:"organize",upload_id:null,attempts:1},report,"processed","");
 return {store,photo,task:store.snapshot(date).report!.tasks[0],close(){store.close();rmSync(root,{recursive:true,force:true});}};
}
test("legacy receipts allow parent manual completion without photos, survive restart-compatible reads, and preserve raw report, jobs and AI usage",()=>{
 const f=fixture(false);try{
  const {store,task}=f,token=task.completionToken!;assert.ok(token);
  const raw=store.db.prepare("select report from days where date=?").get(date),jobs=store.db.prepare("select * from jobs").all(),quota=store.quota();
  assert.equal(homeworkSummary(store.snapshot(date))!.rows[0].receiptTask,true);
  assert.throws(()=>store.completions.set(date,task.id,token,true,child),/请家长/);
  assert.equal(isHomeworkDayComplete(store.snapshot(date)),false);
  store.completions.set(date,task.id,token,true,parent);store.completions.set(date,task.id,token,true,parent);
  let snapshot=store.snapshot(date);assert.equal(homeworkSummary(snapshot)!.rows[0].activity.text,"已完成（手动）");assert.ok(isHomeworkDayComplete(snapshot));assert.ok(Number.isFinite(homeworkCompletedAt(snapshot)));
  snapshot.status="needs_rescan";assert.ok(isHomeworkDayComplete(snapshot),"optional photo absent does not block parent confirmation");
  assert.equal(store.completions.revision(date),1);assert.deepEqual(store.quota(),quota);assert.deepEqual(store.db.prepare("select * from jobs").all(),jobs);assert.deepEqual(store.db.prepare("select report from days where date=?").get(date),raw);
  assert.throws(()=>store.completions.set(date,task.id,"0".repeat(64),true,parent),/要求已更新/);
  store.completions.set(date,task.id,token,false,parent);assert.equal(isHomeworkDayComplete(store.snapshot(date)),false);
 }finally{f.close();}
});
for(const mode of ["present","missing","unclear","foreign","normal"] as const)test(`focused signature check ${mode} works independently of written grading and never sends another task or grades the notice`,async()=>{
 const f=fixture(),{store,task,photo}=f;let worker:HomeworkWorker|undefined,calls=0;
 try{
  const token=store.feedback.token(date,task),raw=store.upload(photo!.u.id)!.result;
  worker=new HomeworkWorker(store,()=>({async run(kind,schema,metadata,images){calls++;const input=metadata as any;if(mode==="normal"&&kind==="organize_homework")return schema.parse({readable:true,subjects:["语文"],matches:[{taskId:task.id,coverage:"complete",evidence:[{...evidence,fileId:photo!.page}],missing:[]}],unassigned:[],uncertainties:[]});assert.equal(kind,"assess_written_completion");assert.equal(input.completionMode,"receipt");assert.deepEqual(input.pages.map((p:any)=>p.fileId),[photo!.page]);assert.deepEqual(images?.map(p=>p.fileId),[photo!.page]);return schema.parse({documentMatched:true,scopeComplete:true,signatures:[{label:"家长签字栏",status:mode==="foreign"||mode==="normal"?"present":mode,evidence:{...evidence,fileId:mode==="foreign"?"another-task":photo!.page}}]});}}),{images:(pages:any[])=>pages.map(p=>({fileId:p.id,page:p.number,mimeType:"image/png",base64:"AA=="}))} as any);
  if(mode==="normal")store.bump(date);else store.retryCompletion(date,task.id,token);assert.throws(()=>store.retryCompletion(date,task.id,token),/正在处理/);await worker.tick();
  let snapshot=store.snapshot(date);
  if(mode==="foreign"){assert.equal(snapshot.report!.tasks[0].writtenCompletion,null);assert.ok(snapshot.pending);return;}
  const result=snapshot.report!.tasks[0].writtenCompletion!;assert.equal(result.version,"receipt-v1");assert.equal(result.status,mode==="present"||mode==="normal"?"done":mode==="missing"?"incomplete":"unclear");
  assert.equal(homeworkSummary(snapshot)!.rows[0].activity.text,mode==="present"||mode==="normal"?"已签字完成":mode==="missing"?"待签字":"签字待核对");assert.equal(isHomeworkDayComplete(snapshot),mode==="present"||mode==="normal");assert.equal(store.db.prepare("select count(*) n from grading_runs").get()!.n,0);assert.equal(store.upload(photo!.u.id)!.result,raw);
  store.retryCompletion(date,task.id,store.feedback.token(date,snapshot.report!.tasks[0]));await worker.tick();assert.equal(calls,mode==="normal"?2:1,"same source reuses only signature cache");
 }finally{worker?.stop();f.close();}
});
