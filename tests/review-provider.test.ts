import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {z} from "zod";
import {HomeworkStore} from "../src/server/homework/store";
import {ReviewPolicy} from "../src/server/ai/review-policy";
import {ModelPolicySchema,retryModelFor} from "../src/domain/model-policy";
function fixture(t:TestContext,request:typeof fetch){
 const dir=mkdtempSync(join(tmpdir(),"xb-review-provider-")),store=new HomeworkStore(dir,Date.now);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const policy=new ReviewPolicy(store,{provider:"deepseek",model:"deepseek-flash",apiKey:"ds-key"},{OPENAI_API_KEY:"oa-key"},request);
 const set=(data:object)=>store.db.prepare("INSERT OR REPLACE INTO model_policy VALUES(1,?)").run(JSON.stringify({...policy.policy,...data}));
 return {store,policy,set};
}
test("legacy reviewers stay OpenAI; DeepSeek selection accepts its own model names",t=>{
 const f=fixture(t,async()=>assert.fail("no request expected"));assert.equal(f.policy.policy.reviewProvider,"openai");
 assert.equal(ModelPolicySchema.safeParse({...f.policy.policy,reviewProvider:"deepseek",reviewModel:"deepseek-flash"}).success,true);
 assert.equal(ModelPolicySchema.safeParse({...f.policy.policy,reviewProvider:"openai",reviewModel:"deepseek-flash"}).success,false);
 assert.equal(retryModelFor({...f.policy.policy,reviewProvider:"deepseek",reviewModel:"deepseek-flash",retryModel:"gpt-6-luna"}),"gpt-6-luna");
});
test("DeepSeek review probe can save with zero OpenAI budget; failed probe preserves selection",async t=>{
 let color="蓝";const calls:string[]=[];
 const f=fixture(t,async(url,init)=>{calls.push(String(url));const body=JSON.parse(String(init?.body));assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer ds-key");assert.ok(body.messages[1].content[1].image_url.url.startsWith("data:image/png;base64,"));return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({color})}}]});});
 await f.policy.save({...f.policy.policy,reviewProvider:"deepseek",reviewModel:"deepseek-flash",monthlyUsd:0,dailyQuestions:1});
 assert.equal(f.policy.policy.reviewProvider,"deepseek");assert.equal(f.policy.overview().usedUsd,0);assert.equal(f.policy.overview().today,0);assert.equal(calls.length,1);assert.ok(calls[0].includes("deepseek.com"));
 color="红";await assert.rejects(f.policy.save({...f.policy.policy,reviewModel:"deepseek-custom"}),/原设置已保留/);assert.equal(f.policy.policy.reviewModel,"deepseek-flash");assert.equal(f.policy.overview().recent[0].status,"failed");
});
test("DeepSeek reviews reserve the shared extra-review daily cap before concurrent dispatch",async t=>{
 let calls=0,release!:()=>void;const gate=new Promise<void>(r=>{release=r});
 const f=fixture(t,async(url)=>{calls++;assert.ok(String(url).includes("deepseek.com"));await gate;return Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify({scopeComplete:true,omittedLabels:[],checks:[{questionId:"q",kind:"objective",studentAnswer:"5",expectedAnswer:"5",verdict:"correct",confidence:"high",explanation:"",knowledgePoints:[],cause:"原因待确认",causeExplanation:"",nextStep:""}]})}}]});});
 f.set({reviewProvider:"deepseek",reviewModel:"deepseek-flash",monthlyUsd:0,dailyQuestions:1});f.store.db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,created_at,updated_at) VALUES('run','2026-11-18','p','{}','','')").run();
 const first=f.policy.review(["one"],"synthetic","conflict",{},[],"q","run");const second=await f.policy.review(["two"],"synthetic","conflict",{},[],"q","run");assert.equal(second,null);release();assert.ok(await first);assert.equal(calls,1);assert.equal(f.policy.overview().today,1);assert.equal(f.policy.overview().usedUsd,0);
 assert.ok(await f.policy.review(["one"],"synthetic","conflict",{},[],"q","run"));assert.equal(calls,1,"same evidence reuses result despite exhausted daily cap");
});
test("selecting DeepSeek reviewer keeps the existing OpenAI interruption retry model and budget accounting",async t=>{
 const models:string[]=[];
 const f=fixture(t,async(url,init)=>{
  const address=String(url);if(address.includes("deepseek.com"))return new Response("unavailable",{status:503});
  const body=JSON.parse(String(init?.body));assert.equal(body.model,"gpt-6-luna");if(address.endsWith("/input_tokens"))return Response.json({input_tokens:100});models.push(body.model);return Response.json({status:"completed",usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:"output_text",text:'{"value":"recovered"}'}]}]});
 });
 f.set({reviewProvider:"deepseek",reviewModel:"deepseek-flash",retryModel:"gpt-6-luna",retryFailedTasks:true,monthlyUsd:3,dailyQuestions:1});
 assert.deepEqual(await f.policy.dailyClient().run("extract_homework",z.object({value:z.string()}),{}),{value:"recovered"});assert.deepEqual(models,["gpt-6-luna"]);assert.equal(f.policy.overview().recent[0].provider,"openai");assert.ok(f.policy.overview().usedUsd>0);assert.equal(f.policy.overview().today,1);
});
