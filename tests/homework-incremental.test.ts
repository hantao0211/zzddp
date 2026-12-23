import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {z} from "zod";
import type {Subject} from "../src/domain/contracts";
import type {AITask} from "../src/domain/ai-contracts";
import {ExtractedHomeworkSchema} from "../src/domain/homework";
import {homeworkSummary} from "../src/domain/homework-summary";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkConversation} from "../src/server/homework/conversation";
import {HomeworkWorker} from "../src/server/homework/worker";
import {AIServiceError,type StructuredAI,type AIImage} from "../src/server/ai/provider";
const date="2026-11-20",hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
function fixture(written=false){
 const dir=mkdtempSync(join(tmpdir(),"xiaobu-incremental-"));let now=Date.parse(date+"T04:00:00Z");
 const store=new HomeworkStore(dir,()=>now,null,written),calls:{task:AITask;input:any;images:AIImage[]}[]=[];
 let hook:((input:any)=>Promise<void>)|undefined,unreadable:Subject|undefined;
 const ai:StructuredAI={async run<T>(task:AITask,schema:z.ZodType<T>,input:unknown,images:AIImage[]=[]){
  const value=input as any;calls.push({task,input:value,images});
  if(task==="assess_written_completion")return schema.parse({scopeComplete:true,reason:"模拟书面题均有作答",parts:value.pages.map((p:any,index:number)=>({label:"第"+(index+1)+"部分",status:"answered",evidence:{fileId:p.fileId,page:p.page,excerpt:"模拟手写"}}))});
  assert.equal(task,"organize_homework");await hook?.(value);
  return schema.parse({readable:unreadable!==value.candidates[0].subject,subjects:[...new Set(value.candidates.map((t:any)=>t.subject))],matches:value.candidates.map((t:any)=>({taskId:t.id,coverage:"complete",evidence:value.extractedPages.filter((p:any)=>p.subject===t.subject).map((p:any)=>({fileId:p.fileId,page:1,excerpt:"模拟作答"})),missing:[]})).filter((m:any)=>m.evidence.length),unassigned:[],uncertainties:[]});
 }};
 const pipeline={async convert(){throw Error("Seeded records need no conversion");},images(pages:{id:string}[]){return pages.map(p=>({fileId:p.id,mimeType:"image/jpeg" as const,base64:"synthetic"}));}};
 let worker=new HomeworkWorker(store,()=>ai,pipeline);
 function seed(kind:"memo"|"homework",subject:Subject|null,seed:string,targetTaskId?:string,content="模拟作答"){
  now+=1000;
  const upload=store.begin({date,kind,targetTaskId,files:[{name:seed+".png",size:1,sha256:hash(seed)}]});
  store.stored(upload.files[0].id,"image/png");store.finalize(upload.id);
  const job=store.claim()!;assert.equal(job.upload_id,upload.id);const file=store.files(upload.id)[0],id=file.id+"-p1";store.setPages(file.id,[{id,file_id:file.id,number:1}]);
  const result=kind==="memo"?{date,readable:true,assignments:(["数学","英语","语文"] as Subject[]).map(s=>({subject:s,title:s+"练习",requirement:s+"第1页",format:"written",evidence:[{fileId:id,page:1,excerpt:s}]})),uncertainties:[]}:{pages:[{fileId:id,readable:true,subject,book:"模拟作业",printedPage:seed,content,uncertainties:[],studyTrace:null}]};
  store.recognized(job,result,subject?[subject]:[],false,1,"");return {uploadId:upload.id,pageId:id};
 }
 async function drain(){for(let i=0;i<20;i++)if(!await worker.tick())return;throw Error("Queue did not drain");}
 return {store,calls,seed,drain,ai,worker:()=>worker,restart(){worker.stop();worker=new HomeworkWorker(store,()=>ai,pipeline);},setHook(value:typeof hook){hook=value;},setUnreadable(subject:Subject){unreadable=subject;},cleanup(){worker.stop();store.close();rmSync(dir,{recursive:true,force:true});}};
}
test("supplemental math uploads reuse all other subjects across worker restart, and pending UI keeps prior judgements",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","语文","chinese");f.seed("homework","数学","math-1");f.seed("homework","英语","english");await f.drain();
  assert.equal(f.calls.length,3);const previous=f.store.snapshot(date).report!;const english=previous.tasks.find(t=>t.subject==="英语")!;
  f.calls.length=0;f.restart();const added=f.seed("homework","数学","math-2");
  const pending=f.store.snapshot(date);assert.equal(pending.pending,true);assert.deepEqual(pending.processing?.subjects,["数学"]);assert.ok(!pending.processing?.memo);
  const rows=homeworkSummary(pending)!.rows;assert.ok(rows.every(r=>r.photo.text==="已收到"));assert.equal(rows.find(r=>r.subject==="数学")!.updating,true);assert.equal(rows.find(r=>r.subject==="英语")!.updating,false);
  await f.drain();assert.equal(f.calls.length,1);assert.ok(f.calls[0].input.candidates.every((t:any)=>t.subject==="数学"));assert.equal(f.calls[0].input.extractedPages.length,2);
  const report=f.store.snapshot(date).report!;assert.deepEqual(report.tasks.find(t=>t.subject==="英语"),english);assert.ok(report.organizedUploadIds?.includes(added.uploadId));
 }finally{f.cleanup();}
});
test("a legacy whole-day cache primes unchanged subject scopes without paid reanalysis",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","语文","chinese");f.seed("homework","数学","math-1");f.seed("homework","英语","english");await f.drain();
  const report=f.store.snapshot(date).report!,defaults=report.tasks.map(t=>({id:t.id,subject:t.subject,title:t.title,requirement:t.requirement,format:t.format,memoEvidence:t.memoEvidence,writtenCompletion:null,coverage:"none",evidence:[],reviewActivity:null,missing:["尚未收到可对应的作业材料。"]}));
  const pages=f.store.uploads(date).filter(u=>u.kind==="homework").flatMap(u=>ExtractedHomeworkSchema.parse(JSON.parse(u.result!)).pages);
  f.store.db.exec("DELETE FROM analysis_cache WHERE key LIKE 'organize:%'");
  const key="organize:v3:"+hash({tasks:defaults,homework:pages,reviewPolicy:null,writtenCompletionEnabled:false});
  const result={readable:true,subjects:["数学","英语","语文"],matches:report.tasks.map(t=>({taskId:t.id,coverage:t.coverage,evidence:t.evidence,missing:t.missing})),unassigned:[],uncertainties:[]};
  f.store.db.prepare("INSERT INTO analysis_cache(key,result) VALUES(?,?)").run(key,JSON.stringify(result));
  f.calls.length=0;f.seed("homework","数学","math-2");await f.drain();assert.equal(f.calls.length,1);assert.equal(f.calls[0].input.candidates[0].subject,"数学");
 }finally{f.cleanup();}
});
test("one unreadable subject does not invalidate another subject's coverage",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","数学","math");f.seed("homework","英语","english");f.setUnreadable("英语");await f.drain();
  const tasks=f.store.snapshot(date).report!.tasks;assert.equal(tasks.find(t=>t.subject==="数学")!.coverage,"complete");assert.equal(tasks.find(t=>t.subject==="英语")!.coverage,"uncertain");
 }finally{f.cleanup();}
});
test("unknown subjects receive a conservative joint pass, without guessing a subject",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","数学","math");f.seed("homework",null,"unreadable");await f.drain();
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].input.candidates.length,3);assert.equal(f.calls[0].input.extractedPages.length,2);assert.equal(f.store.snapshot(date).status,"needs_rescan");
 }finally{f.cleanup();}
});
test("a new upload supersedes parallel organization before later stages and reuses completed scopes",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","数学","math");f.seed("homework","英语","english");
  let release!:()=>void,entered!:()=>void;const waiting=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
  f.setHook(async()=>{entered();await gate;});const current=f.worker().tick();await waiting;
  f.store.bump(date);release();await current;assert.equal(f.calls.length,2);assert.equal(f.store.snapshot(date).report,null,"Obsolete partial results must not replace the current report");
  f.setHook(undefined);await f.drain();assert.equal(f.calls.length,2,"The completed scope is cached and reused by the latest job");assert.equal(f.store.snapshot(date).status,"processed");
 }finally{f.cleanup();}
});
test("continuous uploads coalesce obsolete queued organizations and do not leave a day stuck pending",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");for(let i=0;i<8;i++)f.store.bump(date);
  assert.equal((f.store.db.prepare("SELECT COUNT(*) n FROM jobs WHERE kind='organize' AND status='queued'").get() as {n:number}).n,1);
  await f.drain();assert.equal(f.store.snapshot(date).pending,false);
 }finally{f.cleanup();}
});

