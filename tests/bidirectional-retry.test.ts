import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {z} from 'zod';
import {ReviewPolicy} from '../src/server/ai/review-policy';
import {HomeworkStore} from '../src/server/homework/store';
const schema=z.object({value:z.string()}),image={fileId:'synthetic',mimeType:'image/png' as const,base64:'dGVzdA=='};
function setup(t:TestContext){
 const dir=mkdtempSync(join(tmpdir(),'xb-bidirectional-')),store=new HomeworkStore(dir,Date.now);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const calls:{provider:string;body:any}[]=[],env:Record<string,string>={OPENAI_API_KEY:'oa-test',DEEPSEEK_API_KEY:'ds-test'};
 const state={oa:'network',ds:'ok',countFail:false} as {oa:string;ds:string;countFail:boolean};
 const request:typeof fetch=async(url,init)=>{
  const provider=String(url).includes('deepseek.com')?'deepseek':'openai',body=JSON.parse(String(init?.body));calls.push({provider,body});
  if(String(url).endsWith('/input_tokens')){if(state.countFail)throw Error('count offline');return Response.json({input_tokens:100});}
  const mode=provider==='openai'?state.oa:state.ds;
  if(mode==='network')throw Error('synthetic connection reset');
  if(mode==='busy')return new Response('',{status:503});
  if(mode==='denied')return new Response('',{status:401});
  const text=mode==='invalid'?'{}':JSON.stringify({value:'recovered'});
  return provider==='openai'?Response.json({status:'completed',usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:'output_text',text}]}]}):Response.json({choices:[{finish_reason:'stop',message:{content:text}}]});
 };
 const client=()=>new ReviewPolicy(store,{provider:'openai',model:'gpt-6.1-sol',apiKey:'oa-test'},env,request),policy=client();
 const set=(v:object)=>store.db.prepare('INSERT OR REPLACE INTO model_policy VALUES(1,?)').run(JSON.stringify({...policy.policy,...v}));
 set({dailyProvider:'openai',dailyModel:'gpt-6.1-sol',reviewProvider:'deepseek',reviewModel:'deepseek-selected',monthlyUsd:5,dailyQuestions:10,retryFailedTasks:true});
 const run=(p=policy,round='first',signal?:AbortSignal)=>p.dailyClient(signal).run('grade_homework',schema,{marker:'same-source'},[image],{runId:'synthetic-run',round});
 return {store,policy,client,calls,state,env,set,run,generations:()=>calls.filter(c=>!('input' in c.body)&&c.provider==='deepseek'||c.provider==='openai'&&'max_output_tokens' in c.body)};
}
for(const mode of ['network','busy','invalid'])test(`OpenAI ${mode} recovers once on selected DeepSeek with identical evidence`,async t=>{
 const f=setup(t);f.state.oa=mode;assert.deepEqual(await f.run(),{value:'recovered'});
 const ds=f.calls.filter(c=>c.provider==='deepseek');assert.equal(ds.length,1);assert.equal(ds[0].body.model,'deepseek-selected');assert.ok(ds[0].body.messages[1].content[0].text.includes('same-source'));assert.equal(ds[0].body.messages[1].content[1].image_url.url,'data:image/png;base64,'+image.base64);
 assert.equal(f.policy.overview().today,1);assert.equal(f.policy.overview().recent[0].provider,'deepseek');assert.equal(f.policy.overview().recent[0].outcome,'已返回复测结果');assert.equal(f.policy.daily().provider,'openai');
});
test('both providers failing do not bounce or resend the alternate after concurrency/restart',async t=>{
 const f=setup(t);f.state.ds='network';await Promise.all([assert.rejects(f.run()),assert.rejects(f.run())]);assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,1);
 await assert.rejects(f.run(f.client()));assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,1);assert.equal(f.policy.overview().recent[0].status,'failed');assert.equal(f.store.db.prepare('select status from model_retry_attempts').get()!.status,'failed');
});
test('successful alternate results are shared across callers and restart but not blind rounds',async t=>{
 const f=setup(t);await Promise.all([f.run(),f.run()]);await f.run(f.client());assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,1);await f.run(f.policy,'blind');assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,2);
});
test('disabled retry, exhausted daily cap, missing key, permanent failure and cancellation never switch',async t=>{
 for(const setting of ['disabled','cap','key','denied','cancel']){
  const f=setup(t);if(setting==='disabled')f.set({retryFailedTasks:false});if(setting==='cap')f.set({dailyQuestions:0});if(setting==='key')delete f.env.DEEPSEEK_API_KEY;if(setting==='denied')f.state.oa='denied';
  await assert.rejects(f.run(f.policy,'first',setting==='cancel'?AbortSignal.abort():undefined));assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,0,setting);
 }
});
test('preflight connection failure also hands over once',async t=>{
 const f=setup(t);f.state.countFail=true;assert.deepEqual(await f.run(),{value:'recovered'});assert.equal(f.calls.filter(c=>c.provider==='deepseek').length,1);
});
test('budget handoff failure cannot trigger a second handoff',async t=>{
 const f=setup(t);f.set({monthlyUsd:0});f.state.ds='network';await assert.rejects(f.run());assert.equal(f.calls.length,1);assert.equal(f.calls[0].provider,'deepseek');assert.equal(f.store.db.prepare('select count(*) n from model_retry_attempts').get()!.n,0);
});
test('DeepSeek failure with no OpenAI budget stops instead of returning to DeepSeek',async t=>{
 const f=setup(t);f.set({dailyProvider:'deepseek',dailyModel:'deepseek-selected',monthlyUsd:0});f.state.ds='network';await assert.rejects(f.run());assert.equal(f.calls.length,1);assert.equal(f.calls[0].provider,'deepseek');
});
test('failed OpenAI preflight cannot repeatedly resubmit the same secondary',async t=>{
 const f=setup(t);f.set({dailyProvider:'deepseek',dailyModel:'deepseek-selected',reviewProvider:'openai',reviewModel:'gpt-6.1-sol'});f.state.ds='network';f.state.countFail=true;
 await assert.rejects(f.run());await assert.rejects(f.run(f.client()));assert.equal(f.calls.filter(c=>c.provider==='openai').length,1);
});
