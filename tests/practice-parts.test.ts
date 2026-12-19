import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { PracticeGradeSchema, type PracticeGrade, type PracticePaper } from "../src/domain/practice";
import { practiceTargets, partLabel } from "../src/domain/practice-parts";
import { reconcilePractice } from "../src/server/practice/worker";

const question = "按要求填空。\n（1） 6+____=9\n（2） 8−____=2\n（3） 2×____=____+4\n（4） 5+____=7";
const paper: PracticePaper = { title:"练习", subject:"数学", questions:[{
  id:"q", question, answer:"（1）3；（2）6；（3）5，6；（4）2", explanation:"示例",
  knowledgePoint:"运算", estimatedMinutes:4, sourceMistakeIds:["source"],
}] };
function read(): PracticeGrade {
  const positions = practiceTargets(question);
  return PracticeGradeSchema.parse({ scopeComplete:true, note:"", answers:[{
    questionId:"q", studentAnswer:"合并作答", expectedAnswer:"合并答案", verdict:"wrong", confidence:"high",
    evidenceIds:["page"], explanation:"整题", mark:{photo:"page", x:50, y:20},
    parts:positions.map((p,i) => ({
      ...p, studentAnswer:["3","6","5","8","2"][i], expectedAnswer:["3","6","5","6","2"][i],
      explanation:"逐空核对", verdict:i===3?"wrong":"correct", confidence:"high", evidenceIds:["page"],
      mark:{photo:"page",x:p.blank * 300,y:p.sub * 200},
    })),
  }] });
}

test("printed positions distinguish subquestions, answer lines and individual blanks", () => {
  assert.deepEqual(practiceTargets(question).map(partLabel),["（1）第1空","（2）第1空","（3）第1空","（3）第2空","（4）第1空"]);
  assert.deepEqual(practiceTargets("① 誊写句子。② 说明理由。").map(partLabel),["（1）","（2）"]);
  assert.deepEqual(practiceTargets("写出（ ）和____。").map(partLabel),["第1空","第2空"]);
  assert.deepEqual(practiceTargets("计算 (3+4)×7。\n作答区：____"),[]);
  assert.deepEqual(practiceTargets("选一项（ ）。 A. 甲 B. 乙"),[]);
  assert.ok(JSON.stringify(z.toJSONSchema(PracticeGradeSchema)).includes("parts"));
});

test("a single incorrect blank gets its own mark, matching by identity across reversed readings", () => {
  const other=read();
  other.answers[0].parts!.reverse();
  const answer=reconcilePractice(paper,read(),other).answers[0];
  assert.equal(answer.mark,null);
  assert.equal(answer.verdict,"wrong");
  assert.deepEqual(answer.parts?.map(p=>p.verdict),["correct","correct","correct","wrong","correct"]);
  assert.deepEqual(answer.parts?.[3].mark,{photo:"page",x:600,y:600});
  assert.equal(answer.parts?.[3].expectedAnswer,"6");
});

test("missing, duplicate, disputed, blank or misplaced evidence stays local to its blank", () => {
  const a=read(),b=read();
  const parts=b.answers[0].parts!;
  parts[0].mark!.photo="other";
  parts[1].studentAnswer="9";
  parts.push(parts[2]);
  parts.splice(3,1);
  const result=reconcilePractice(paper,a,b).answers[0];
  assert.deepEqual(result.parts?.map(p=>p.verdict),["correct","uncertain","uncertain","uncertain","correct"]);
  assert.equal(result.parts?.[0].mark,null);
  assert.equal(result.verdict,"uncertain");
  const empty=read();
  Object.assign(empty.answers[0].parts![3],{studentAnswer:"",verdict:"blank"});
  assert.equal(reconcilePractice(paper,empty,empty).answers[0].verdict,"blank");
  const legacy=read();
  delete legacy.answers[0].parts;
  const incomplete=reconcilePractice(paper,legacy,legacy).answers[0];
  assert.equal(incomplete.verdict,"uncertain");
  assert.equal(incomplete.mark,null);
  assert.equal(incomplete.parts?.length,5);
});

test("two matching guesses cannot override the key or erase a decimal point", () => {
  const a=read();
  a.answers[0].parts![1].expectedAnswer="60";
  a.answers[0].parts![2].studentAnswer=".5";
  const result=reconcilePractice(paper,a,a).answers[0];
  assert.deepEqual(result.parts?.map(p=>p.verdict),["correct","uncertain","uncertain","wrong","correct"]);
});