test("supplemental pages inspect only changed written work and keep other subjects' completed results",async()=>{
 const f=fixture(true);try{
  f.seed("memo",null,"memo");const chinese=f.seed("homework","语文","chinese");f.seed("homework","数学","math-1");await f.drain();
  const before=f.store.snapshot(date).report!.tasks.find(t=>t.subject==="语文")!;assert.equal(before.writtenCompletion?.status,"done");
  f.calls.length=0;f.seed("homework","数学","math-2");await f.drain();
  assert.deepEqual(f.calls.map(c=>c.task),["organize_homework","assess_written_completion"]);
  assert.equal(f.calls[1].images.length,2);assert.ok(f.calls[1].images.every(i=>i.fileId!==chinese.pageId));
  assert.deepEqual(f.store.snapshot(date).report!.tasks.find(t=>t.subject==="语文"),before);
 }finally{f.cleanup();}
});

test("memo edits refresh the title before rechecking and can recover from an incomplete multi-page result", async () => {
  const f = fixture(true);
  try {
    f.seed("memo", null, "memo");
    const exercise = f.seed("homework", "英语", "exercise");
    const dictation = f.seed("homework", "英语", "dictation");
    f.seed("homework", "数学", "math");
    await f.drain();
    const oldReport = f.store.snapshot(date).report!;
    const unchanged = oldReport.tasks.find(task => task.subject === "数学");
    const conversation = new HomeworkConversation(f.store);
    const context = conversation.context(date);
    const { entryId, ...entry } = context.entries.find(item => item.subject === "英语")!;
    const title = "英语练习（除默写部分）";
    conversation.editEntry({ requestId: randomUUID(), date, revision: context.revision, entryId, entry: { ...entry, title } }, "test-owner");

    const pending = f.store.snapshot(date);
    const edited = pending.report!.tasks.find(task => task.subject === "英语")!;
    assert.equal(edited.title, title);
    assert.equal(edited.writtenCompletion, null);
    assert.equal(edited.evidence.length, 2);
    assert.equal(homeworkSummary(pending)!.rows.find(row => row.id === edited.id)!.activity.text, "重新检查中");
    assert.deepEqual(pending.report!.tasks.find(task => task.subject === "数学"), unchanged);
    const job = f.store.claim()!;
    f.store.fail(job, "模拟整理失败", false);
    assert.equal(homeworkSummary(f.store.snapshot(date))!.rows.find(row => row.id === edited.id)!.activity.text, "待重试");
    const rawReport = f.store.db.prepare("SELECT report FROM days WHERE date=?").get(date) as { report: string };
    assert.equal(JSON.parse(rawReport.report).tasks.find((task: { id: string }) => task.id === edited.id).title, entry.title);

    const run = f.ai.run.bind(f.ai);
    const checked: string[][] = [];
    f.ai.run = async (task, schema, input, images = []) => {
      if (task !== "assess_written_completion") return run(task, schema, input, images);
      const metadata = input as { title: string; scopePolicy: string };
      assert.equal(metadata.title, title);
      assert.match(metadata.scopePolicy, /排除项不计入/u);
      const ids = images.map(image => image.fileId);
      checked.push(ids);
      if (ids.length > 1) throw new AIServiceError("INCOMPLETE_RESPONSE", true, "simulated truncation");
      return schema.parse({ scopeComplete: true, reason: "模拟检查", parts: ids[0] === dictation.pageId ? [] : [{
        label: "第1题", status: "answered", evidence: { fileId: exercise.pageId, page: 1, excerpt: "模拟已填写" },
      }] });
    };
    f.store.retryDay(date);
    await f.drain();
    const finished = f.store.snapshot(date);
    assert.equal(finished.pending, false);
    assert.equal(finished.memoEdits, undefined);
    assert.equal(finished.report!.tasks.find(task => task.id === edited.id)!.writtenCompletion?.status, "done");
    assert.deepEqual(checked, [[exercise.pageId, dictation.pageId], [exercise.pageId], [dictation.pageId]]);
    f.restart();
    f.store.bump(date);
    await f.drain();
    assert.equal(checked.length, 3, "Successful split results must be reused on later reorganization");
  } finally { f.cleanup(); }
});


