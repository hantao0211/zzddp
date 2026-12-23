import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {HomeworkStore} from "../src/server/homework/store";
import {ReadingStore} from "../src/server/reading/store";
import {saveStudentProfile} from "../src/server/reading/student-profile";
import {PracticeStore} from "../src/server/practice/store";
import {PracticeWorker} from "../src/server/practice/worker";
import type {StructuredAI} from "../src/server/ai/provider";

test("both independent grading passes use the printed question while the original paper is preserved",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"practice-writing-")),homework=new HomeworkStore(join(dir,"learning")),reading=new ReadingStore(join(dir,"reading")),store=new PracticeStore(homework,reading),parent={id:randomUUID(),username:"synthetic",name:"模拟家长",role:"parent" as const};
 try{
  saveStudentProfile(reading,{grade:4,semester:1,school:"模拟学校",region:"模拟地区"},parent.id);
  const source=randomUUID(),date=reading.today();
  const question={id:source,label:"第1题",kind:"objective",question:"1+1等于几？",studentAnswer:"3",expectedAnswer:"2",verdict:"wrong",confidence:"high",explanation:"加法练习",knowledgePoints:["整数加法"],cause:"计算错误",causeExplanation:"模拟依据",nextStep:"再算一次",evidence:[{fileId:"synthetic-page",page:1,excerpt:"模拟"}],sourcePartLabels:[],verification:"agreed"};
  homework.db.prepare("INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload) VALUES(?,?,?,?,?,?,?)").run(source,date,date,"数学","课堂练习","synthetic-page",JSON.stringify(question));
  const seen:string[][]=[];
  const raw="在横线填数：\n（1） 1+____=2。\n作答区：\n（1） ____";
  const story="图书室有80本绘本，上午借出15本，下午借出25本，还剩多少本？请写出计算过程。";
  const ai:StructuredAI={async run(task,schema,metadata:any){
   if(task==="generate_practice")return schema.parse({title:"模拟题单",subject:"数学",questions:[1,2,3].map(n=>({id:"q"+n,sourceMistakeIds:[source],knowledgePoint:"整数加法",question:n===1?raw:story,answer:n===1?"1":"40本",explanation:n===1?"1加1等于2":"80-15-25=40（本）",estimatedMinutes:5}))});
   if(task==="verify_practice")return schema.parse({approved:true,checks:metadata.candidate.questions.map((q:any)=>({questionId:q.id,correct:true,reason:"模拟独立核对"}))});
   if(task==="grade_practice"){
    seen.push(metadata.questions.map((q:any)=>q.question));
    assert.ok(metadata.questions.every((q:any)=>!('answer' in q)&&!('explanation' in q)));
    const written=seen.length===1?"15+25=40（本）；80-40=40（本）。答：还剩40本。":"15＋25＝40(本)；80−40＝40(本)；还剩40本";
    return schema.parse({scopeComplete:true,note:"",answers:metadata.questions.map((q:any)=>({questionId:q.id,
      studentAnswer:q.id==="q1"?"1":q.id==="q2"?written:written.replace("15","16"),expectedAnswer:q.id==="q1"?"1":"40本",verdict:"correct",confidence:"high",explanation:"模拟核对",evidenceIds:[metadata.pages[0]]}))});
   }
   throw Error("Unexpected synthetic task "+task);
  }};
  const item=store.create("数学",parent),worker=new PracticeWorker(store,()=>ai);await worker.tick();
  assert.equal(store.view(item.id).paper!.questions[0].question,raw);
  store.submit(item.id,{photos:[{name:"synthetic.jpg",image:Buffer.from([255,216,255,224,1,2,3,4]).toString("base64")}]},parent);await worker.tick();
  assert.equal(seen.length,2);assert.ok(seen.every(([text])=>text==="在横线填数：\n（1） 1+____=2。"));
  assert.equal(store.view(item.id).paper!.questions[0].question,raw);
  assert.equal(store.view(item.id).status,"graded");
  const answers=store.view(item.id).result!.answers;
  assert.deepEqual(answers.map(a=>a.verdict),["correct","correct","uncertain"]);
  assert.match(answers[2].explanation,/计算过程/);
 }finally{homework.close();reading.close();rmSync(dir,{recursive:true,force:true});}
});
