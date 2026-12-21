import assert from "node:assert/strict";
import test from "node:test";
import {paperKey, paperMarks} from "../src/domain/practice-mark-layout";

const point = {photo:"page",x:255,y:390};
test("an unclear answer never hides a later verdict, even without coordinates",()=>{
  const rows=paperMarks([
    {questionId:"a",verdict:"uncertain",mark:null},
    {questionId:"b",verdict:"wrong",parts:[
      {sub:1,blank:2,verdict:"wrong",mark:point},
      {sub:1,blank:1,verdict:"correct",mark:{...point,x:258}},
      {sub:2,blank:1,verdict:"blank",mark:{...point,photo:"page2"}},
    ]},
    {questionId:"c",verdict:"correct",mark:{...point,y:780}}
  ]);
  assert.deepEqual(rows.map(r=>r.mark?.photo),[undefined,undefined,undefined,"page2","page"]);
  assert.equal(rows[2].label,"第2题（1）第2空");
  const key=paperKey(rows);
  assert.deepEqual(key.text.filter(t=>t.verdict).map(t=>t.value),["?","✓","×","○","✓"]);
  assert.equal(key.text.filter(t=>t.value==="第2题").length,1);
});
test("a long all-unlocated sheet retains every blank inside the exported key",()=>{
  const parts=Array.from({length:64},(_,i)=>({sub:i+1,blank:1,mark:null,verdict:"uncertain" as const}));
  const rows=paperMarks([{questionId:"q",verdict:"uncertain",parts}]);
  const key=paperKey(rows);
  assert.equal(key.text.filter(t=>t.verdict).length,64);
  assert.ok(key.text.every(t=>t.x>=0&&t.x+18<=key.width&&t.y+12<=key.height));
});