test("contradictory completeness and an omitted subject label remain conservative without retrying the whole day",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");f.seed("homework","数学","math");f.seed("homework","英语","english");
  const run=f.ai.run.bind(f.ai);f.ai.run=async<T>(task:AITask,schema:z.ZodType<T>,input:unknown,images:AIImage[]=[])=>{
    const result=await run(task,schema,input,images) as any;
    if((input as any).candidates[0].subject==="英语"){result.subjects=[];result.matches[0].missing=["缺少第2页"];}
    return schema.parse(result);
  };
  await f.drain();const snapshot=f.store.snapshot(date);assert.equal(snapshot.pending,false);assert.equal(snapshot.status,"processed");
  assert.equal(snapshot.report!.tasks.find(t=>t.subject==="数学")!.coverage,"complete");assert.equal(snapshot.report!.tasks.find(t=>t.subject==="英语")!.coverage,"partial");
  assert.equal(f.calls.length,2);
 }finally{f.cleanup();}
});
test("a claimed complete oral task is retained as uncertain rather than causing a retry or false completion",async()=>{
 const f=fixture();try{
  const memo=f.seed("memo",null,"memo");f.seed("homework","英语","english");
  const value=JSON.parse(f.store.upload(memo.uploadId)!.result!);value.assignments.find((a:any)=>a.subject==="英语").format="oral";
  f.store.db.prepare("UPDATE uploads SET result=? WHERE id=?").run(JSON.stringify(value),memo.uploadId);
  await f.drain();const snapshot=f.store.snapshot(date);assert.equal(snapshot.pending,false);assert.equal(snapshot.status,"processed");
  assert.equal(snapshot.report!.tasks.find(t=>t.subject==="英语")!.coverage,"uncertain");assert.equal(f.calls.length,1);
 }finally{f.cleanup();}
});


