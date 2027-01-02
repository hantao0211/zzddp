import { attachPracticeRounds, checkedPass, practicePassSchema } from "../src/server/practice/grading";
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

test("counting options and one calculation on ruled paper each require one answer", () => {
  for (const text of [
    "下面有____种做法符合要求。\n①排成两行。\n②排成三行。\n③排成四行。",
    "用简便方法计算。\n48÷24\n计算过程：\n________\n________\n________",
  ]) {
    assert.deepEqual(practiceTargets(text), []);
    const sheet = {...paper, questions:[{...paper.questions[0], question:text, answer:"2"}]};
    const a = read();
    Object.assign(a.answers[0], {studentAnswer:"1", expectedAnswer:"2"});
    const result = reconcilePractice(sheet,a,a).answers[0];
    assert.equal(result.verdict,"wrong");
    assert.equal(result.parts,undefined);
    const b = structuredClone(a);
    b.answers[0].evidenceIds=["other"];
    assert.equal(reconcilePractice(sheet,a,b).answers[0].verdict,"uncertain");
    b.answers[0].evidenceIds=["page"];
    b.answers[0].studentAnswer="3";
    assert.equal(reconcilePractice(sheet,a,b).answers[0].verdict,"uncertain");
  }
  assert.equal(practiceTargets("下面有____种做法。①填____。②填____。").length,2);
  assert.equal(practiceTargets("36÷6\n24÷6\n计算过程：\n____\n____").length,2);
  assert.equal(practiceTargets("计算过程：\n第一步____\n第二步____").length,2);
  assert.equal(practiceTargets("在____里填比较符号。\n（1）5____7\n（2）6____4").length,2);
});

test("two explicit blank readings allow a label but never override ink or an uncertain reading", () => {
  const left=read(), right=read();
  Object.assign(left.answers[0].parts![1],{studentAnswer:"",verdict:"blank"});
  const other=right.answers[0].parts![1];
  Object.assign(other,{studentAnswer:"空白",verdict:"blank"});
  const answer=()=>reconcilePractice(paper,left,right).answers[0].parts![1];
  assert.equal(answer().verdict,"blank");
  assert.equal(answer().studentAnswer,"");
  other.studentAnswer="6";
  assert.equal(answer().verdict,"uncertain");
  Object.assign(other,{studentAnswer:"空白",verdict:"uncertain"});
  assert.equal(answer().verdict,"uncertain");
});

test("malformed fields, duplicates and missing entries only invalidate their own targets",()=>{
  assert.deepEqual(z.toJSONSchema(practicePassSchema),z.toJSONSchema(PracticeGradeSchema));
  const source=read(), q=source.answers[0];
  const sheet={...paper,questions:["a","b","c"].map(id=>({...paper.questions[0],id}))};
  const pass={...source,answers:sheet.questions.map(({id})=>({...structuredClone(q),questionId:id}))};
  const noisy=structuredClone(pass);
  noisy.answers.splice(1,0,structuredClone(noisy.answers[0]));
  Object.assign(noisy.answers[2].parts![0],{confidence:"invalid"});
  Object.assign(noisy.answers[2].parts![1],{evidenceIds:["other"]});
  const result=reconcilePractice(sheet,checkedPass(noisy,sheet,["page"]),pass);
  assert.deepEqual(result.answers.map(a=>a.verdict),["uncertain","uncertain","wrong"]);
  assert.deepEqual(result.answers[1].parts?.map(p=>p.verdict),["uncertain","uncertain","correct","wrong","correct"]);
  assert.equal(result.answers[0].parts?.length,5);
  assert.ok(result.answers[0].parts?.every(p=>p.verdict==="uncertain"&&!p.mark));
  assert.ok(!JSON.stringify(result).includes("other"));
});

test("single answers need common page evidence and cannot silently lose decimals",()=>{
  const sheet={...paper,questions:[{...paper.questions[0],question:"计算 15÷10。",answer:"1.5"}]};
  const a=read(),b=read();
  for(const v of [a,b])Object.assign(v.answers[0],{parts:undefined,verdict:"correct",expectedAnswer:"1.5",studentAnswer:"1.5"});
  assert.equal(reconcilePractice(sheet,a,b).answers[0].verdict,"correct");
  b.answers[0].evidenceIds=["back"];
  assert.equal(reconcilePractice(sheet,a,b).answers[0].verdict,"uncertain");
  b.answers[0].evidenceIds=["page"];
  for(const v of [a,b])v.answers[0].studentAnswer="15";
  assert.equal(reconcilePractice(sheet,a,b).answers[0].verdict,"uncertain");
});

test("a missing or duplicated numbered key leaves later independent keys in place",()=>{
  for(const answer of ["（1）3；（3）5，6；（4）2","（1）3；（2）6；（2）6；（3）5，6；（4）2"]){
    const sheet={...paper,questions:[{...paper.questions[0],answer}]};
    const result=reconcilePractice(sheet,read(),read()).answers[0];
    assert.deepEqual(result.parts?.map(p=>p.verdict),["correct","uncertain","correct","wrong","correct"]);
  }
});

