import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {ReviewPolicy} from "../src/server/ai/review-policy";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkGrader} from "../src/server/homework/grader";
import {GradingQuestionSchema,gradingReadingTitle} from "../src/domain/grading";
const date="2026-11-18";
for(const [dailyProvider,reviewProvider,reviewModel,limit,unresolved,exhausted] of [
 ["openai","openai","gpt-6.1-terra",1,false],["openai","openai","gpt-6.1-sol",1,false],["openai","openai","gpt-6.1-terra",0,false],
 ["openai","deepseek","deepseek-flash",1,false],["deepseek","openai","gpt-6.1-terra",1,false],["deepseek","deepseek","deepseek-flash",1,false],
 ["deepseek","deepseek","deepseek-flash",0,false],["openai","deepseek","deepseek-flash",1,true],
 ["openai","openai","gpt-6.1-sol",1,false,true],["openai","openai","gpt-6.1-sol",1,true,true]
] as const)
 test(`${dailyProvider} routine with ${reviewProvider}/${reviewModel} review, cap ${limit}, unresolved ${unresolved}, exhausted ${!!exhausted}: actual grading route`,async t=>{
 const dir=mkdtempSync(join(tmpdir(),"xb-independent-review-")),store=new HomeworkStore(dir,Date.now,null,false,true);
 t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true});});
 const upload=store.begin({date,kind:"homework",files:[{name:"synthetic.png",size:1,sha256:"d".repeat(64)}]}),file=upload.files[0].id,page=file+"-p1";
 store.stored(file,"image/png");store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(upload.id);
 const job=store.claim()!;store.recognized(job,{pages:[{fileId:page,readable:true,subject:"数学",book:"模拟练习",printedPage:"8",content:"模拟算式",uncertainties:[]}]},["数学"],false,0,"Synthetic fixture");store.db.exec("UPDATE jobs SET status='done'");store.transaction(()=>store.grading.queueDay(date,null));
 let generated=0;const models:string[]=[],pictures:string[]=[],providers:string[]=[];const dailyModel=dailyProvider==="openai"?"gpt-6.1-sol":"deepseek-flash";
 const answer=(wrong=false)=>GradingQuestionSchema.parse({kind:"objective",label:"第1题",question:"2+3=?",studentAnswer:wrong?"6":"5",expectedAnswer:"5",verdict:wrong?"wrong":"correct",confidence:"high",explanation:"2+3=5",knowledgePoints:["加法"],cause:"计算错误",causeExplanation:"",nextStep:"",evidence:[{fileId:page,page:1,excerpt:"模拟手写"}]});
 const policy=new ReviewPolicy(store,{provider:"deepseek",model:"deepseek-flash",apiKey:"synthetic"},{OPENAI_API_KEY:"synthetic-openai",DEEPSEEK_API_KEY:"synthetic-deepseek"},async(url,init)=>{
  const address=String(url),body=JSON.parse(String(init?.body)),ds=address.includes("deepseek.com");
  assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer synthetic-"+(ds?"deepseek":"openai"));
  if(String(url).endsWith("/input_tokens"))return Response.json({input_tokens:200});
  generated++;models.push(body.model);providers.push(ds?"deepseek":"openai");const content=ds?body.messages[1].content:body.input[0].content;const image=content[1];pictures.push(ds?image.image_url.url:image.image_url);const text=content[0].text;
  const meta=JSON.parse(text.split("任务数据：")[1].split("\n图片顺序：")[0]);
  if(generated===3)assert.ok(!JSON.stringify(meta.questions).includes("studentAnswer"),"independent check must not be led by an earlier answer");
  const result=generated===1?{scopeComplete:true,note:"",questions:[answer(true)]}:{scopeComplete:true,omittedLabels:[],checks:meta.questions.map((q:{questionId:string})=>({...answer(),...(generated===3 && unresolved?{verdict:"uncertain",confidence:"low"}:{}),questionId:q.questionId}))};
  return ds?Response.json({choices:[{finish_reason:"stop",message:{content:JSON.stringify(result)}}]}):Response.json({status:"completed",usage:{input_tokens:200,output_tokens:100},output:[{content:[{type:"output_text",text:JSON.stringify(result)}]}]});
 });
 store.db.prepare("INSERT INTO model_policy VALUES(1,?)").run(JSON.stringify({...policy.policy,dailyProvider,dailyModel,reviewProvider,reviewModel,monthlyUsd:exhausted || dailyProvider==="deepseek"&&reviewProvider==="deepseek"?0:3,dailyQuestions:limit}));
 const grader=new HomeworkGrader(store,()=>policy.dailyClient(),{images:()=>[{fileId:page,mimeType:"image/png",base64:"dGVzdA=="}]},undefined,policy);
 await grader.tick();
 const actualDaily=exhausted?"deepseek":dailyProvider,actualReview=exhausted?"deepseek":reviewProvider;
 const actualDailyModel=exhausted?"deepseek-flash":dailyModel,actualReviewModel=exhausted?"deepseek-flash":reviewModel;
 assert.deepEqual(models,limit?[actualDailyModel,actualDailyModel,actualReviewModel]:[actualDailyModel,actualDailyModel,actualDailyModel,actualDailyModel]);
 assert.deepEqual(providers,limit?[actualDaily,actualDaily,actualReview]:[actualDaily,actualDaily,actualDaily,actualDaily]);
 assert.equal(policy.overview().today,limit);assert.equal(policy.overview().usedUsd>0,!exhausted && (dailyProvider==="openai" || (reviewProvider==="openai" && !!limit)));
 assert.ok(pictures.every(p=>JSON.stringify(p)===JSON.stringify(pictures[0])),"all independent rounds see the same evidence");
 assert.equal(store.grading.summary(date)[unresolved?"uncertain":"correct"],1);
 if(unresolved){
  const details=store.grading.results(date).batches[0],reading=Object.values(details.readings??{}).flat().find(r=>r.stage==="crossModel")!;
  assert.equal(reading.provider,"deepseek");assert.equal(reading.model,"deepseek-flash");assert.equal(gradingReadingTitle(reading),"DeepSeek 独立复核 · deepseek-flash");
  const key=policy.overview().recent[0].questionKey!;assert.equal(policy.question(key).readings.find(r=>r.stage==="crossModel")!.provider,"deepseek");
  const run=store.db.prepare("SELECT id FROM grading_runs LIMIT 1").get()!.id;store.db.prepare("UPDATE grading_runs SET result=NULL WHERE id=?").run(run);
  assert.equal(policy.question(key).readings[0].provider,"deepseek");
 }
 if(limit) assert.equal(policy.overview().recent[0].provider,actualReview);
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
