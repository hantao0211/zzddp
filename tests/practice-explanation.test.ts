import {test} from "node:test";
import assert from "node:assert/strict";
import {practiceExplanation} from "../src/domain/practice-explanation";
import {paperContent} from "../src/server/practice/paper-content";
import type {PracticeRow} from "../src/server/practice/store";

const key="ab09".repeat(16);
const uuid="12345678-abcd-4321-9876-123456789abc";
test("legacy source references are separate from the explanation, including in answer documents",()=>{
  const question={id:"q",sourceMistakeIds:[key],answer:"3",explanation:"来源错题\n"+key+"考查分数单位。7−4＝3。"};
  const row={paper:JSON.stringify({questions:[question]})} as PracticeRow;
  const clean=paperContent(row,true).questions[0];
  assert.equal(clean.explanation,"原题考查分数单位。7−4＝3。");
  assert.deepEqual(clean.sourceMistakeIds,[key]);
  assert.deepEqual(JSON.parse(row.paper!).questions[0],question);
  row.result=JSON.stringify({answers:[{questionId:"q",expectedAnswer:"4",explanation:"家长核对：按更正后的题干。"}]});
  assert.equal(paperContent(row,true).questions[0].explanation,"家长核对：按更正后的题干。");
});
test("clean lists, unknown old identifiers and standalone source lines without eating normal text",()=>{
  assert.equal(practiceExplanation("来源错题："+key+"、"+uuid+"。先通分。"),"先通分。");
  assert.equal(practiceExplanation("来源错题（"+uuid+"）"),"");
  assert.equal(practiceExplanation("错题来源："+key+"\n先求 1/7。"),"先求 1/7。");
  assert.equal(practiceExplanation("来源错题 exam:12345678901234 考查单位。",["exam:12345678901234"]),"原题考查单位。");
  for(const text of ["来源错题考查分数。","甲、乙的编号分别是 A、B。","  36×8＝288\n下一步再减。",""]){
    assert.equal(practiceExplanation(text,["A","B"]),text);
  }
});
