import {strict as assert} from "node:assert";
import test from "node:test";
import type {MistakeView} from "../src/domain/grading";
import {buildReviewBooks,changedSpan} from "../src/domain/mistake-review";

function item(subject:string,point:string,stem="模拟原题"):MistakeView{
 return {id:point,date:"2026-12-10",lastDate:"2026-12-10",pageId:"mock-page",title:"模拟",subject,origin:"homework",occurrences:1,
  question:{id:"mock-question",label:"第1题",question:stem,knowledgePoints:[point],studentAnswer:"原答",expectedAnswer:"答案",kind:"objective",verdict:"wrong",confidence:"high",explanation:"讲解",cause:"原因待确认",causeExplanation:"",nextStep:"",evidence:[],verification:"agreed",sourcePartLabels:[]}};
}

test("review books separate writing, phonetics, spelling, grammar and specific math concepts",()=>{
 for(const [subject,point,stem,topic] of [
  ["语文","拼音","看拼音写词语","错别字"],["语文","字音辨析","给生字注音","字音与拼音"],["语文","字形辨析","","错别字"],
  ["语文","概括段意","","阅读理解"],["英语","音标","根据音标写出单词","单词与拼写"],["英语","单词形式","用括号中单词的适当形式填空","语法与句型"],
  ["英语","一般现在时","用 Do 或 Does 填空","Do 和 Does"],["英语","be 动词主谓一致","","be 动词"],
  ["英语","动词第三人称单数","","第三人称单数"],["英语","现在进行时","","现在进行时"],
  ["数学","几何","锐角和钝角的分类","角的认识"],["数学","单位换算","","单位换算"],["数学","平均数","","平均数"],
  ["英语","待分类","无法归类的题","其他错题"]
 ]){
   const [book]=buildReviewBooks([item(subject,point,stem)]);
   assert.equal(book.topic,topic,point);
   assert.ok(book.lesson[0]);if(topic!=="其他错题")assert.ok(book.lesson[1]);
 }
});

test("only confirmed original mistakes, one entry per ID, family tags override automatic ones",()=>{
 const q=item("语文","形近字","看拼音写词语");
 q.manualTags={knowledge:["阅读理解"]};
 const exam=item("数学","四则运算");exam.origin="exam";
 const practice=item("数学","计算题");practice.origin="practice";
 const pending=item("语文","词语");pending.question.verdict="uncertain";
 const books=buildReviewBooks([q,q,exam,practice,pending,item("语文","签名","请家长签名")]);
 assert.deepEqual(books.map(b=>[b.topic,b.items.length]),[["阅读理解",1],["四则运算与运算律",1]]);
 assert.equal(q.question.verdict,"wrong");
});

test("show short differing spans without changing the answer",()=>{
 assert.deepEqual(changedSpan("辨别","辩别"),["","辨","别"]);
 assert.deepEqual(changedSpan("school","scool"),["sc","h","ool"]);
 assert.deepEqual(changedSpan("I have a book.","I has a book."),["I have a book.","",""]);
});
