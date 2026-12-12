import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { HomeworkStore } from '../src/server/homework/store';
import { HomeworkExecution } from '../src/server/homework/execution';
import { ReviewPolicy } from '../src/server/ai/review-policy';
import { AIRecoveryError, AIServiceError, VisionAI } from '../src/server/ai/provider';

test('a manual upload retry renews recovery once, while automatic retries and restarts retain identity and quota', async t=>{
 const dir=mkdtempSync(join(tmpdir(),'upload-recovery-')),store=new HomeworkStore(dir);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const u=store.begin({date:'2026-11-20',kind:'homework',files:[{name:'synthetic.png',size:1,sha256:'a'.repeat(64)}]});store.stored(u.files[0].id,'image/png');store.finalize(u.id);
 let ds=0,preflight=0,recovered=false;
 const request:typeof fetch=async url=>{
  if(String(url).endsWith('/input_tokens')){preflight++;throw new DOMException('synthetic timeout','TimeoutError');}
  ds++;return recovered?Response.json({choices:[{finish_reason:'stop',message:{content:'{"value":"ok"}'}}]}):new Response('not json');
 };
 const policy=new ReviewPolicy(store,{provider:'openai',model:'gpt-6.1-sol',apiKey:'synthetic'},{OPENAI_API_KEY:'synthetic',DEEPSEEK_API_KEY:'synthetic'},request);
 store.db.prepare('insert or replace into model_policy values(1,?)').run(JSON.stringify({...policy.policy,dailyProvider:'openai',dailyModel:'gpt-6.1-sol',retryFailedTasks:true,dailyQuestions:10,monthlyUsd:5}));
 const execution=new HomeworkExecution(store,()=>policy.dailyClient()),schema=z.object({value:z.string()}),job=store.claim()!;
 const run=(j=job)=>execution.forJob(j).run('extract_homework',schema,{synthetic:true});
 await assert.rejects(run(),e=>e instanceof AIRecoveryError && e.primaryCode==='OPENAI_INPUT_TIMEOUT' && e.secondaryCode==='INVALID_ENVELOPE' && !e.retryable);
 await assert.rejects(run({...job,attempts:2}));assert.equal(ds,1,'automatic retry does not re-send the alternate');
 store.fail(job,'Both failed, original retained',false);recovered=true;store.retry(u.id);
 assert.throws(()=>store.retry(u.id),/无需重复/,'double-click must not renew identity twice');
 const retry=store.claim()!;assert.equal(retry.revision,job.revision+1);assert.equal(retry.attempts,2);
 assert.deepEqual(await run(retry),{value:'ok'});assert.equal(ds,2);
 assert.deepEqual(await run(retry),{value:'ok'});assert.equal(ds,2,'successful alternate reused');
 assert.equal(store.db.prepare('select count(*) n from model_retry_attempts').get()!.n,2);
 assert.equal(store.view(u.id).files[0].stored,true);assert.ok(preflight>=2);
 store.fail(retry,'technical failure',false);store.db.prepare('update jobs set attempts=6 where id=?').run(retry.id);
 assert.throws(()=>store.retry(u.id),/不必重复上传/);
});

test('malformed preflight JSON hands off without bypassing budget accounting',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'preflight-json-')),store=new HomeworkStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 let ds=0,oaGeneration=0;
 const request:typeof fetch=async url=>{if(String(url).endsWith('/input_tokens'))return new Response('bad json');if(String(url).includes('deepseek')){ds++;return Response.json({choices:[{finish_reason:'stop',message:{content:'{"value":"ok"}'}}]});}oaGeneration++;throw Error('must not generate');};
 const p=new ReviewPolicy(store,{provider:'openai',model:'gpt-6.1-sol',apiKey:'synthetic'},{OPENAI_API_KEY:'synthetic',DEEPSEEK_API_KEY:'synthetic'},request);
 store.db.prepare('insert or replace into model_policy values(1,?)').run(JSON.stringify({...p.policy,dailyProvider:'openai',dailyModel:'gpt-6.1-sol',retryFailedTasks:true,dailyQuestions:10,monthlyUsd:5}));
 assert.deepEqual(await p.dailyClient().run('extract_homework',z.object({value:z.string()}),{}),{value:'ok'});assert.equal(ds,1);assert.equal(oaGeneration,0);
 assert.equal(store.db.prepare("select count(*) n from model_reviews where provider='openai'").get()!.n,0);
});

