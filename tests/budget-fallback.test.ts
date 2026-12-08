import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {z} from "zod";
import {HomeworkStore} from "../src/server/homework/store";
import {ReviewPolicy} from "../src/server/ai/review-policy";
import {AI_INSTRUCTIONS} from "../src/domain/ai-contracts";

const value=z.object({value:z.string()});
const check={questionId:"q",kind:"objective",studentAnswer:"5",expectedAnswer:"5",verdict:"correct",confidence:"high",explanation:"",knowledgePoints:[],cause:"原因待确认",causeExplanation:"",nextStep:""};
function fixture(t:TestContext){
 const dir=mkdtempSync(join(tmpdir(),"xb-budget-fallback-")),store=new HomeworkStore(dir,()=>Date.parse("2026-12-08T04:00:00Z"));
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const state={review:false,dsFailure:false,firstDSFailure:false,countHook:undefined as undefined|(()=>void|Promise<void>),noDSKey:false};
 const env:Record<string,string>={OPENAI_API_KEY:"oa-key",DEEPSEEK_API_KEY:"ds-key"};
 const calls:{url:string;body:any;auth:string|null}[]=[];
 const policy=new ReviewPolicy(store,{provider:"openai",model:"gpt-6.1-sol",apiKey:"oa-key"},env,async(url,init)=>{
  const address=String(url),body=JSON.parse(String(init?.body));calls.push({url:address,body,auth:new Headers(init?.headers).get("Authorization")});
  if(address.endsWith("/input_tokens")){await state.countHook?.();return Response.json({input_tokens:100});}
  if(address.includes("deepseek.com") && (state.dsFailure || state.firstDSFailure && calls.length===1))return new Response("unavailable",{status:503});
  const result=JSON.stringify(state.review ? {scopeComplete:true,omittedLabels:[],checks:[check]} : {value:"done"});
  return address.includes("deepseek.com") ? Response.json({choices:[{finish_reason:"stop",message:{content:result}}]}) : Response.json({status:"completed",usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:"output_text",text:result}]}]});
 });
 const set=(data:object)=>store.db.prepare("INSERT OR REPLACE INTO model_policy VALUES(1,?)").run(JSON.stringify({...policy.policy,...data}));
 set({dailyProvider:"openai",dailyModel:"gpt-6.1-sol",reviewProvider:"openai",reviewModel:"gpt-6.1-sol",monthlyUsd:0,dailyQuestions:2,retryFailedTasks:true});
 store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES('run','2026-12-08','p','{}','','')").run();
 const review=(id="one")=>policy.review([id],"synthetic","conflict",{question:"synthetic"},[],"q","run");
 return {store,policy,set,calls,state,env,review};
}
test("every ordinary AI task switches at zero budget with its metadata and image intact",async t=>{
 const f=fixture(t),image={fileId:"synthetic",mimeType:"image/png" as const,base64:"dGVzdA=="};
 for(const task of Object.keys(AI_INSTRUCTIONS) as (keyof typeof AI_INSTRUCTIONS)[]){
  if(task==="check_model_image")continue;
  assert.deepEqual(await f.policy.dailyClient().run(task,value,{marker:"source-unchanged"},[image]),{value:"done"});
  const c=f.calls.at(-1)!;assert.ok(c.url.includes("deepseek.com"));assert.equal(c.auth,"Bearer ds-key");assert.equal(c.body.model,"deepseek-flash");assert.ok(c.body.messages[1].content[0].text.includes("source-unchanged"));assert.equal(c.body.messages[1].content[1].image_url.url,"data:image/png;base64,dGVzdA==");
 }
 assert.equal(f.policy.overview().usedUsd,0);assert.equal(f.policy.overview().today,0);assert.ok(f.policy.overview().recent.every(r=>r.provider==="deepseek" && r.reason.includes("预算不足")));
 assert.equal(f.policy.policy.dailyProvider,"openai","fallback never changes the saved preferred provider");
 assert.equal(f.store.db.prepare("SELECT count(*) n FROM model_reviews WHERE result IS NOT NULL").get()!.n,0);
});
test("remaining budget insufficient for reservation falls back before any paid OpenAI generation",async t=>{
 const f=fixture(t);f.set({monthlyUsd:0.01,reviewProvider:"deepseek",reviewModel:"deepseek-selected"});
 await f.policy.dailyClient().run("grade_homework",value,{});
 assert.equal(f.calls.length,2);assert.ok(f.calls[0].url.endsWith("/input_tokens"));assert.ok(f.calls[1].url.includes("deepseek.com"));assert.equal(f.calls[1].body.model,"deepseek-selected");assert.equal(f.policy.overview().usedUsd,0);
});
test("extra review continues with DeepSeek at zero budget, keeps the cap and records actual provider",async t=>{
 const f=fixture(t);f.state.review=true;f.set({dailyQuestions:1});const result=await f.review();assert.ok(result);
 const row=f.store.db.prepare("SELECT * FROM model_reviews WHERE key=?").get(result.key)!;
 assert.equal(row.provider,"deepseek");assert.equal(row.model,"deepseek-flash");assert.match(String(row.reason),/预算不足/);assert.equal(row.status,"done");assert.equal(f.policy.overview().today,1);assert.equal(f.policy.overview().usedUsd,0);
 assert.ok(await f.review(),"cached result is preserved");assert.equal(await f.review("two"),null);assert.equal(f.calls.length,1);
});
test("daily cap exhaustion alone does not trigger budget fallback or bypass the cap",async t=>{
 const f=fixture(t);f.state.review=true;f.set({dailyQuestions:0,monthlyUsd:100});assert.equal(await f.review(),null);assert.equal(f.calls.length,0);
});
test("budget changed while counting switches to DeepSeek, but changed model cancels the stale request",async t=>{
 const f=fixture(t);f.set({monthlyUsd:10});f.state.countHook=()=>{f.set({monthlyUsd:0});};await f.policy.dailyClient().run("extract_homework",value,{});assert.ok(f.calls.at(-1)!.url.includes("deepseek.com"));
 const other=fixture(t);other.set({monthlyUsd:10});other.state.countHook=()=>{other.set({dailyProvider:"deepseek",dailyModel:"deepseek-other",monthlyUsd:0});};await assert.rejects(other.policy.dailyClient().run("extract_homework",value,{}),/设置已更新/);assert.equal(other.calls.length,1);
});
test("restoring budget resumes preferred OpenAI for new work without replacing old results",async t=>{
 const f=fixture(t);await f.policy.dailyClient().run("reading_review",value,{});f.set({monthlyUsd:10});await f.policy.dailyClient().run("reading_review",value,{});
 assert.deepEqual(f.policy.overview().recent.map(r=>r.provider),["openai","deepseek"]);assert.ok(f.policy.overview().usedUsd>0);assert.equal(f.policy.overview().today,0);
});
test("unavailable fallback provider ends once, reports failure and never loops back to OpenAI",async t=>{
 const f=fixture(t);f.state.dsFailure=true;await assert.rejects(f.policy.dailyClient().run("extract_homework",value,{}),/503/);assert.equal(f.calls.length,1);assert.equal(f.policy.overview().recent[0].status,"failed");
 const missing=fixture(t);delete missing.env.DEEPSEEK_API_KEY;await assert.rejects(missing.policy.dailyClient().run("extract_homework",value,{}),/DeepSeek 密钥/);assert.equal(missing.calls.length,0);
});
test("OpenAI model probes cannot pass using DeepSeek when their budget is insufficient",async t=>{
 const f=fixture(t);const old=f.policy.policy;await assert.rejects(f.policy.save({...old,dailyModel:"gpt-6-luna"}),/原设置已保留/);assert.deepEqual(f.policy.policy,old);assert.equal(f.calls.length,0);
});
test("DeepSeek interruption retry with no OpenAI budget retries DeepSeek once and is not an OpenAI vote",async t=>{
 const f=fixture(t);f.set({dailyProvider:"deepseek",dailyModel:"deepseek-selected"});f.state.firstDSFailure=true;
 assert.deepEqual(await f.policy.dailyClient().run("grade_homework",value,{},[],{runId:"run",round:"first"}),{value:"done"});assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.url.includes("deepseek.com")));assert.equal(f.policy.recoveredGradingRound("run"),false);assert.equal(f.policy.overview().today,1);assert.equal(f.policy.overview().recent[0].provider,"deepseek");
});

