import {Readable} from 'node:stream';
import {HomeworkHTTP} from '../src/server/homework/http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {CorrectionCheckSchema,normalizeCorrectionInspection,evaluateTaskInspection,needsWrittenCompletionUpdate,writtenInspectionCachePrefix,CORRECTION_COMPLETION_VERSION} from '../src/domain/written-completion';
import {usesCorrectionInspection} from '../src/domain/submission-policy';
import {HomeworkStore} from '../src/server/homework/store';
import {HomeworkWorker} from '../src/server/homework/worker';
import {DailyReportSchema} from '../src/domain/homework';
import {homeworkSummary} from '../src/domain/homework-summary';
const task={title:'订正试卷',requirement:'订正语文试卷。',format:'written',coverage:'complete'};
const check=(change:Record<string,unknown>={})=>CorrectionCheckSchema.parse({label:'第2题',scope:'required',exclusionLocation:'none',scopeEvidence:'本次要求订正的题',original:'answered',mark:'wrong',originalEvidence:'原答可见，旁有判错标记',correction:'present',correctionEvidence:'原题上方有浅铅笔补写',correctionPage:{fileId:'photo',page:1,excerpt:'本题上方的浅色补写'},evidence:{fileId:'photo',page:1,excerpt:'原题及上方补写'},...change});
const evaluate=(checks:ReturnType<typeof check>[])=>evaluateTaskInspection(normalizeCorrectionInspection({scopeComplete:true,reason:'根据原图核对本次订正',checks}),task);
test('correct originals do not need recopied corrections; nearby rewrites count without judging correctness',()=>{
 for(const correction of ['missing','not_needed','unclear'])assert.equal(evaluate([check({mark:'correct',correction,correctionEvidence:''})]).status,'done');
 assert.equal(evaluate([check()]).status,'done');
 assert.equal(evaluate([check({original:'unclear'})]).status,'done','a clearly present rewrite can be checked despite an obscured original');
 assert.equal(evaluate([check({mark:'correct',original:'blank'})]).status,'unclear','contradictory original evidence is not promoted');
});
test('a genuinely missing correction stays incomplete, faint or ambiguous work stays unclear',()=>{
 assert.equal(evaluate([check({correction:'missing',correctionEvidence:''})]).status,'incomplete');
 for(const change of [{correction:'unclear'},{correctionEvidence:''},{correctionPage:null},{original:'unclear',correction:'missing'},{scope:'unclear'}])assert.equal(evaluate([check(change)]).status,'unclear');
 assert.equal(evaluate([check(),check({label:'第3题',correction:'missing',correctionEvidence:''})]).status,'incomplete');
});
test('only localized scope exclusions remove a target; answer crosses and all-excluded pages cannot prove completion',()=>{
 const skipped=check({scope:'excluded',exclusionLocation:'question_number',scopeEvidence:'取消标记划在题号上'});
 assert.deepEqual(normalizeCorrectionInspection({scopeComplete:true,reason:'核对范围',checks:[skipped]}).parts,[]);
 assert.equal(evaluate([skipped]).status,'unclear');
 assert.equal(evaluate([check(),skipped]).status,'done');
 for(const change of [{exclusionLocation:'none'},{exclusionLocation:'unclear'},{scopeEvidence:''}])assert.equal(evaluate([{...skipped,...change} as typeof skipped]).status,'unclear');
});
test('correction-only protocol does not replace new written work or the separate signing agreement; caches are isolated',()=>{
 for(const [title,requirement] of [['订正试卷','订正语文试卷。'],['订正数学练习','完成数学练习订正'],['订正默写','只订正昨天的错词，不要求重新抄写']])assert.ok(usesCorrectionInspection({title,requirement}),title);
 for(const [title,requirement] of [['默写并订正','默写词语并订正错字'],['完成试卷并订正','完成全卷，再订正错题'],['2号本订签','订正并签字'],['练习第8页','完成练习第8页']])assert.equal(usesCorrectionInspection({title,requirement}),false,title);
 assert.equal(needsWrittenCompletionUpdate({...task,writtenCompletion:{version:'written-v2'}},true),true);
 assert.equal(needsWrittenCompletionUpdate({...task,writtenCompletion:{version:CORRECTION_COMPLETION_VERSION}},true),false);
 assert.notEqual(writtenInspectionCachePrefix(task),writtenInspectionCachePrefix({title:'试卷',requirement:'完成试卷'}));
 assert.notEqual(writtenInspectionCachePrefix(task,true),'written-completion:single-page-v1:');
});
for(const state of ['present','missing','unclear','excluded','feedback','foreign','wrong-target','focused','focused-feedback'] as const)test(`worker ${state}: ignores old blank cache, verifies only correction concerns once and preserves originals`,async()=>{
 const date='2026-11-17',root=mkdtempSync(join(tmpdir(),'xiaobu-correction-')),store=new HomeworkStore(root,Date.now,null,true,state.startsWith('focused'));let photoCounter=0;
 const record=(kind:'memo'|'homework')=>{
  const u=store.begin({date,kind,files:[{name:'synthetic.png',size:1,sha256:(kind==='memo'?'a':++photoCounter===1?'b':'c').repeat(64)}]});const file=u.files[0].id,page=file+'-p1';store.stored(file,'image/png');store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(u.id);
  store.recognized(store.claim()!,kind==='memo'?{date,readable:true,assignments:[{...task,subject:'语文',evidence:[{fileId:page,page:1,excerpt:'订正试卷'}]}],uncertainties:[]}:{pages:[{fileId:page,subject:'语文',readable:true,book:'模拟试卷',printedPage:'1',content:'模拟原答、红勾及浅色订正',uncertainties:[]}]},['语文'],false,0,'');store.db.exec("UPDATE jobs SET status='done'");return{u,page};
 };
 let worker:HomeworkWorker|undefined;
 try{
  const memo=record('memo'),photo=record('homework'),raw=store.upload(photo.u.id)!.result,other=state.startsWith('focused')?record('homework'):null;
  const old=DailyReportSchema.parse({date,memoId:memo.u.id,updatedAt:'',uncertainties:[],unassigned:[],tasks:[{...task,id:memo.u.id+':task:0',subject:'语文',evidence:[{fileId:photo.page,page:1,excerpt:'对应试卷'}],memoEvidence:[],missing:[],writtenCompletion:{version:'written-v2',status:'incomplete',reason:'未另起一行订正',parts:[{label:'第1题',status:'blank',evidence:{fileId:photo.page,page:1,excerpt:'红勾'}}]}}]});
  if(other)old.tasks.push({...old.tasks[0],id:memo.u.id+':task:1',title:'订正另一项作业',requirement:'订正另一本练习',evidence:[{fileId:other.page,page:1,excerpt:'其他作业原图'}]});
  const legacyKey='written-completion:v2:'+createHash('sha256').update(JSON.stringify({title:task.title,requirement:task.requirement,subject:'语文',pages:[{fileId:photo.page,page:1,printedPage:'1'}]})).digest('hex');
  store.db.prepare('INSERT INTO analysis_cache(key,result) VALUES(?,?)').run(legacyKey,JSON.stringify({scopeComplete:true,reason:'旧误判',parts:old.tasks[0].writtenCompletion!.parts}));
  store.publish({id:-1,date,revision:store.revision(date),kind:'organize',upload_id:null,attempts:1},old,'processed','');
  assert.equal(homeworkSummary(store.snapshot(date))!.rows[0].activity.text,'订正待复核');
  if(state==='feedback'){
   const token=store.feedback.token(date,old.tasks[0]);store.db.prepare("INSERT INTO completion_feedback(id,token,date,task_id,reason,note,confirmed,actor_id,created_at) VALUES('12345678-1234-4234-8234-123456789abc',?,?,?,'writing','原题附近有补写',0,'parent','saved')").run(token,date,old.tasks[0].id);
  }
  const counts={assess:0,recheck:0};
  const withPage=(v:ReturnType<typeof check>)=>({...v,evidence:{...v.evidence,fileId:photo.page},correctionPage:v.correctionPage?{...v.correctionPage,fileId:photo.page}:null});
  worker=new HomeworkWorker(store,()=>({async run(kind,schema,metadata,images){
   const input=metadata as any;
   if(state.startsWith('focused')){assert.notEqual(kind,'organize_homework');assert.deepEqual(input.pages.map((p:any)=>p.fileId),[photo.page]);assert.deepEqual(images?.map(p=>p.fileId),[photo.page]);}
   if(kind==='organize_homework')return schema.parse({readable:true,subjects:['语文'],matches:[{taskId:input.candidates[0].id,coverage:'complete',evidence:[{fileId:photo.page,page:1,excerpt:'对应试卷'}],missing:[]}],unassigned:[],uncertainties:[]});
   assert.equal(input.completionMode,'correction');assert.equal(input.inspectionVersion,CORRECTION_COMPLETION_VERSION);
   let checks;
   if(kind==='assess_written_completion'){
    counts.assess++;checks=[withPage(check({label:'第1题',mark:'correct',correction:'missing',correctionEvidence:''})),withPage(check({label:'第2题',correction:['present','feedback','foreign','focused','focused-feedback'].includes(state)?'present':state==='missing'?'missing':'unclear',correctionEvidence:state==='missing'?'':'浅色补写仍需核对'}))];
    if(state==='foreign')checks[1].correctionPage!.fileId='unrelated-photo';
   }else{
    assert.equal(kind,'recheck_written_parts');counts.recheck++;assert.deepEqual(input.targets.map((p:any)=>p.label),['第2题']);
    checks=[withPage(check({label:state==='wrong-target'?'另一题':'第2题',scope:state==='excluded'?'excluded':'required',exclusionLocation:state==='excluded'?'question_number':'none',scopeEvidence:'题号处划除，范围已核实',correction:state==='missing'?'missing':'unclear',correctionEvidence:''}))];
   }
   return schema.parse({scopeComplete:true,reason:'原答与订正分别核对',checks,...((state==='feedback'||state==='focused-feedback')&&kind==='assess_written_completion'?{verifiedClues:[]}: {})});
  }}),{async convert(){return[];},images(){return[{fileId:photo.page,mimeType:'image/png',base64:'synthetic'}];}});
  const otherBefore=other?JSON.stringify(store.snapshot(date).report!.tasks[1]):null,gradingBefore=JSON.stringify(store.db.prepare('SELECT * FROM grading_runs ORDER BY id').all());
  if(state.startsWith('focused')){
   assert.throws(()=>store.retryCompletion(date,old.tasks[0].id,'0'.repeat(64)));
   const http=new HomeworkHTTP(store);
   const request=async(role:string,body:unknown,path='/assistant-api/learning/completion-recheck')=>{
    const req:any=Readable.from([Buffer.from(JSON.stringify(body))]);req.url=path;req.method='POST';req.headers={'content-type':'application/json'};
    const res:any={statusCode:0,body:'',writeHead(status:number){this.statusCode=status;return this;},end(value:string){this.body=value;}};
    await http.handle(req,res,{id:'parent',username:'qa',name:'模拟账号',role} as any);return res;
   };
   const data={date,taskId:old.tasks[0].id,token:store.feedback.token(date,old.tasks[0])};
   assert.equal((await request('child',data)).statusCode,403);
   assert.equal((await request('parent',{...data,token:'invalid'})).statusCode,400);
   assert.equal((await request('parent',{...data,token:'0'.repeat(64)})).statusCode,409);
   if(state==='focused-feedback')assert.equal((await request('child',{...data,previousId:null,reason:'writing',note:'原题旁有补写',confirm:false},'/assistant-api/learning/completion-feedback')).statusCode,200);else assert.equal((await request('parent',data)).statusCode,200);
   assert.deepEqual(store.snapshot(date).processing?.taskIds,[old.tasks[0].id]);
   assert.equal(homeworkSummary(store.snapshot(date))!.rows[1].updating,false);
   assert.throws(()=>store.retryCompletion(date,old.tasks[0].id,store.feedback.token(date,old.tasks[0])));
  }else store.bump(date);
  await worker.tick();const snapshot=store.snapshot(date),value=snapshot.report!.tasks[0];
  if(other){assert.equal(JSON.stringify(snapshot.report!.tasks[1]),otherBefore);assert.equal(JSON.stringify(store.db.prepare('SELECT * FROM grading_runs ORDER BY id').all()),gradingBefore);}
  if(state==='foreign'||state==='wrong-target'){assert.equal(value.writtenCompletion!.version,'written-v2');assert.equal(store.upload(photo.u.id)!.result,raw);return;}
  assert.equal(value.writtenCompletion!.version,CORRECTION_COMPLETION_VERSION);
  assert.equal(value.writtenCompletion!.status,state==='missing'?'incomplete':state==='unclear'?'unclear':'done');
  assert.equal(value.writtenCompletion!.parts[0].status,'answered');if(state==='excluded')assert.equal(value.writtenCompletion!.parts.length,1);
  assert.equal(counts.assess,1);assert.equal(counts.recheck,['missing','unclear','excluded'].includes(state)?1:0);
  assert.equal(store.upload(photo.u.id)!.result,raw);assert.ok(store.db.prepare('SELECT result FROM analysis_cache WHERE key=?').get(legacyKey));
  if(state.startsWith('focused'))store.retryCompletion(date,old.tasks[0].id,store.feedback.token(date,value));else store.bump(date);await worker.tick();assert.equal(counts.assess,1);assert.equal(counts.recheck,['missing','unclear','excluded'].includes(state)?1:0);
 }finally{worker?.stop();store.close();rmSync(root,{recursive:true,force:true});}
});
