import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {z} from "zod";
import {ReviewPolicy} from "../src/server/ai/review-policy";
import {HomeworkStore} from "../src/server/homework/store";
import {ModelPolicySchema} from "../src/domain/model-policy";
import type {AIConfiguration} from "../src/server/ai/provider";

const value=z.object({value:z.string()});
function setup(t:TestContext,initial:AIConfiguration={provider:"deepseek",model:"deepseek-flash",apiKey:"deepseek-test"},env:Record<string,string>={OPENAI_API_KEY:"openai-test",DEEPSEEK_API_KEY:"deepseek-test"}) {
 const dir=mkdtempSync(join(tmpdir(),"xb-daily-model-")),store=new HomeworkStore(dir,Date.now);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const calls:{url:string;body:any;authorization:string|null}[]=[];
 const state={offline:false,failGeneration:false,color:"蓝",holdCount:undefined as undefined|(()=>Promise<void>)};
 const policy=new ReviewPolicy(store,initial,env,async(url,init)=>{
  const body=JSON.parse(String(init?.body)),address=String(url);calls.push({url:address,body,authorization:new Headers(init?.headers).get("Authorization")});
  if(state.offline || (state.failGeneration && address.endsWith("/responses")))return new Response("offline",{status:503});
  if(address.endsWith("/input_tokens")){await state.holdCount?.();return Response.json({input_tokens:100});}
  const text=JSON.stringify(body),result=text.includes("check_model_image")||text.includes("合成图像测试") ? {color:state.color} : {value:"done"};
  return address.includes("deepseek.com") ? Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(result)}}]})
   : Response.json({status:"completed",usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:"output_text",text:JSON.stringify(result)}]}]});
 });
 const set=(changes:object)=>store.db.prepare("INSERT OR REPLACE INTO model_policy(id,config) VALUES(1,?)").run(JSON.stringify({...policy.policy,...changes}));
 const openai=()=>policy.save({...policy.policy,dailyProvider:"openai",dailyModel:"gpt-6.1-sol",monthlyUsd:3,dailyQuestions:0,retryFailedTasks:true});
 return {policy,store,calls,state,set,openai};
}
test("old policy keeps its configured provider and credentials, and supports either initial provider",t=>{
 const f=setup(t);f.store.db.prepare("INSERT INTO model_policy VALUES(1,?)").run(JSON.stringify({dailyModel:"deepseek-flash",reviewModel:"gpt-6.1-terra",monthlyUsd:3,dailyQuestions:1}));
 assert.deepEqual(f.policy.daily(),{provider:"deepseek",model:"deepseek-flash",apiKey:"deepseek-test"});
 const other=setup(t,{provider:"openai",model:"gpt-6-luna",apiKey:"initial-openai"},{});assert.equal(other.policy.daily().provider,"openai");assert.equal(other.policy.daily().apiKey,"initial-openai");
});
test("save probes only a synthetic image, switches endpoint and credentials, and persists after restart",async t=>{
 const f=setup(t);await f.openai();assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.url.startsWith("https://api.openai.com/")));assert.ok(f.calls.every(c=>c.authorization==="Bearer openai-test"));
 assert.ok(f.calls[1].body.input[0].content[1].image_url.startsWith("data:image/png;base64,"));assert.equal(f.calls[1].body.model,"gpt-6.1-sol");
 assert.deepEqual(await f.policy.dailyClient().run("extract_homework",value,{},[{fileId:"synthetic",mimeType:"image/png",base64:"dGVzdA=="}]),{value:"done"});
 assert.equal(f.calls.at(-1)!.body.max_output_tokens,8192);assert.equal(f.calls.at(-1)!.body.store,false);
 const restarted=new ReviewPolicy(f.store,{provider:"deepseek",model:"deepseek-flash",apiKey:"initial"},{OPENAI_API_KEY:"openai-test"});assert.deepEqual(restarted.daily(),{provider:"openai",model:"gpt-6.1-sol",apiKey:"openai-test"});
 const overview=f.policy.overview();assert.equal(overview.today,0);assert.ok(overview.usedUsd>0);assert.equal(overview.recent[0].reason,"日常任务");assert.equal(overview.recent[0].unavailableReason,null);
 assert.equal(f.store.db.prepare("SELECT result FROM model_reviews WHERE key LIKE 'daily:%'").get()!.result,null,"ordinary conversations are not duplicated into review results");
});
test("failed model probes, missing keys and unknown unpriced models preserve the old selection",async t=>{
 const f=setup(t);f.state.color="红";await assert.rejects(f.openai(),/原设置已保留/);assert.equal(f.policy.daily().provider,"deepseek");
 assert.equal(ModelPolicySchema.safeParse({...f.policy.policy,dailyProvider:"openai",dailyModel:"unknown"}).success,false);
 const missing=setup(t,undefined,{});await assert.rejects(missing.openai(),/密钥/);assert.equal(missing.calls.length,0);assert.equal(missing.policy.daily().provider,"deepseek");
});
test("OpenAI routine calls use the shared monthly budget but never the extra-review daily count",async t=>{
 const f=setup(t);await f.openai();const before=f.policy.overview().usedUsd;
 await f.policy.dailyClient().run("grade_homework",value,{});assert.equal(f.calls.at(-1)!.body.max_output_tokens,16000);
 assert.equal(f.policy.overview().today,0);assert.ok(f.policy.overview().usedUsd>before);
 f.set({monthlyUsd:0});const n=f.calls.length;assert.deepEqual(await f.policy.dailyClient().run("extract_homework",value,{}),{value:"done"});assert.equal(f.calls.length,n+1);assert.ok(f.calls.at(-1)!.url.includes("deepseek.com"));assert.equal(f.policy.overview().today,0);
});
test("concurrent routine requests reserve the monthly budget before paid dispatch",async t=>{
 const f=setup(t);f.set({dailyProvider:"openai",dailyModel:"gpt-6.1-sol",monthlyUsd:0.1,dailyQuestions:0});
 let release!:()=>void;const gate=new Promise<void>(r=>{release=r});let counted=0;f.state.holdCount=async()=>{if(++counted===2)release();await gate;};
 const results=await Promise.allSettled([f.policy.dailyClient().run("extract_homework",value,{}),f.policy.dailyClient().run("extract_homework",value,{})]);
 assert.equal(results.filter(r=>r.status==="fulfilled").length,2);assert.equal(f.calls.filter(c=>c.url.includes("deepseek.com")).length,1);assert.equal(f.calls.filter(c=>c.url.endsWith("/responses")).length,1);
});
test("a changed selection during input counting cannot dispatch the stale OpenAI model",async t=>{
 const f=setup(t);await f.openai();f.state.holdCount=async()=>{f.set({dailyProvider:"deepseek",dailyModel:"deepseek-flash"});};const n=f.calls.filter(c=>c.url.endsWith("/responses")).length;
 await assert.rejects(f.policy.dailyClient().run("extract_homework",value,{}),/设置已更新/);assert.equal(f.calls.filter(c=>c.url.endsWith("/responses")).length,n);
});
test("OpenAI routine errors retry DeepSeek once without repeating OpenAI",async t=>{
 const f=setup(t);await f.openai();f.set({dailyQuestions:3});const n=f.calls.length;
 f.state.failGeneration=true;assert.deepEqual(await f.policy.dailyClient().run("extract_homework",value,{}),{value:"done"});assert.equal(f.calls.length,n+3);assert.equal(f.policy.overview().recent[0].status,"done");assert.equal(f.policy.overview().recent[0].provider,"deepseek");
});
test("switching back to DeepSeek restores its endpoint without spending OpenAI routine budget",async t=>{
 const f=setup(t);await f.openai();await f.policy.save({...f.policy.policy,dailyProvider:"deepseek",dailyModel:"deepseek-flash",dailyQuestions:0});
 const spent=f.policy.overview().usedUsd;assert.deepEqual(await f.policy.dailyClient().run("extract_homework",value,{}),{value:"done"});assert.ok(f.calls.at(-1)!.url.includes("deepseek.com"));assert.equal(f.calls.at(-1)!.authorization,"Bearer deepseek-test");assert.equal(f.policy.overview().usedUsd,spent);
});

test("all ordinary task families use the selected OpenAI model with task-appropriate output limits",async t=>{
 const f=setup(t);await f.openai();
 for(const task of ["grade_homework","read_marked_exam","reading_review","generate_practice","tutor_answer"] as const){
  await f.policy.dailyClient().run(task,value,{});const call=f.calls.at(-1)!;assert.ok(call.url.includes("openai.com"));assert.equal(call.body.model,"gpt-6.1-sol");assert.equal(call.body.max_output_tokens,["reading_review","tutor_answer"].includes(task)?2048:16000);
 }
 assert.equal(f.policy.overview().today,0);
});
