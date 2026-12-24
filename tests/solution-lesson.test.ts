import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {GradeGuide} from "../src/components/grade-guide";
import {PracticeResult} from "../src/components/practice-results";
import {AI_INSTRUCTIONS} from "../src/domain/ai-contracts";
import {reconcileQuestion,type GradedQuestion} from "../src/domain/grading";
import {usableMethod} from "../src/domain/solution-lesson";
import {HomeworkStore} from "../src/server/homework/store";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeStore} from "../src/server/practice/store";
import {SolutionLessons} from "../src/server/practice/solution-lessons";
import type {StructuredAI} from "../src/server/ai/provider";

const q:GradedQuestion&{verdict:"wrong"}={kind:"objective",id:"demo-q",label:"算一算",question:"24支笔平均分给6人，每人几支？",studentAnswer:"6支",
  expectedAnswer:"4支",explanation:"要算每份的数量。",knowledgePoints:["平均分"],nextStep:"再试试",cause:"原因待确认",causeExplanation:"",
  verdict:"wrong",confidence:"high",verification:"agreed",evidence:[],sourcePartLabels:[]};
const steps=["平均分给6人，用总数除以人数。","24÷6＝4（支）。","每人4支，6人正好拿到24支。"];
const method=steps.join("\n");
test("ordinary mistakes retain a worked method independently of short feedback",()=>{
  for(const task of ["grade_homework","verify_homework_grading","generate_practice","explain_mistake"] as const)
    assert.match(AI_INSTRUCTIONS[task],/每道错题/);
  const checked=reconcileQuestion(q.id,{...q,solutionSteps:method},{...q,questionId:q.id,solutionSteps:q.expectedAnswer},"数学");
  assert.equal(checked.solutionSteps,method);
  const html=renderToStaticMarkup(createElement(GradeGuide,{q:checked,expanded:true,takeaway:"",signature:false}));
  assert.match(html,/订正提示.*解题思路.*平均分给6人.*24÷6.*每人4支/s);
  assert.equal(usableMethod("答案：4支。","4支"),"");
  assert.equal(usableMethod("家长核对：已订正","4支"),"");
  const partial=renderToStaticMarkup(createElement(PracticeResult,{sheet:randomUUID(),number:1,
    answer:{...q,verdict:"blank",questionId:q.id,evidenceIds:[],mark:null,parts:[{...q,evidenceIds:[],mark:null,sub:1,blank:1}]},
    solution:{question:q.question,answer:"4支",explanation:method,id:q.id,sourceMistakeIds:[],estimatedMinutes:1,knowledgePoint:"除法"}}));
  assert.match(partial,/解题思路.*24÷6/s);
});
function setup(t:test.TestContext) {
  const dir=mkdtempSync(join(tmpdir(),"lesson-test-"));
  const homework=new HomeworkStore(join(dir,"work")),reading=new ReadingStore(join(dir,"read"));
  const store=new PracticeStore(homework,reading),db=store.db;
  t.after(()=>{homework.db.close();reading.db.close();rmSync(dir,{recursive:true,force:true});});
  const calls:unknown[]=[];
  const ai:StructuredAI={async run(task,schema,data,images){
    assert.equal(task,"explain_mistake");assert.deepEqual(images,[]);calls.push(data);
    return schema.parse((data as {question:string}).question.includes("插图")?
      {status:"missing",steps:[],missing:"图表"}:{status:"ready",steps,missing:""});
  }};
  return {db,calls,lessons:new SolutionLessons(store,()=>ai),store};
}
test("one quota reservation across concurrent legacy homework and notebook views, invalidated by key changes",async t=>{
  const {db,calls,lessons}=setup(t);
  const run={source:"homework",runId:"r",id:q.id};
  db.prepare("INSERT INTO grading_runs(id,date,primary_page_id,source,status,result,created_at,updated_at) VALUES('r','','page',?,'done',?,'','')")
    .run(JSON.stringify({subject:"数学"}),JSON.stringify({questions:[q]}));
  db.prepare("INSERT INTO grading_mistakes VALUES('m','','','数学','','page',?,'verified')").run(JSON.stringify(q));
  const book={source:"mistake",id:"m"};
  const results=await Promise.all([lessons.get(run,false),lessons.get(book,false)]);
  assert.deepEqual(results,[{steps},{steps}]);
  assert.deepEqual(await lessons.get(book,true),{steps});
  assert.deepEqual(calls,[{subject:"数学",question:q.question,answer:q.expectedAnswer}]);
  assert.equal(db.prepare("SELECT count(*) n FROM homework_ai_calls WHERE task='explain_mistake' AND status='returned'").get()?.n,1);
  await assert.rejects(lessons.get({...run,question:"伪造题目"},true));
  db.prepare("UPDATE grading_mistakes SET payload=?").run(JSON.stringify({...q,familyReview:{},solutionSteps:"旧方法不能复用",expectedAnswer:"每人4支"}));
  await lessons.get(book,true);assert.equal(calls.length,2);
  db.exec("UPDATE grading_runs SET active=0; UPDATE grading_mistakes SET status='retired'");
  await assert.rejects(lessons.get(run,true));await assert.rejects(lessons.get(book,true));
});
test("exams with missing diagrams never get a made-up teacher answer or a changed verdict",async t=>{
  const {db,calls,lessons}=setup(t);
  db.exec("INSERT INTO exams VALUES('e','{}','',''); INSERT INTO exam_pages(id,exam_id,number,sha,bytes) VALUES('p','e',1,'s',4)");
  const raw=JSON.stringify({question:"看插图，哪条线最长？",expectedAnswer:"",verdict:"wrong"});
  db.prepare("INSERT INTO exam_questions VALUES('eq','p',?,'wrong',1)").run(raw);
  for(const source of ["exam","mistake"])assert.deepEqual(await lessons.get({source,id:"eq"},true),{missing:"图表"});
  assert.equal(calls.length,1);assert.equal(db.prepare("SELECT payload FROM exam_questions").get()?.payload,raw);
  db.exec("UPDATE exam_questions SET verdict='uncertain'");
  await assert.rejects(lessons.get({source:"exam",id:"eq"},true));
});
test("practice reuses the verified explanation only after grading, never leaks an undisclosed key",async t=>{
  const {db,calls,lessons}=setup(t);
  const sheet=randomUUID(),target={source:"practice",sheet,id:q.id};
  const paper={questions:[{id:q.id,question:q.question,answer:q.expectedAnswer,explanation:method}]};
  const result=JSON.stringify({answers:[{questionId:q.id,verdict:"wrong",expectedAnswer:q.expectedAnswer,explanation:"家长核对：确实错了"}]});
  db.prepare("INSERT INTO practice_tasks(id,date,subject,scope,status,stage,profile,sources,paper,version,actor,reward_day,created_at,updated_at,result) VALUES(?,'2026-12-01','数学','curricular','graded','grading','{}','[]',?,1,'demo','','','',?)").run(sheet,JSON.stringify(paper),result);
  assert.deepEqual(await lessons.get(target,false),{steps});
  db.prepare("UPDATE practice_tasks SET result=?").run(result.replace(q.expectedAnswer,""));
  await assert.rejects(lessons.get(target,false));
  assert.deepEqual(await lessons.get(target,true),{steps});
  db.exec("UPDATE practice_tasks SET status='ready'");
  await assert.rejects(lessons.get(target,true));assert.equal(calls.length,0);
});
