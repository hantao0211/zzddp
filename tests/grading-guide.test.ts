import {test} from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {GradeGuide} from "../src/components/grade-guide";
import {AI_INSTRUCTIONS} from "../src/domain/ai-contracts";
import {GradingInspectionSchema, GradingVerificationSchema, reconcileQuestion, type GradedQuestion} from "../src/domain/grading";
import {gradedSlots,capacityGuide} from "../src/domain/grading-guide";
import {gradingTakeaway,gradingDisplayQuestion} from "../src/domain/grading-display";

const question:GradedQuestion={
  label:"应用题",id:"demo-question",question:"28人去坐车，大车限坐8人，小车限坐4人。如果每辆车都坐满，那么可以怎样租车？",
  expectedAnswer:"大车3辆、小车1辆；或大车2辆、小车3辆；或大车1辆、小车5辆；或大车0辆、小车7辆",
  studentAnswer:"①3×8+1×4=28(人)；②8×1+4×5=28(人)；答：大车3辆，小车2辆。",
  kind:"objective",verdict:"wrong",verification:"agreed",confidence:"high",
  explanation:"先核对第一组答句。",cause:"原因待确认",causeExplanation:"还不能确定错因。",nextStep:"逐组列出方案。",
  knowledgePoints:[],sourcePartLabels:[],evidence:[{fileId:"demo-file",page:1,excerpt:"算式"}]
};
function render(q:GradedQuestion) {
  return renderToStaticMarkup(createElement(GradeGuide,{q,signature:false,takeaway:gradingTakeaway(q),expanded:true}));
}
test("old capacity questions show valid calculations, the answer sentence, correction and an independently checked example",()=>{
  const html=render(question);
  assert.equal(html.match(/算对了/g)?.length,2);
  assert.match(html,/答：大车3辆，小车2辆/);
  assert.match(html,/× 共32人/);
  assert.equal(capacityGuide({...question,studentAnswer:question.studentAnswer.replace("答：","答：不能租")})?.statements,undefined);
  assert.match(html,/订正提示/);
  assert.match(html,/解题思路/);
  assert.match(html,/28 − 8 × 2 = 12/);
  assert.doesNotMatch(html,/原因待确认|还不能确定错因/);
  assert.equal(html.match(/先核对第一组答句/g)?.length,1);
  assert.equal(capacityGuide({...question,studentAnswer:question.studentAnswer.replace("3×8","2×8")})?.checks,undefined);
  assert.equal(capacityGuide({...question,expectedAnswer:question.expectedAnswer.split("；")[0]}),undefined);
  assert.equal(capacityGuide({...question,question:question.question+"至少租一辆大车。"}),undefined);
  assert.equal(capacityGuide({...question,verdict:"uncertain"}),undefined);
});
test("both homework rounds request and retain a method distinct from the short comment",()=>{
  for (const task of ["grade_homework","verify_homework_grading"] as const) assert.match(AI_INSTRUCTIONS[task],/solutionSteps字符串/);
  const raw={...question,question:"3盒笔，每盒8支，有多少支？",studentAnswer:"11支",expectedAnswer:"24支",solutionSteps:"每盒同样多，用乘法。\n3×8=24（支）。",explanation:"这里求的是三盒的总数。"};
  const first=GradingInspectionSchema.parse({scopeComplete:true,note:"",questions:[raw]}).questions[0];
  const second=GradingVerificationSchema.parse({scopeComplete:true,omittedLabels:[],checks:[{...raw,questionId:raw.id}]}).checks[0];
  const q=reconcileQuestion(raw.id,first,second,"数学");
  assert.match(render(q),/解题思路[\s\S]*3×8=24/);
  assert.doesNotMatch(render({...q,verdict:"uncertain"}),/解题思路|参考答案/);
  assert.doesNotMatch(render({...q,familyReview:{evidence:"已更正",correction:""}}),/3×8=24/);
  assert.equal(gradingDisplayQuestion({...q,solutionSteps:"按（demo-file）计算"}).solutionSteps,"按计算");
});
test("integer positions require full coverage and consistent overall verdict",()=>{
  const q={...question,question:"5+2=（ ），7+2=____。",studentAnswer:"7，8",expectedAnswer:"7，9"};
  assert.deepEqual(gradedSlots(q)?.map(s=>s.correct),[true,false]);
  assert.match(render(q),/第1空.*✓ 正确.*第2空.*应填.*9.*× 错误/);
  for(const v of [{studentAnswer:"7"},{studentAnswer:"7，8，9"},{studentAnswer:"7，1/2"},{verdict:"correct" as const},{question:"顺序不限（ ）（ ）"}])
    assert.equal(gradedSlots({...q,...v}),undefined);
});
