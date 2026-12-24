import {helpGuide} from "../src/domain/help-guide";
import {agreedHelp} from "../src/domain/homework-help";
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
  return renderToStaticMarkup(createElement(GradeGuide,{q,signature:false,takeaway:gradingTakeaway(q),expanded:true})).replace(/<span aria-label="(?:正确|错误)">([✓×])<\/span>/g,"$1");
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
  const mixed=render({...question,studentAnswer:question.studentAnswer.replace("3×8","2×8")});
  assert.match(mixed,/2×8\+1×4=28.*× 应为20/);
  assert.equal(mixed.match(/✓ 算对了/g)?.length,1);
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

const packing:GradedQuestion={
  ...question, question:"学校买了48本练习册，分装在大、小共9个箱子里。每个大箱子可装8本练习册，每个小箱子可装4本练习册。如果每个箱子都装满，那么大、小箱子各有多少个？",
  studentAnswer:"①5×8＋2×4＝48；②4×3＋8×4＝48；③4×6＋3×8＝48。答句有一个字未看清。",
  expectedAnswer:"大箱子3个，小箱子6个。", familyReview:{correction:"",evidence:"核对过三个算式。"},
  solutionSteps:"过期的讲解", explanation:"只有第三组符合两个条件。"
};
test("逐行标记两个约束，核定过的作答使用当前参考值，保留未看清的答句",()=>{
  const html=render(packing);
  assert.match(html,/①5×8＋2×4＝48 <b class="grade-mismatch">× 只有7箱/);
  assert.match(html,/②4×3＋8×4＝48 <b class="grade-mismatch">× 应为44，只有7箱/);
  assert.match(html,/③4×6＋3×8＝48 <b class="grade-key">✓ 正好9箱/);
  assert.equal(html.match(/答句有一个字未看清/g)?.length,1);
  assert.doesNotMatch(html,/过期的讲解/);
  const sentences=render({...packing,studentAnswer:"①3×8+6×4=48；答：大箱子5个，小箱子2个。大箱子3个，小箱子6个。"});
  assert.match(sentences,/× 7箱，共48本.*✓ 9箱，共48本/);
  assert.match(html,/解题思路.*48 − 36/s);
  assert.match(render({...packing,studentAnswer:"8×3 + 6×4 = 48\n②8×4+4×5=52",familyReview:undefined}),/✓ 正好9箱.*× 共52本，需48本/);
});
test("缺少可靠依据就保留原文，不能因一行模糊而取消其他行的标记",()=>{
  const mixed=render({...packing,studentAnswer:"①字迹不清；②3×8+6×4=48；答：见表。"});
  assert.match(mixed,/①字迹不清\s*<\/span>.*✓ 正好9箱.*答：见表/);
  for(const change of [{question:packing.question+"大箱子至少4个。"}, {verdict:"uncertain" as const},
    {expectedAnswer:"大箱子4个，小箱子5个。"}, {verdict:"correct" as const},
    {familyReview:{correction:"已另订正",evidence:"另有改动"}},{studentAnswer:"试算："+packing.studentAnswer}]){
    assert.doesNotMatch(render({...packing,...change}),/class="grade-sum"/);
  }
});

const ticket:GradedQuestion={...question,studentAnswer:"不会",
  question:"同学们去科技馆，准备了150元用于购买门票。已知科技馆门票价格为：成人票每张30元，学生票每张15元。需要老师陪同，1名老师最多带4名学生。最多可以有几名老师和几名学生参加？",
  expectedAnswer:"老师2名，学生6名。理由：2×30＋6×15＝150（元），最多8人。",
  explanation:"已记为错题，需要讲解。",nextStep:"讲解后再独立做一次。"};
test("旧求助卡先从一名老师试起，逐项解释限制并排除更多人，最后给出结论",()=>{
  const html=render(ticket);
  assert.match(html,/我的作答.*解题思路.*安排 1 名老师.*只能去 5 人.*安排 2 名老师.*90 ÷ 15 = 6.*能不能再多去 1 人.*165 元.*参考答案.*最多 8 人/s);
  assert.doesNotMatch(html,/讲解后再独立|已记为错题|理由：/);
  assert.equal(helpGuide(ticket)?.steps.length,3);
  for(const change of [{question:ticket.question+"每名老师还要买保险。"},{question:"一人免票。"+ticket.question},
      {expectedAnswer:"老师2名，学生5名。理由：旧记录。"}, {question:ticket.question.replace("30元","15元")}]){
    assert.doesNotMatch(render({...ticket,...change}),/安排 1 名老师/);
  }
  for(const change of [{familyReview:{correction:"已补答",evidence:"已核定"}},{verification:"uncertain" as const},
    {verdict:"uncertain" as const},{studentAnswer:"已回答"},{question:"用不会造句"}]) {
    assert.equal(helpGuide({...ticket,...change}),undefined);
  }
});
test("通用求助讲解保留同答案的复核步骤，旧记录可拆分显式理由，不把结论或求助状态重复当方法",()=>{
  const q={...ticket,question:"请填出 go 的过去式。",expectedAnswer:"went"};
  const reading={studentAnswer:"不会",expectedAnswer:"went",verdict:"wrong",confidence:"high",solutionSteps:"1、先看题目要哪种时态。\n2、go 的过去式是不规则变化，要写 went。"};
  const merged=agreedHelp(q,[q,reading])!;
  assert.equal(merged.solutionSteps,reading.solutionSteps);
  assert.match(render(merged),/解题思路.*先看题目.*不规则变化.*参考答案.*went/s);
  assert.equal(agreedHelp(q,[q,{...reading,expectedAnswer:"goes"}])?.solutionSteps,undefined);
  assert.equal(helpGuide({...q,solutionSteps:"went"}),undefined);
  assert.deepEqual(helpGuide({...q,expectedAnswer:"went。解析：go 的过去式是不规则变化。"}),{answer:"went",steps:[{text:"go 的过去式是不规则变化。"}]});
});
