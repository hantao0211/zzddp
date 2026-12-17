import test from "node:test";
import assert from "node:assert/strict";
import {dictationPagePairs} from "../src/domain/dictation-pages";
import {sameChoice} from "../src/domain/grading-decision";
import {operatorConflict} from "../src/server/practice/exam-local-reading";
import {gradedAssignmentQuestions, isMemoTrackingPart} from "../src/domain/memo-assignment";

test("cross-assignment word lists require matching subject and ordered vocabulary, including repeated numbering",()=>{
  const task={subject:"英语",title:"课外默写",evidence:[{fileId:"one"},{fileId:"two"}]};
  const page=(fileId:string,content:string,dictationRole:"answers"|"wordList")=>({fileId,subject:"英语",content,dictationRole});
  const ref=page("ref","apple peach plum pear rain snow wind cloud","wordList");
  const answers=[page("one","1 apple 2 peach 3 plum 4 pear","answers"),page("two","1 rain 2 snow 3 wind 4 cloud","answers")];
  const pages=[...answers,ref,page("other","pear plum peach apple cloud wind snow rain","wordList"),{...ref,fileId:"other-subject",subject:"语文"}];
  assert.deepEqual([...dictationPagePairs(task,pages).values()].map(s=>[...s]),[["ref"],["ref"]]);
  assert.equal(dictationPagePairs(task,[...pages,{...ref,fileId:"duplicate"}]).size,0);
});

test("Chinese dictation connects a matching printed list and a supported adjoining textbook page",()=>{
  const task={subject:"语文",title:"家默",evidence:[{fileId:"answer"}]};
  const pages=[{fileId:"answer",subject:"语文",content:"学生手写词语默写：1春光、2风景、3星光、4太阳、5山川、6河流。"},
    {fileId:"first",subject:"语文",printedPage:"85",content:"教材印刷词语：春光、风景、星光、太阳。"},
    {fileId:"adjacent",subject:"语文",printedPage:"84",content:"教材词例：山川、河流。"},
    {fileId:"distant",subject:"语文",printedPage:"75",content:"教材词例：山川、河流。"}];
  assert.deepEqual([...dictationPagePairs(task,pages).get("answer")!],["first","adjacent"]);
});

test("choice labels, printed operators and progress annotations retain their distinct meanings",()=>{
  assert.ok(sameChoice("单项选择第2题","B","B（thoughts）"));
  assert.ok(!sameChoice("翻译","B","B（thoughts）"));
  assert.ok(!sameChoice("选择","B（night）","B（day）"));
  assert.ok(operatorConflict("○×5=120，○+□=60","○÷□=5，○+□=60"));
  assert.ok(!operatorConflict("○ × 5=120","○*5=120"));
  assert.ok(isMemoTrackingPart("页边备注 -6，已讲已订","练第30页；-6，已讲已订"));
});

test("old inspection cards exclude checklist progress and preserve worksheet annotations",()=>{
  const cards=[{label:"第一题"},{label:"完成标注"}];
  assert.deepEqual(gradedAssignmentQuestions(cards,["生字练习；右侧标注“已完成”，并勾选完成。"]),cards.slice(0,1));
  assert.deepEqual(gradedAssignmentQuestions(cards,["在示意图中完成标注；右侧标注“已完成”，并勾选完成。"]),cards);
  assert.deepEqual(gradedAssignmentQuestions(cards,["在正确选项后打勾。"]),cards);
});
