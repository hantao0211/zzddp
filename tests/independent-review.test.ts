import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ReviewPolicy} from "../src/server/ai/review-policy";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkGrader} from "../src/server/homework/grader";
import {GradingQuestionSchema} from "../src/domain/grading";
const date="2026-11-18";
for(const [reviewModel,limit] of [["gpt-6.1-terra",1],["gpt-6.1-sol",1],["gpt-6.1-terra",0]] as const)
 test(`OpenAI routine with ${reviewModel} independent review and cap ${limit}: actual grading route`,async t=>{
 const dir=mkdtempSync(join(tmpdir(),"xb-independent-review-")),store=new HomeworkStore(dir,Date.now,null,false,true);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const upload=store.begin({date,kind:"homework",files:[{name:"synthetic.png",size:1,sha256:"d".repeat(64)}]}),file=upload.files[0].id,page=file+"-p1";
 store.stored(file,"image/png");store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(upload.id);
 const job=store.claim()!;store.recognized(job,{pages:[{fileId:page,readable:true,subject:"数学",book:"模拟练习",printedPage:"8",content:"模拟算式",uncertainties:[]}]},["数学"],false,0,"Synthetic fixture");store.db.exec("UPDATE jobs SET status='done'");store.transaction(()=>store.grading.queueDay(date,null));
 let generated=0;const models:string[]=[],pictures:unknown[]=[];
 const answer=(wrong=false)=>GradingQuestionSchema.parse({kind:"objective",label:"第1题",question:"2+3=?",studentAnswer:wrong?"6":"5",expectedAnswer:"5",verdict:wrong?"wrong":"correct",confidence:"high",explanation:"2+3=5",knowledgePoints:["加法"],cause:"计算错误",causeExplanation:"",nextStep:"",evidence:[{fileId:page,page:1,excerpt:"模拟手写"}]});
 const policy=new ReviewPolicy(store,{provider:"deepseek",model:"deepseek-flash",apiKey:"synthetic"},{OPENAI_API_KEY:"synthetic"},async(url,init)=>{
  assert.ok(String(url).startsWith("https://api.openai.com/"));const body=JSON.parse(String(init?.body));
  if(String(url).endsWith("/input_tokens"))return Response.json({input_tokens:200});
  generated++;models.push(body.model);pictures.push(body.input[0].content[1]);const text=body.input[0].content[0].text;
  const meta=JSON.parse(text.split("任务数据：")[1].split("\n图片顺序：")[0]);
  if(generated===3)assert.ok(!JSON.stringify(meta.questions).includes("studentAnswer"),"independent check must not be led by an earlier answer");
  const result=generated===1?{scopeComplete:true,note:"",questions:[answer(true)]}:{scopeComplete:true,omittedLabels:[],checks:meta.questions.map((q:{questionId:string})=>({...answer(),questionId:q.questionId}))};
  return Response.json({status:"completed",usage:{input_tokens:200,output_tokens:100},output:[{content:[{type:"output_text",text:JSON.stringify(result)}]}]});
 });
 store.db.prepare("INSERT INTO model_policy VALUES(1,?)").run(JSON.stringify({...policy.policy,dailyProvider:"openai",dailyModel:"gpt-6.1-sol",reviewModel,monthlyUsd:3,dailyQuestions:limit}));
 const grader=new HomeworkGrader(store,()=>policy.dailyClient(),{images:()=>[{fileId:page,mimeType:"image/png",base64:"dGVzdA=="}]},undefined,policy);
 await grader.tick();
 assert.deepEqual(models,limit?["gpt-6.1-sol","gpt-6.1-sol",reviewModel]:["gpt-6.1-sol","gpt-6.1-sol","gpt-6.1-sol","gpt-6.1-sol"]);
 assert.equal(policy.overview().today,limit);assert.ok(policy.overview().usedUsd>0);
 assert.ok(pictures.every(p=>JSON.stringify(p)===JSON.stringify(pictures[0])),"all independent rounds see the same evidence");
 assert.equal(store.grading.summary(date).correct,1);
 assert.equal(Number(store.db.prepare("SELECT count(*) AS n FROM analysis_cache WHERE key LIKE 'grade-cross:%'").get()!.n),limit);
});
test("a changed OpenAI review model is probed before saving; failure preserves the previous selection",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"xb-review-save-")),store=new HomeworkStore(dir,Date.now);t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const tested:string[]=[];let fail=false;
 const policy=new ReviewPolicy(store,{provider:"deepseek",model:"deepseek-flash",apiKey:"synthetic"},{OPENAI_API_KEY:"synthetic"},async(url,init)=>{
  const body=JSON.parse(String(init?.body));if(String(url).endsWith("/input_tokens"))return Response.json({input_tokens:100});tested.push(body.model);
  return Response.json({status:"completed",usage:{input_tokens:100,output_tokens:10},output:[{content:[{type:"output_text",text:JSON.stringify({color:fail?"红":"蓝"})}]}]});
 });
 store.db.prepare("INSERT INTO model_policy VALUES(1,?)").run(JSON.stringify({...policy.policy,dailyProvider:"openai",dailyModel:"gpt-6.1-sol",reviewModel:"gpt-6.1-sol",monthlyUsd:3,dailyQuestions:1}));
 await policy.save({...policy.policy,reviewModel:"gpt-6.1-terra"});assert.deepEqual(tested,["gpt-6.1-terra"]);assert.equal(policy.policy.reviewModel,"gpt-6.1-terra");
 fail=true;await assert.rejects(policy.save({...policy.policy,reviewModel:"gpt-6-luna"}),/原设置已保留/);assert.equal(policy.policy.reviewModel,"gpt-6.1-terra");
});
