import test from "node:test";
import {strict as assert} from "node:assert";
import {emptyRetestStats,rotatePracticeSources,type PracticeCandidate} from "../src/domain/practice";

test("the highest weight gets more review but cannot monopolize consecutive sheets or a rolling five",()=>{
 for(let size=1;size<=26;size++){
  const pool:PracticeCandidate[]=Array.from({length:size},(_,i)=>({id:"m"+i,subject:"数学",scope:"curricular",origin:"homework",title:"模拟",question:"加法",answer:"2",knowledgePoints:["加法"],occurrences:1,lastDate:"2026-12-01",stats:emptyRetestStats(),weight:i?3:12}));
  const history:Set<string>[]=[];
  for(let i=0;i<65;i++){
   const picked=rotatePracticeSources(pool,history.slice(0,16));
   const ids=new Set(picked.map(x=>x.id));
   assert.ok(ids.size>=1&&ids.size<=4);
   for(const id of ids){
    if(size>1)assert.ok(!history[0]?.has(id),"consecutive "+size);
    if(size>=3)assert.ok(history.slice(0,4).filter(set=>set.has(id)).length<2,"cap "+size);
   }
   history.unshift(ids);
  }
  if(size===16){
   const count=history.filter(set=>set.has("m0")).length;
   assert.ok(count>65*4/size&&count<=26);
   assert.equal(new Set(history.flatMap(x=>[...x])).size,size);
  }
 }
});

import {hasSlipEvidence,practicePriority} from "../src/domain/practice";
test("weak evidence, repeated errors and failed retests never receive a slip discount",()=>{
 assert.equal(hasSlipEvidence({teacherMark:"漏写了单位",confident:true}),true);
 assert.equal(hasSlipEvidence({teacherMark:"漏写了单位",confident:false}),false);
 assert.equal(hasSlipEvidence({cause:"概念理解",explanation:"抄错数"}),false);
 const stats=emptyRetestStats(),c={stats,slipHint:true,occurrences:1};
 assert.equal(practicePriority(4,c),3.6);
 assert.equal(practicePriority(4,{...c,occurrences:2}),4);
 assert.equal(practicePriority(4,{...c,stats:{...stats,wrong:1}},["马虎"]),4);
 assert.equal(practicePriority(4,c,["书写或单位"]),4);
});