test('body timeouts and connection resets are not mislabeled as invalid JSON',async()=>{
 for(const [failure,code] of [[new DOMException('test','TimeoutError'),'RESPONSE_TIMEOUT'],[new TypeError('terminated'),'RESPONSE_NETWORK_ERROR'],[new SyntaxError('invalid JSON'),'INVALID_ENVELOPE']] as const){
  const ai=new VisionAI({provider:'deepseek',model:'synthetic',apiKey:'test'},async()=>({ok:true,json:async()=>{throw failure;}} as unknown as Response));
  await assert.rejects(ai.run('extract_homework',z.object({}),{}),e=>e instanceof AIServiceError&&e.code===code);
 }
});

test('server resolves upload destination against the current memo and keeps originals out of model completion',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'receipt-snapshot-')),store=new HomeworkStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const date='2026-11-20',memo=store.begin({date,kind:'memo',files:[{name:'memo.png',size:1,sha256:'b'.repeat(64)}]});store.stored(memo.files[0].id,'image/png');store.finalize(memo.id);
 const job=store.claim()!;store.recognized(job,{date,readable:true,assignments:[{subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written',evidence:[{fileId:memo.files[0].id+'-p1',page:1,excerpt:'模拟誊写要求'}]}],uncertainties:[]},['语文'],false,0,'已识别');
 const taskId=memo.id+':task:0';
 store.db.prepare('update days set report=?,status=? where date=?').run(JSON.stringify({date,memoId:memo.id,tasks:[{id:taskId,subject:'语文',title:'作文誊写',requirement:'誊写作文',format:'written',coverage:'none',evidence:[],memoEvidence:[],missing:[]}],updatedAt:'',uncertainties:[],unassigned:[]}),'processed',date);
 const upload=store.begin({date,kind:'homework',targetTaskId:taskId,files:[{name:'synthetic.png',size:1,sha256:'c'.repeat(64)}]});
 store.stored(upload.files[0].id,'image/png');store.finalize(upload.id);
 assert.equal(store.view(upload.id).resolvedTaskId,taskId);
 const before=store.db.prepare('select result from uploads where id=?').get(upload.id)!.result;assert.equal(before,null);
 // Replacing the memo must not reuse the same numeric index in a new assignment.
 const replacement=store.begin({date,kind:'memo',files:[{name:'new-memo.png',size:1,sha256:'d'.repeat(64)}]});store.stored(replacement.files[0].id,'image/png');store.finalize(replacement.id);
 assert.equal(store.view(upload.id).resolvedTaskId,null);assert.equal(store.view(upload.id).files[0].stored,true);
});

test('manual daily organization recovery can hand off again while automatic retries keep the same scope',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'organize-recovery-')),store=new HomeworkStore(dir);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const date='2026-11-20';store.bump(date);const first=store.claim()!;assert.equal(first.kind,'organize');
 let alternate=0,works=false;
 const request:typeof fetch=async url=>{if(String(url).endsWith('/input_tokens'))throw new DOMException('test','TimeoutError');alternate++;return works?Response.json({choices:[{finish_reason:'stop',message:{content:'{"value":"ok"}'}}]}):new Response('bad json');};
 const p=new ReviewPolicy(store,{provider:'openai',model:'gpt-6.1-sol',apiKey:'synthetic'},{OPENAI_API_KEY:'synthetic',DEEPSEEK_API_KEY:'synthetic'},request);
 store.db.prepare('insert or replace into model_policy values(1,?)').run(JSON.stringify({...p.policy,dailyProvider:'openai',dailyModel:'gpt-6.1-sol',retryFailedTasks:true,dailyQuestions:10,monthlyUsd:5}));
 const e=new HomeworkExecution(store,()=>p.dailyClient());const run=(job=first)=>e.forJob(job).run('assess_written_completion',z.object({value:z.string()}),{synthetic:true});
 await assert.rejects(run(),AIRecoveryError);await assert.rejects(run({...first,attempts:2}),AIRecoveryError);assert.equal(alternate,1);
 store.fail(first,'Stopped',false);store.retryDay(date);assert.throws(()=>store.retryDay(date),/无需重复/);
 const next=store.claim()!;assert.notEqual(next.id,first.id);assert.ok(next.revision>first.revision);works=true;
 assert.deepEqual(await run(next),{value:'ok'});assert.equal(alternate,2);assert.deepEqual(await run(next),{value:'ok'});assert.equal(alternate,2);
});