test("a contradictory completeness flag cannot turn another subject's page into partial evidence",async()=>{
 const f=fixture();try{
  f.seed("memo",null,"memo");const math=f.seed("homework","数学","math");f.seed("homework",null,"unknown");
  const run=f.ai.run.bind(f.ai);f.ai.run=async<T>(task:AITask,schema:z.ZodType<T>,input:unknown,images:AIImage[]=[])=>{
    const result=await run(task,schema,input,images) as any;
    result.matches.push({taskId:(input as any).candidates.find((t:any)=>t.subject==="英语").id,coverage:"complete",missing:["缺少另一页"],evidence:[{fileId:math.pageId,page:1,excerpt:"错误科目的页面"}]});
    return schema.parse(result);
  };
  await f.worker().tick();assert.equal(f.store.snapshot(date).report,null);assert.equal(f.store.snapshot(date).status,"retrying");
 }finally{f.cleanup();}
});

test("a second edit and undo project the correct applied version without borrowing another subject's photos",async()=>{
 const f=fixture(true);try{
  f.seed("memo",null,"memo");f.seed("homework","英语","english");f.seed("homework","数学","math");await f.drain();
  const service=new HomeworkConversation(f.store),owner="test-owner";
  const edit=(changes:Record<string,string>)=>{const state=service.context(date),{entryId,...entry}=state.entries.find(e=>e.subject==="英语")!;return service.editEntry({requestId:randomUUID(),date,revision:state.revision,entryId,entry:{...entry,...changes}},owner);};
  const first=edit({title:"英语口语练习"});await f.drain();
  const applied=f.store.snapshot(date).report!.tasks.find(t=>t.subject==="英语")!;
  const second=edit({title:"英语练习（除默写部分）"});
  assert.equal(f.store.snapshot(date).report!.tasks.find(t=>t.id===applied.id)!.title,"英语练习（除默写部分）");
  service.undo(second.id,owner);
  assert.equal(f.store.snapshot(date).report!.tasks.find(t=>t.id===applied.id)!.title,first.title);
  assert.equal(f.store.snapshot(date).memoEdits,undefined,"Undo to the applied version may safely retain its result");
  service.undo(first.id,owner);
  const undone=f.store.snapshot(date).report!.tasks.find(t=>t.id===applied.id)!;
  assert.equal(undone.title,"英语练习");assert.equal(undone.writtenCompletion,null);assert.deepEqual(f.store.snapshot(date).memoEdits,[applied.id]);
  edit({subject:"语文",title:"语文练习修正"});
  const changed=f.store.snapshot(date).report!.tasks.find(t=>t.id===applied.id)!;
  assert.equal(changed.subject,"语文");assert.equal(changed.coverage,"none");assert.deepEqual(changed.evidence,[]);
 }finally{f.cleanup();}
});