test("recovered OpenAI evidence cannot be counted again, but insufficient remaining budget allows an independent DeepSeek check",async t=>{
 const f=fixture(t);f.state.review=true;f.set({monthlyUsd:10});
 assert.equal(await f.policy.review(["recovered"],"synthetic","conflict",{},[],"q","run",true),null);assert.equal(f.calls.length,1);assert.ok(f.calls[0].url.endsWith("/input_tokens"));assert.equal(f.policy.overview().today,0);
 f.set({monthlyUsd:0.01});assert.ok(await f.policy.review(["budget-recovered"],"synthetic","conflict",{},[],"q","run",true));assert.equal(f.policy.overview().recent[0].provider,"deepseek");assert.equal(f.policy.overview().today,1);
});

test("concurrent fallback reviews still reserve only one daily slot",async t=>{
 const f=fixture(t);f.state.review=true;f.set({monthlyUsd:0.01,dailyQuestions:1});
 let release!:()=>void,count=0;const gate=new Promise<void>(r=>{release=r});f.state.countHook=async()=>{if(++count===2)release();await gate;};
 const results=await Promise.all([f.review("first"),f.review("second")]);assert.equal(results.filter(Boolean).length,1);assert.equal(f.calls.filter(c=>c.url.includes("deepseek.com")).length,1);assert.equal(f.policy.overview().today,1);assert.equal(f.policy.overview().usedUsd,0);
});
