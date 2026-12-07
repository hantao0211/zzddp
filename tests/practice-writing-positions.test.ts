import assert from "node:assert/strict";
import test from "node:test";
import {formatPracticeQuestionText} from "../src/domain/practice-question-text";
import {handwritingLayout} from "../src/domain/practice-handwriting";
import {practiceDocument} from "../src/server/practice/document";
import type {PracticePaper} from "../src/domain/practice";

const inline = "根据音标写单词，再填入句子。\n（1） /riːd/ 对应的单词是：____\n（2） Please ____ a book.";
const duplicate = inline + "\n作答区：\n（1） ____\n（2） ____";
const blanks = (text: string) => handwritingLayout(text,"英语").flatMap(g=>g.segments).filter(s=>s.width!==undefined);

test("existing inline blanks are the only writing positions in the worksheet and its answer key",()=>{
 assert.equal(formatPracticeQuestionText(duplicate),inline);
 assert.equal(formatPracticeQuestionText(formatPracticeQuestionText(duplicate)),inline);
 assert.equal(blanks(duplicate).length,2);
 assert.ok(handwritingLayout(duplicate,"英语").every(g=>g.space===0));
 const paper={subject:"英语",title:"模拟填空",questions:[{id:"q1",sourceMistakeIds:["synthetic"],knowledgePoint:"动词",question:duplicate,answer:"read",explanation:"根据音标和句意填写。",estimatedMinutes:4}]} as PracticePaper;
 const html=practiceDocument(paper,"4年级","2026-11-20");
 assert.equal((html.match(/class="xb-writing-blank"/g)||[]).length,2);
 assert.ok(!html.includes("作答区"));
 const key=practiceDocument(paper,"4年级","2026-11-20",true);
 assert.ok(!key.includes("作答区"));assert.ok(key.includes("参考答案："));assert.ok(key.includes("read"));
 assert.equal(paper.questions[0].question,duplicate,"rendering does not rewrite the saved question");
});
test("a choice or judgement answer line is retained when it is the only answer position",()=>{
 const choice="选出合适的词。 A. read B. write\n你的答案：____";
 assert.match(formatPracticeQuestionText(choice),/你的答案：____$/);
 assert.equal(blanks(choice).length,1);
 assert.equal(formatPracticeQuestionText("判断下面的说法。\n作答区：____"),"判断下面的说法。\n作答区：____");
});
test("empty parentheses and full-width lines also prevent a duplicate single answer area",()=>{
 assert.equal(formatPracticeQuestionText("选择合适的数（ ）。\n你的答案：＿＿＿＿"),"选择合适的数（ ）。");
 assert.equal(formatPracticeQuestionText("对照计算步骤填空：8+____=10。\n答题区：____"),"对照计算步骤填空：8+____=10。");
});
test("mixed response types remove only the duplicate row with a corresponding inline blank",()=>{
 const text="完成下面两题。\n（1） 8+____=10。\n（2） 说明结果为什么成立。\n作答区：\n（1） ____\n（2） ____";
 assert.equal(formatPracticeQuestionText(text),"完成下面两题。\n（1） 8+____=10。\n（2） 说明结果为什么成立。\n作答区：\n（2） ____");
 assert.equal(formatPracticeQuestionText("（1） 8+____=10。\n（2） 说明结果为什么成立。\n你的答案：____"),"（1） 8+____=10。\n（2） 说明结果为什么成立。\n你的答案：____");
});
test("calculations, explanations and drawing keep their requested working space",()=>{
 const calculation="用竖式计算，写出过程。\n（1） 12×3=____\n作答区：\n（1） ____";
 assert.equal(formatPracticeQuestionText(calculation),calculation);
 assert.ok(handwritingLayout(calculation,"数学").some(g=>g.space>=44));
 const explained="Fill in the word: ____. Explain your choice.\n作答区：____";
 assert.equal(formatPracticeQuestionText(explained),explained);
 assert.ok(handwritingLayout(explained,"英语")[0].space>=55);
 assert.ok(handwritingLayout("画一个圆。","数学")[0].space>=55);
 assert.ok(handwritingLayout("写出计算过程：18×4。","数学")[0].space>=55);
});
test("answer-area content, extra blanks, unknown labels and duplicated labels are not discarded",()=>{
 for(const tail of ["（1） 请说明理由：____", "（3） ____", "（1） ____ ____", "（1） ____\n（1） ____", "（1） ____厘米"]){
  const text="（1） 长度是____。\n作答区：\n"+tail;
  assert.equal(formatPracticeQuestionText(text),text);
 }
});


test("compact numbered answer rows are removed even without a space after their labels",()=>{
 const stem="用 has 或 have 填空。\n（1） ____ she got a bike?\n（2） ____ they got a bike?\n（3） ____ your friend got a bike?";
 for(const tail of ["（1）________ （2）________ （3）________","(1)____   (2)____   (3)____","（1）＿＿＿＿\t（2）＿＿＿＿\t（3）＿＿＿＿","（1）____\n（2）____\n（3）____"]){
  const text=stem+"\n作答区：\n"+tail;
  assert.equal(formatPracticeQuestionText(text),stem);
  assert.equal(formatPracticeQuestionText(formatPracticeQuestionText(text)),stem);
  assert.equal(blanks(text).length,3);
  assert.ok(handwritingLayout(text,"英语").every(group=>group.space===0));
 }
});
test("compact mixed answer rows preserve the unmatched question and any substantive requirements",()=>{
 const stem="完成下面两题。\n（1） 6+____=9。\n（2） 说明理由。";
 assert.equal(formatPracticeQuestionText(stem+"\n作答区：\n（1）____ （2）____"),stem+"\n作答区：\n（2）____");
 const substantive=stem+"\n作答区：\n（1）____ （2）请写出理由：____";
 assert.equal(formatPracticeQuestionText(substantive),substantive);
 const unknown="（1） 6+____=9。\n作答区：\n（3）____ （4）____";
 assert.equal(formatPracticeQuestionText(unknown),unknown);
});