test("a two-page 16-word dictation marked other gets a completion check from the existing photos",async()=>{
 const f=fixture(true);try{
  const memo=f.seed("memo",null,"memo"),first=f.seed("homework","英语","dictation-first"),second=f.seed("homework","英语","dictation-second");
  const raw=JSON.parse(f.store.upload(memo.uploadId)!.result!);const entry=raw.assignments.find((a:any)=>a.subject==="英语");entry.title="课外默写单词16个";entry.requirement="默写16个单词并订正";entry.format="other";
  f.store.db.prepare("UPDATE uploads SET result=? WHERE id=?").run(JSON.stringify(raw),memo.uploadId);
  const extracts=[first,second].map(u=>f.store.upload(u.uploadId)!.result);
  const run=f.ai.run.bind(f.ai);f.ai.run=async(task,schema,input,images=[])=>{
   if(task!=="assess_written_completion")return run(task,schema,input,images);
   assert.equal((input as any).title,entry.title);assert.deepEqual(images.map(p=>p.fileId),[first.pageId,second.pageId]);
   return schema.parse({scopeComplete:true,reason:"两张照片各8个词，16项均有作答",parts:images.flatMap(p=>Array.from({length:8},(_,i)=>({label:`第${i+1}个词`,status:"answered",evidence:{fileId:p.fileId,page:1,excerpt:"模拟已写单词"}})))});
  };
  await f.drain();const state=f.store.snapshot(date),task=state.report!.tasks.find(t=>t.title===entry.title)!;
  assert.equal(task.format,"other","Keep the original OCR category intact");assert.equal(task.writtenCompletion?.status,"done");assert.equal(task.writtenCompletion?.parts.length,16);assert.equal(homeworkSummary(state)!.rows.find(r=>r.id===task.id)!.activity.text,"已做完");
  assert.deepEqual([first,second].map(u=>f.store.upload(u.uploadId)!.result),extracts);
 }finally{f.cleanup();}
});
test("a complete match on a faint page preserves evidence and lets other subjects finish", async()=>{
 const f=fixture(true);
 try {
  f.seed("memo",null,"memo");
  const {uploadId,pageId}=f.seed("homework","语文","faint");
  f.seed("homework","数学","clear");
  f.store.db.prepare("UPDATE uploads SET result=json_set(result,'$.pages[0].readable',json('false')) WHERE id=?").run(uploadId);
  await f.drain();
  const s=f.store.snapshot(date),tasks=s.report!.tasks;
  assert.equal(s.status,"needs_rescan");
  const faint=tasks.find(t=>t.subject==="语文")!;
  assert.equal(faint.coverage,"uncertain");
  assert.equal(faint.evidence[0].fileId,pageId);
  assert.equal(faint.writtenCompletion?.status,"unclear");
  assert.equal(tasks.find(t=>t.subject==="数学")!.writtenCompletion?.status,"done");
 }finally{f.cleanup();}
});
test("a second targeted task does not change the first task's independently established photo scope",async()=>{
 const f=fixture(true);
 try{
  const memo=f.seed("memo",null,"memo");
  f.store.db.prepare("UPDATE uploads SET result=json_set(result,'$.assignments[1].subject','数学','$.assignments[1].title','另一本练习') WHERE id=?").run(memo.uploadId);
  await f.drain();
  const [a,b]=f.store.snapshot(date).report!.tasks;
  const first=f.seed("homework","数学","book-a",a.id);
  await f.drain();
  assert.equal(f.store.snapshot(date).report!.tasks[0].writtenCompletion?.status,"done");
  f.seed("homework","数学","book-b",b.id);
  await f.drain();
  const current=f.store.snapshot(date).report!.tasks;
  assert.equal(current[0].coverage,"complete");
  assert.equal(current[0].writtenCompletion?.status,"done");
  assert.deepEqual(current[0].evidence.map(e=>e.fileId),[first.pageId]);
  assert.ok(current[1].evidence.every(e=>e.fileId!==first.pageId));
  const extra=f.seed("homework","数学","book-a-extra",a.id);
  await f.drain();
  assert.ok(f.store.snapshot(date).report!.tasks[0].evidence.some(e=>e.fileId===extra.pageId));
 }finally{f.cleanup();}
});

