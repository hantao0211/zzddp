import test from 'node:test';import assert from 'node:assert/strict';import{mkdtempSync,rmSync}from'node:fs';import{tmpdir}from'node:os';import{join}from'node:path';
import {HomeworkStore} from '../src/server/homework/store';import {HomeworkGrader} from '../src/server/homework/grader';import {ReviewPolicy} from '../src/server/ai/review-policy';import {GradingQuestionSchema} from '../src/domain/grading';
for (const failAt of [0,1,2]) test('grading handoffs remain independent after manual retry, failed pass '+failAt,async t=>{
 const dir=mkdtempSync(join(tmpdir(),'xb-reverse-grader-')),store=new HomeworkStore(dir,Date.now,null,false,true);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});const date='2026-12-08';
 const upload=store.begin({date,kind:'homework',files:[{name:'synthetic.png',size:1,sha256:'e'.repeat(64)}]}),file=upload.files[0].id,page=file+'-p1';store.stored(file,'image/png');store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(upload.id);const job=store.claim()!;store.recognized(job,{pages:[{fileId:page,readable:true,subject:'数学',book:'模拟练习',printedPage:'8',content:'模拟算式',uncertainties:[]}]},['数学'],false,0,'Synthetic fixture');store.db.exec("UPDATE jobs SET status='done'");store.transaction(()=>store.grading.queueDay(date,null));
 let oa=0,ds=0;const policy=new ReviewPolicy(store,{provider:'openai',model:'gpt-6.1-sol',apiKey:'oa'},{OPENAI_API_KEY:'oa',DEEPSEEK_API_KEY:'ds'},async(url,init)=>{
  const b=JSON.parse(String(init?.body));if(String(url).endsWith('/input_tokens'))return Response.json({input_tokens:100});if(String(url).includes('openai.com')){oa++;throw Error('synthetic disconnect');}ds++;
  assert.deepEqual(b.thinking,failAt===1 && ds===2 ? {type:"disabled"} : undefined);
  if(ds===failAt)return Response.json({choices:[{finish_reason:"length",message:{content:"{}"}}]});
  const text=b.messages[1].content[0].text,meta=JSON.parse(text.split('任务数据：')[1].split('\n图片顺序：')[0]);
  const answer=GradingQuestionSchema.parse({kind:'objective',label:'第1题',question:'2+3=?',studentAnswer:'5',expectedAnswer:'5',verdict:'correct',confidence:'high',explanation:'2+3=5',knowledgePoints:['加法'],cause:'原因待确认',causeExplanation:'',nextStep:'',evidence:[{fileId:page,page:1,excerpt:'模拟作答'}]});
  const result=meta.questions?{scopeComplete:true,omittedLabels:[],checks:meta.questions.map((q:{questionId:string})=>({...answer,questionId:q.questionId}))}:{scopeComplete:true,note:'',questions:Array.from({length:failAt===1?5:1},(_,i)=>({...answer,label:"第"+(i+1)+"题"}))};return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]});
 });store.db.prepare('INSERT INTO model_policy VALUES(1,?)').run(JSON.stringify({...policy.policy,dailyProvider:'openai',dailyModel:'gpt-6.1-sol',reviewProvider:'deepseek',reviewModel:'deepseek-flash',monthlyUsd:5,dailyQuestions:10,retryFailedTasks:true}));
 const grader=new HomeworkGrader(store,()=>policy.dailyClient(),{images:()=>[{fileId:page,mimeType:'image/png',base64:'dGVzdA=='}]},undefined,policy);assert.equal(await grader.tick(),true);
 if(failAt){
  const run=store.db.prepare("select id,status from grading_runs where active=1").get()!;
  assert.equal(run.status,"failed");
  assert.equal(store.grading.retry(date,String(run.id)),1);
  assert.equal(store.grading.retry(date,String(run.id)),0);
  assert.equal(await grader.tick(),true);
  assert.equal(store.db.prepare("select count(*) n from model_retry_attempts where status='failed'").get()!.n,1);
 }
 const batches=failAt===1?2:1;
 assert.equal(store.grading.summary(date).correct,failAt===1?5:1);assert.equal(store.db.prepare('select status from grading_runs where active=1').get()!.status,'done');assert.equal(oa,batches+(failAt?2:1));assert.equal(ds,oa);assert.equal(store.db.prepare("select count(*) n from model_retry_attempts where status='done'").get()!.n,1+batches);
});
