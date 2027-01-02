import test from "node:test";
import assert from "node:assert/strict";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {AI_INSTRUCTIONS} from "../src/domain/ai-contracts";
import {sharedCorrections,listCorrection} from "../src/domain/shared-correction";
import {PracticeResult} from "../src/components/practice-results";
import type {PracticePart} from "../src/domain/practice";

function part(blank:number,studentAnswer:string,expectedAnswer:string,explanation=""):PracticePart{
  return {blank,sub:0,studentAnswer,expectedAnswer,explanation,confidence:"high",evidenceIds:["page"],verdict:"wrong"};
}
const stem="用加法结合律，不改变加数顺序：（18＋42）＋7＝18＋（____＋____）。";
const pair=[part(1,"7","42","第一个数不对"),part(2,"42","7","第二个数不对")];

test("a single correction under the second subquestion preserves each result and the mask",()=>{
  const parts=[{...part(1,"6","6"),verdict:"correct" as const,sub:1},...pair.map(p=>({...p,sub:2}))];
  const render=(visible:boolean)=>renderToStaticMarkup(createElement(PracticeResult,{
    question:"按要求填空。\n（1）3×2＝____。\n（2）"+stem,
    answer:{...pair[0],questionId:"q",parts:[...parts].reverse(),explanation:"整题记录"},number:1,visible
  }));
  const html=render(true);
  assert.equal(html.match(/class="shared-correction"/g)?.length,1);
  assert.equal(html.match(/× 错误/g)?.length,2);
  assert.equal(html.match(/应填/g)?.length,2);
  assert.match(html,/✓ 正确.*第1、2空一起看.*得数也一样.*交换律.*18\+（42\+7）/s);
  assert.doesNotMatch(html,/第一个数不对|第二个数不对/);
  assert.doesNotMatch(render(false),/一起看|应填|交换律|整题记录/);
});

test("only the verified expression licenses a claim about equivalent results",()=>{
  assert.match(listCorrection(stem.replaceAll("＋","×").replace("加法","乘法"),"7，42","42，7")!.text,/18×（42×7）/);
  assert.doesNotMatch(listCorrection("23－____＋____","7，42","42，7")!.text,/得数|交换律/);
  assert.equal(listCorrection("任选两个填入____、____","乙，甲","甲，乙"),undefined);
  assert.equal(listCorrection("（1）____（2）____","乙，甲","甲，乙"),undefined);
  assert.equal(listCorrection(stem,"7，42","42"),undefined);
  assert.deepEqual(sharedCorrections("按顺序填",["b","a","d","c"].map((x,i)=>part(i+1,x,"abcd"[i]))).map(n=>n.blanks),[[1,2],[3,4]]);
});

test("one shared language rule, an unrelated error, uncertain reads and distinct positions",()=>{
  const reason="昨天发生的事要用过去式，两个动词都要加 ed。";
  const parts=[part(1,"jump","jumped",reason),part(2,"play","played",reason),part(3,"are","is","主语是单数。")];
  assert.deepEqual(sharedCorrections("补全短文",parts),[{blanks:[1,2],text:reason}]);
  for(const change of [{sub:2},{blank:1},{verdict:"uncertain" as const},{confidence:"low" as const},{verdict:"blank" as const},{explanation:"主语要变为第三人称。"}])
    assert.deepEqual(sharedCorrections("补全短文",[parts[0],{...parts[1],...change}]),[]);
  for(const task of ["grade_practice","grade_homework","verify_homework_grading","read_marked_exam","explain_exam_reading"] as const)
    assert.match(AI_INSTRUCTIONS[task],/同一小题.*合并讲一次/);
});