test("单道应用题按原过程逐式验算，保留原答、批改位置和独立参考答案", () => {
  const sheet = {...paper, questions:[{...paper.questions[0], question:"书架上原有60本书，借出24本，还剩多少本？请列式。", answer:"36本"}]};
  const a = read(), b = read();
  const first = "60−24＝36（本）。答：还剩36本。";
  const second = "60-24=36(本)；还剩36本";
  for (const pass of [a,b]) Object.assign(pass.answers[0], {parts:undefined,verdict:"correct",expectedAnswer:"36本",studentAnswer:first});
  const grade = () => reconcilePractice(sheet,a,b).answers[0];
  assert.equal(grade().verdict,"correct");
  b.answers[0].studentAnswer=second;
  assert.equal(grade().verdict,"correct");
  assert.equal(grade().studentAnswer,second);
  assert.equal(grade().mark?.photo,"page");
  for (const text of ["60-24=38（本）。答：还剩36本。","60-23=36（本）。答：还剩36本。","60-24=36（支）。答：还剩36本。","60-24=36（本）。答：借出36本。","60-24=36（本）。答：还剩3.6本。"]) {
    a.answers[0].studentAnswer=b.answers[0].studentAnswer=text;
    assert.equal(grade().verdict,"uncertain",text);
  }
  a.answers[0].studentAnswer=first;b.answers[0].studentAnswer=second;
  b.answers[0].confidence="low";
  assert.equal(grade().verdict,"uncertain");
  b.answers[0].confidence="high";b.answers[0].evidenceIds=["other"];
  assert.equal(grade().verdict,"uncertain");
  b.answers[0].evidenceIds=["page"];sheet.questions[0].answer="35本";
  assert.equal(grade().verdict,"uncertain");
});

test("matching medium readings settle by slot and historical holds still show both original reads",()=>{
  const one=read(),two=read();
  for(const pass of [one,two])pass.answers[0].parts![3].confidence="medium";
  two.answers[0].parts!.reverse();
  const grade=reconcilePractice(paper,one,two);
  const part=grade.answers[0].parts![3];
  assert.equal(part.verdict,"wrong");
  assert.equal(part.confidence,"medium");
  assert.equal(grade.answers[0].verdict,"wrong");
  assert.equal(grade.answers[0].confidence,"medium");
  // A historical result has not been written back. Its comparison must remain visible.
  grade.answers[0].verdict=part.verdict="uncertain";
  part.explanation="两次识别或解答尚未一致，先保留为待确认。";
  attachPracticeRounds(grade,paper,["page"],pass=>JSON.stringify(pass==="one"?one:two),true);
  assert.match(part.explanation,/一致.*旧卷/);
  assert.deepEqual(part.rounds?.map(r=>[r?.studentAnswer,r?.verdict,r?.confidence,r?.expectedAnswer]),
    [["8","wrong","medium","6"],["8","wrong","medium","6"]]);
  assert(!grade.answers[0].parts![1].rounds);
  assert(!grade.answers[0].rounds);
  assert(!JSON.stringify(z.toJSONSchema(PracticeGradeSchema)).includes('"rounds"'));
});

test("comparison separates different readings, different judgements and missing evidence",()=>{
  const one=read(),two=read();
  const ps=two.answers[0].parts!;
  ps[0].studentAnswer="4";
  ps[1].verdict="wrong";
  ps[2].expectedAnswer="9";
  ps[3].evidenceIds=["stale"];
  ps.push(ps[4]);
  const grade=reconcilePractice(paper,one,two);
  attachPracticeRounds(grade,paper,["page"],k=>JSON.stringify(k==="one"?one:two),false);
  const parts=grade.answers[0].parts!;
  assert.match(parts[0].explanation,/作答不同/);
  assert.match(parts[1].explanation,/判定不同/);
  assert.match(parts[2].explanation,/参考答案不同/);
  assert.deepEqual(parts[0].rounds?.map(r=>r?.studentAnswer),["3","4"]);
  assert(!("expectedAnswer" in parts[0].rounds![0]!));
  assert.equal(parts[3].rounds![1],null);
  assert.equal(parts[4].rounds![1],null);
  attachPracticeRounds(grade,paper,["page"],k=>k==="one"?undefined:"{",true);
  assert.deepEqual(parts[0].rounds,[null,null]);
  assert.match(parts[0].explanation,/没有可对照/);
});

test("an uncertain empty response and missing cached reads keep distinct review hints",()=>{
  const one=read(),two=read();
  for (const pass of [one,two]) Object.assign(pass.answers[0].parts![0],
    {studentAnswer:"",verdict:"blank",confidence:"medium"});
  assert.equal(reconcilePractice(paper,one,two).answers[0].parts![0].verdict,"blank");
  two.answers[0].parts![0].mark=null;
  const grade=reconcilePractice(paper,one,two);
  const part=grade.answers[0].parts![0];
  assert.match(part.explanation,/都读为空白.*浅色笔迹/);
  part.explanation="算式与答句有冲突。";
  attachPracticeRounds(grade,paper,["page"],()=>undefined,true);
  assert.match(part.explanation,/没有可对照.*算式与答句有冲突/);
});

