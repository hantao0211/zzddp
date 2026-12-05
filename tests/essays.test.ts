import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkWorker} from "../src/server/homework/worker";
import {HomeworkExecution} from "../src/server/homework/execution";
import {essayDocument,essayPlainText,isEssayTask} from "../src/domain/essay";
import type {DailyReport} from "../src/domain/homework";
import type {StructuredAI} from "../src/server/ai/provider";
function fixture({verbatim=false,pages=1}={}){
 const root=mkdtempSync(join(tmpdir(),"essay-test-")),store=new HomeworkStore(root),date="2026-12-04";
 const upload=store.begin({date,kind:"homework",files:Array.from({length:pages},(_,i)=>({name:`模拟${i}.png`,size:100,sha256:String(i+1).repeat(64)}))});
 for(const file of upload.files)store.stored(file.id,"image/png");store.finalize(upload.id);
 const ids=upload.files.map(f=>f.id+"-p1");for(const [i,id] of ids.entries())store.db.prepare('INSERT INTO pages(id,file_id,number) VALUES(?,?,1)').run(id,upload.files[i].id);
 const extracted={pages:ids.map((fileId,i)=>({fileId,readable:true,subject:"语文",book:null,printedPage:null,content:verbatim?`第${i+1}页第一段。\n第二段保留拼音pīn。`:"这张图是作文，正文大致讲述一次经历。",...(verbatim?{essay:{title:i===0?"模拟作文":"",verbatim:true,complete:true,notes:[]}}:{}),studyTrace:null,uncertainties:[]}))};
 store.db.prepare("UPDATE uploads SET status='processed',result=? WHERE id=?").run(JSON.stringify(extracted),upload.id);store.db.prepare("UPDATE jobs SET status='done'").run();
 const evidence=ids.map(fileId=>({fileId,page:1,excerpt:"学生习作正文"}));
 const task:DailyReport["tasks"][number]={id:'memo:task:0',subject:'语文',title:'习作',requirement:'完成习作。',format:'written',memoEvidence:[],coverage:'complete',evidence,missing:[],writtenCompletion:null,reviewActivity:null};
 const report:DailyReport={date,memoId:null,tasks:[task],familyNotes:[],unclassified:[],uncertainties:[],unassigned:[],updatedAt:new Date().toISOString()};
 store.db.prepare("UPDATE days SET report=?,status='processed' WHERE date=?").run(JSON.stringify(report),date);
 return {store,date,task,ids,upload,report,close(){store.close();rmSync(root,{recursive:true,force:true});}};
}
const pipeline={async convert(){return[];},images(pages:{id:string}[]){return pages.map(p=>({fileId:p.id,mimeType:"image/png" as const,base64:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqAkAAAAASUVORK5CYII="}));}};

test("composition exports are for students' written work and never treat old recognition summaries as full text",()=>{
 const f=fixture();try{const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.status,'missing');assert.equal(v.body,'');assert.equal(v.complete,false);assert.equal(v.pages,1);
 assert.ok(isEssayTask(f.task));assert.ok(!isEssayTask({...f.task,title:'朗读作文',requirement:'朗读',evidence:[]}));assert.ok(!isEssayTask({...f.task,title:'口算',requirement:'完成口算',evidence:[]}));assert.ok(!isEssayTask({...f.task,format:'reading'}));
 assert.throws(()=>f.store.essays.view('2026-12-03',f.task.id),/没有这篇作文/);
 }finally{f.close();}
});
test("newly recognized original composition paragraphs export in source order rather than newest upload first",()=>{
 const f=fixture({verbatim:true,pages:2});try{const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.complete,true);assert.equal(v.title,'模拟作文');assert.ok(v.body.indexOf('第1页')<v.body.indexOf('第2页'));assert.equal(essayPlainText(v),'模拟作文\n\n'+v.body);assert.ok(v.body.includes('pīn'));assert.equal(v.confirmed,false);
 const before=f.store.db.prepare('SELECT count(*) n FROM essay_documents').get()!.n;f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');assert.equal(f.store.db.prepare('SELECT count(*) n FROM essay_documents').get()!.n,before);
 }finally{f.close();}
});
test("essay queues deduplicate, process one original page at a time and carry the real page IDs",async()=>{
 const f=fixture({pages:2});try{let v=f.store.essays.view(f.date,f.task.id);const request={date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()};f.store.essays.queue(request,'parent');f.store.essays.queue({...request,requestId:randomUUID()},'parent');assert.equal(f.store.db.prepare('SELECT count(*) n FROM essay_documents').get()!.n,1);
 const calls:string[]=[];const ai:StructuredAI={async run(task,schema,metadata,images){assert.equal(task,'transcribe_essay');const pageId=(metadata as {pageId:string}).pageId;assert.equal(images?.[0].fileId,pageId);calls.push(pageId);return schema.parse({pageId,title:calls.length===1?'真实标题':'',body:'原文'+calls.length+'\n保留错别子。',complete:true,notes:[]});}};
 const execution=new HomeworkExecution(f.store,()=>ai);await f.store.essays.tick(execution,pipeline);v=f.store.essays.view(f.date,f.task.id);assert.equal(v.done,1);assert.equal(v.complete,false);await f.store.essays.tick(execution,pipeline);v=f.store.essays.view(f.date,f.task.id);assert.equal(v.complete,true);assert.deepEqual(calls,f.ids);assert.equal(v.title,'真实标题');assert.ok(v.body.indexOf('原文1')<v.body.indexOf('原文2'));
 }finally{f.close();}
});
test("manual verification changes only the text document and stale writes cannot overwrite it",()=>{
 const f=fixture({verbatim:true});try{const original=f.store.db.prepare('SELECT report FROM days').get(),source=f.store.db.prepare('SELECT result FROM uploads').get(),v=f.store.essays.view(f.date,f.task.id),input={date:f.date,taskId:f.task.id,token:v.token,textVersion:v.textVersion,title:'核对标题',body:'孩子的原答。\n未润色。'};const saved=f.store.essays.save(input,'parent');assert.equal(saved.confirmed,true);assert.equal(saved.body,input.body);assert.equal(saved.revision,1);assert.throws(()=>f.store.essays.save({...input,body:'覆盖'},'parent'),/刚有更新/);assert.deepEqual(f.store.db.prepare('SELECT report FROM days').get(),original);assert.deepEqual(f.store.db.prepare('SELECT result FROM uploads').get(),source);assert.equal(f.store.db.prepare('SELECT count(*) n FROM essay_edits').get()!.n,1);
 }finally{f.close();}
});
test("a failed later-page transcription keeps the first page and retries only the missing page",async()=>{
 const f=fixture({pages:2});try{let n=0;const calls:string[]=[];const execution=new HomeworkExecution(f.store,()=>({async run(task,schema,metadata){const pageId=(metadata as {pageId:string}).pageId;calls.push(pageId);if(++n===2)throw Error('technical failure');return schema.parse({pageId,title:'作文',body:'该页全文',complete:true,notes:[]});}}));let v=f.store.essays.view(f.date,f.task.id);f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');await f.store.essays.tick(execution,pipeline);await f.store.essays.tick(execution,pipeline);v=f.store.essays.view(f.date,f.task.id);assert.equal(v.status,'failed');assert.equal(v.done,1);f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');await f.store.essays.tick(execution,pipeline);assert.deepEqual(calls,[f.ids[0],f.ids[1],f.ids[1]]);assert.equal(f.store.essays.view(f.date,f.task.id).complete,true);
 }finally{f.close();}
});
test("PDF HTML escapes handwriting as text and preserves title, paragraphs and review provenance",()=>{
 const html=essayDocument({title:'<script>作文</script>',body:'第一段<img src="https://invalid.example/image">\n第二段&原文',date:'2026-12-04',confirmed:false,notes:['某字〔字迹不清〕']});assert.ok(!html.includes('<script>'));assert.ok(!html.includes('<img '));assert.ok(html.includes('&lt;script&gt;'));assert.ok(html.includes('第二段&amp;原文'));assert.ok(html.includes('某字〔字迹不清〕'));assert.ok(html.includes('size:A4'));
});

test("a parent's saved original is never overwritten by an in-flight AI reply",async()=>{
 const f=fixture();try{let resolve!:()=>void;const wait=new Promise<void>(r=>resolve=r),execution=new HomeworkExecution(f.store,()=>({async run(task,schema,metadata){await wait;return schema.parse({pageId:(metadata as {pageId:string}).pageId,title:'AI旧稿',body:'旧识读',complete:true,notes:[]});}}));let v=f.store.essays.view(f.date,f.task.id);f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');const work=f.store.essays.tick(execution,pipeline);await new Promise(r=>setTimeout(r,20));v=f.store.essays.view(f.date,f.task.id);f.store.essays.save({date:f.date,taskId:f.task.id,token:v.token,textVersion:v.textVersion,title:'家长核对稿',body:'原图上的全文'},'parent');resolve();await work;const current=f.store.essays.view(f.date,f.task.id);assert.equal(current.title,'家长核对稿');assert.equal(current.body,'原图上的全文');assert.equal(current.confirmed,true);
 }finally{f.close();}
});
test("changed essay ownership invalidates an old queued job before any external image call",async()=>{
 const f=fixture();try{const v=f.store.essays.view(f.date,f.task.id);f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');f.report.tasks[0].requirement='新要求，另一篇作文';f.store.db.prepare('UPDATE days SET report=? WHERE date=?').run(JSON.stringify(f.report),f.date);let calls=0;await f.store.essays.tick(new HomeworkExecution(f.store,()=>({async run(){calls++;throw Error('should not call');}})),pipeline);assert.equal(calls,0);assert.equal(f.store.essays.view(f.date,f.task.id).status,'missing');assert.equal(f.store.db.prepare('SELECT status FROM essay_documents WHERE token=?').get(v.token)!.status,'failed');
 }finally{f.close();}
});
test("a photographed different essay is not exported for a specifically titled assignment",()=>{
 const f=fixture({verbatim:true});try{f.report.tasks[0].title='习作《另一篇作文》';f.store.db.prepare('UPDATE days SET report=? WHERE date=?').run(JSON.stringify(f.report),f.date);const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.complete,false);assert.equal(v.body,'');
 }finally{f.close();}
});
test("a known missing continuation cannot be labelled full merely because the uploaded page was transcribed",()=>{
 const f=fixture({verbatim:true});try{f.report.tasks[0].coverage='partial';f.report.tasks[0].missing=['缺少续页'];f.store.db.prepare('UPDATE days SET report=? WHERE date=?').run(JSON.stringify(f.report),f.date);const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.complete,false);assert.equal(v.canPrepare,false);assert.ok(v.notes.some(n=>n.includes('续页')));
 }finally{f.close();}
});
test("preparing legacy continuation pages reuses already recognized full-text pages",async()=>{
 const f=fixture({verbatim:true,pages:2});try{const row=f.store.db.prepare('SELECT result FROM uploads WHERE id=?').get(f.upload.id)!,raw=JSON.parse(String(row.result));delete raw.pages[1].essay;f.store.db.prepare('UPDATE uploads SET result=? WHERE id=?').run(JSON.stringify(raw),f.upload.id);const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.done,1);f.store.essays.queue({date:f.date,taskId:f.task.id,token:v.token,requestId:randomUUID()},'parent');const calls:string[]=[];await f.store.essays.tick(new HomeworkExecution(f.store,()=>({async run(task,schema,metadata){const pageId=(metadata as {pageId:string}).pageId;calls.push(pageId);return schema.parse({pageId,title:'',body:'续页原文',complete:true,notes:[]});}})),pipeline);assert.deepEqual(calls,[f.ids[1]]);assert.equal(f.store.essays.view(f.date,f.task.id).complete,true);
 }finally{f.close();}
});
test("a continuation page without a repeated title belongs to the same explicitly titled composition",()=>{
 const f=fixture({verbatim:true,pages:2});try{f.report.tasks[0].title='习作《模拟作文》';f.store.db.prepare('UPDATE days SET report=? WHERE date=?').run(JSON.stringify(f.report),f.date);const v=f.store.essays.view(f.date,f.task.id);assert.equal(v.complete,true);assert.ok(v.body.includes('第2页'));
 }finally{f.close();}
});