test("a corrected numbered review worksheet uses both photos for written inspection despite a stale reading format",async()=>{
 for(const [title,mismatch] of [
   ["完成 复习（4）",false],["完成复习4",false],["完成 复习4",false],["完成 《复习4》",false],
   ["完全 复习（4）",false],["复习4",false],["完成复习4",true],
 ] as const){
  const f=fixture(true);
  try {
   f.seed("memo",null,"memo");await f.drain();
   const conversation=new HomeworkConversation(f.store);
   const edit=(title:string)=>{
    const context=conversation.context(date);
    const {entryId,...entry}=context.entries.find(item=>item.subject==="数学")!;
    conversation.editEntry({requestId:randomUUID(),date,revision:context.revision,entryId,
     entry:{...entry,title,requirement:"进行数学复习；原文所写编号需确认。",format:"reading"}},"test-owner");
   };
   edit("复习（范围待确认）");await f.drain();
   const task=f.store.snapshot(date).report!.tasks[0];
   assert.equal(task.format,"reading");
   const first=f.seed("homework","数学","a",task.id,"页眉：练习4；第六单元 复习（"+(mismatch?5:4)+"）。\n1. 计算。2.（1）列式。");
   const next=f.seed("homework","数学","b",task.id,"（2）接上页。3. 比较。");
   await f.drain();
   edit(title);await f.drain();
   const snap=f.store.snapshot(date),result=snap.report!.tasks[0];
   assert.equal(result.format,"written");
   assert.equal(result.requirement,title);
   assert.equal(result.title,title);
   const match=f.calls.filter(c=>c.task==="organize_homework"&&c.input.candidates[0].title===result.title).at(-1)!;
   assert.equal(match.input.candidates[0].writtenCompletionCheck,true);
   assert.match(match.input.instructions,/跨页题号/);
   const inspect=f.calls.find(c=>c.task==="assess_written_completion"&&c.input.title===result.title)!;
   assert.deepEqual(inspect.input.pages.map((p:any)=>p.fileId).sort(),[first.pageId,next.pageId].sort());
   assert.equal(result.writtenCompletion?.status,mismatch?"unclear":"done");
   if(mismatch)assert.match(result.missing.join(""),/编号不符/);
   else assert.equal(homeworkSummary(snap)!.rows[0].activity.text,"已做完");
  } finally {f.cleanup();}
 }
});