test("medium agreement requires consistent work, identity, location and key",()=>{
  const a=read(),b=read();
  const left=a.answers[0].parts!,right=b.answers[0].parts!;
  for(const p of left)p.confidence="medium";
  const grade=()=>reconcilePractice(paper,a,b).answers[0].parts!;
  assert.deepEqual(grade().map(p=>p.verdict),["correct","correct","correct","wrong","correct"]);
  assert(grade().every(p=>p.confidence==="medium"));
  right[0].confidence="low";
  right[1].mark!.y+=200;
  left[2].expectedAnswer=right[2].expectedAnswer="3";
  left[3].studentAnswer=right[3].studentAnswer="未辨清";
  right[4].verdict="wrong";
  const results=grade();
  assert(results.every(p=>p.verdict==="uncertain"));
  assert.match(results[1].explanation,/位置不同/);
  assert.match(results[3].explanation,/缺少清楚/);
});

test("medium agreement on a single answer preserves letter case and verifies worked calculations",()=>{
  const sheet={...paper,questions:[{...paper.questions[0],question:"选择正确的一项。",answer:"B"}]};
  const a=read(),b=read();
  const set=(studentAnswer:string,expectedAnswer:string)=>{
    for(const pass of [a,b])Object.assign(pass.answers[0],{studentAnswer,expectedAnswer,parts:undefined,confidence:"medium",verdict:"correct"});
  };
  const grade=()=>reconcilePractice(sheet,a,b).answers[0];
  set("B","B");
  assert.equal(grade().verdict,"correct");
  b.answers[0].studentAnswer="b";
  assert.equal(grade().verdict,"uncertain");
  Object.assign(sheet.questions[0],{question:"书架上原有60本书，借出24本，还剩多少本书？",answer:"36本"});
  set("60−24＝36（本）。答：还剩36本。","36本");
  assert.equal(grade().verdict,"correct");
  assert.equal(grade().confidence,"medium");
  set("60−23＝36（本）。答：还剩36本。","36本");
  assert.equal(grade().verdict,"uncertain");
  assert.match(grade().explanation,/算式/);
});

test("old comparisons cannot report consensus across different photos",()=>{
  const first=read(),second=read();
  second.answers[0].parts![0].evidenceIds=["back"];
  const result=reconcilePractice(paper,first,second);
  attachPracticeRounds(result,paper,["page","back"],k=>JSON.stringify(k==="one"?first:second),true);
  assert.match(result.answers[0].parts![0].explanation,/照片不同/);
});

test("choice key wording requires a unique matching printed option and independent evidence",()=>{
  const stem="选择合适的短语。\nShe has ____.（A. a red bag  B. a red ball）";
  const sheet={...paper,subject:"英语" as const,questions:[{...paper.questions[0],question:stem,answer:"A"}]};
  const pass=(expectedAnswer:string,studentAnswer="B",verdict="wrong",confidence="high")=>PracticeGradeSchema.parse({
    scopeComplete:true,note:"",answers:[{questionId:"q",expectedAnswer,studentAnswer,verdict,confidence,explanation:"根据原题核对。",evidenceIds:["p"]}]
  });
  const one=pass("A. a red bag"),two=pass("A");
  const answer=reconcilePractice(sheet,one,two).answers[0];
  assert.equal(answer.verdict,"wrong");assert.equal(answer.studentAnswer,"B");
  assert.equal(one.answers[0].expectedAnswer,"A. a red bag");
  assert.equal(reconcilePractice(sheet,pass("Ａ． a red bag","A","correct","medium"),pass("A","A","correct")).answers[0].verdict,"correct");
  for(const conflict of [pass("A. a red ball"),pass("B. a red bag"),pass("A. a Red bag"),pass("A","B. a red bag"),
    pass("A","B","wrong","low"),pass("A","A","correct"),pass("A","B","correct")]){
    assert.equal(reconcilePractice(sheet,conflict,two).answers[0].verdict,"uncertain");
  }
  for(const question of ["填入一个大写字母。","A. a red bag B. a red ball A. a red bag B. a red ball"]){
    assert.equal(reconcilePractice({...sheet,questions:[{...sheet.questions[0],question}]},one,two).answers[0].verdict,"uncertain");
  }
});

test("each subquestion matches its own printed choices only",()=>{
  const question="选词填空。\n（1）____ （A. cat B. dog）\n（2）____ （A. dog B. cat）";
  const sheet={...paper,subject:"英语" as const,questions:[{...paper.questions[0],question,answer:"A；A"}]};
  const pass=(keys:string[])=>{
    const result=read(),q=result.answers[0];
    q.parts=keys.map((expectedAnswer,i)=>({...q.parts![0],sub:i+1,blank:1,studentAnswer:"A",expectedAnswer,verdict:"correct"}));
    return result;
  };
  const result=reconcilePractice(sheet,pass(["A. cat","A. cat"]),pass(["A","A"]));
  assert.deepEqual(result.answers[0].parts?.map(p=>p.verdict),["correct","uncertain"]);
});