test("a numbered worksheet does not override oral review, exceptions or a real blank", async()=>{
 const {resolveWorksheet}=await import("../src/domain/numbered-worksheet");
 const {taskSubmission}=await import("../src/domain/task-submission");
 const {usesReviewTraces}=await import("../src/domain/review-policy");
 const {inferTaskScope}=await import("../src/domain/inferred-scope");
 const {DailyReportSchema}=await import("../src/domain/homework");
 const base={title:"完成复习（6）",format:"reading",requirement:"复习；原文编号待确认。第4题不用做。"};
 for(const entry of [{...base,format:"oral"},{...base,title:"复习第六单元"},{...base,requirement:"只需口头复习，无需书面提交。"}]){
  assert.deepEqual(resolveWorksheet(entry),entry);
 }
 assert.equal(resolveWorksheet(base).format,"written");
 assert.match(resolveWorksheet(base).requirement,/第4题不用做/);
 for (const title of ["完成《复习6》","完成 «复习 ６»","完成复习(6)","完成「复习（6）」","完成复习6"]){
  const entry=resolveWorksheet({...base,title,requirement:"完成复习（6）"});
  assert.equal(taskSubmission(entry),"written",title);
  assert.equal(usesReviewTraces(entry),false,title);
  assert.equal(entry.title,title);
 }
 assert.equal(resolveWorksheet({...base,title:"完成复习2次"}).format,"reading");
 const updated=resolveWorksheet({...base,requirement:"原文编号待确认。只做第3题，家长签字。"});
 assert.match(updated.requirement,/只做第3题，家长签字/);
 assert.equal(taskSubmission(updated),"written");
 assert.equal(usesReviewTraces(updated),false);
 const evidence={fileId:"first",page:1,excerpt:"模拟题干"};
 const pages=ExtractedHomeworkSchema.parse({pages:[{fileId:"first",subject:"数学",readable:true,content:"页眉：复习（6）",printedPage:null,book:null,uncertainties:[]}]}).pages;
 for(const status of ["incomplete","unclear"]){
  const task=DailyReportSchema.parse({date,memoId:"memo",updatedAt:"",uncertainties:[],unassigned:[],tasks:[{id:"t",subject:"数学",title:base.title,requirement:base.title,format:"written",evidence:[evidence],memoEvidence:[],missing:[],coverage:"complete",writtenCompletion:{version:"written-v2",status,scopeComplete:status==="incomplete",reason:"模拟",parts:[{label:"第1题",status:status==="incomplete"?"blank":"answered",evidence}]}}]}).tasks[0];
  assert.equal(inferTaskScope(task,pages).writtenCompletion?.status,status);
 }
});

test("short titles need a matching directed heading and cannot override oral instructions", async()=>{
 const {resolveTargetedWorksheet}=await import("../src/domain/numbered-worksheet");
 const task={subject:"数学",title:"复习7",requirement:"原文编号待确认。",format:"reading"};
 const page=ExtractedHomeworkSchema.parse({pages:[{fileId:"one",subject:"数学",content:"页眉：第七单元 复习7。",readable:true,book:null,printedPage:null,uncertainties:[]}]}).pages[0];
 const other={...page,content:"页眉：复习（8）"};
 for(const pages of [[],[other],[page,other],[{...page,readable:false}],[{...page,subject:"英语" as const}],[{...page,content:"本页仅有续题"}]]){
   assert.equal(resolveTargetedWorksheet(task,()=>pages).format,"reading");
 }
 for (const requirement of ["只需口头复习","不用提交书面作业"])
   assert.equal(resolveTargetedWorksheet({...task,requirement},()=>[page]).format,"reading");
 const written=resolveTargetedWorksheet(task,()=>[page]);
 assert.equal(written.format,"written");
 assert.equal(written.title,task.title);
});
