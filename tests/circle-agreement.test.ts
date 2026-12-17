import assert from "node:assert/strict";
import test from "node:test";
import {circleDrawingAgreement} from "../src/domain/circle-agreement";
import {GradingQuestionSchema,GradingVerificationSchema,reconcileQuestion,type GradedQuestion,type GradingReading} from "../src/domain/grading";
import {reconcileFocusedQuestion} from "../src/domain/grading-verification";
import {settleReviewedQuestion} from "../src/domain/grading-decision";
const stem="以P为圆心，PQ为半径画一个圆。";
const first=GradingQuestionSchema.parse({kind:"objective",label:"作图第1题",question:stem,studentAnswer:"以P为圆心画出过Q点的圆，PQ为半径",expectedAnswer:"以P为圆心、PQ长为半径的圆（圆过Q点）",verdict:"correct",confidence:"high",explanation:"正确",knowledgePoints:["画圆"],cause:"原因待确认",causeExplanation:"",nextStep:"",evidence:[{fileId:"synthetic",page:1,excerpt:"模拟圆"}]});
const blind={...first,questionId:"q",studentAnswer:"以P为圆心、过Q点的圆已画出",expectedAnswer:"以P为圆心、PQ为半径画圆",confidence:"medium" as const};
const cross={...blind,studentAnswer:"已画圆，圆心为P，圆周经过Q点。",confidence:"high" as const};
const question:GradedQuestion={...first,id:"q",verdict:"uncertain",verification:"uncertain"};
const readings:GradingReading[]=[{...first,stage:"inspection"},{...blind,stage:"verification"},{...cross,stage:"crossModel"}];
test("single circle compares the mathematical conditions instead of OCR descriptions",()=>{
 assert.equal(circleDrawingAgreement(stem,first,blind),true);assert.equal(circleDrawingAgreement(stem,blind,cross),true);
 assert.equal(circleDrawingAgreement(stem,first,{...cross,studentAnswer:"以P为圆心，QP作为半径画了一个圆"}),true);
 assert.equal(circleDrawingAgreement(stem,first,{...cross,studentAnswer:"圆心在P点，Q点位于圆周上"}),true);
 const result=reconcileQuestion("q",first,blind);assert.equal(result.verdict,"correct");assert.equal(result.drawingAgreement,true);
 assert.equal(reconcileFocusedQuestion({...first,id:"q"},blind,cross,"数学").verdict,"correct");
 assert.equal(settleReviewedQuestion(question,readings).verdict,"correct");
 assert.equal(settleReviewedQuestion({...question,familyReview:{correction:"",evidence:"家长另有核对"}},readings).verdict,"uncertain");
});
test("other point names and optional punctuation use the same rule",()=>{
 for(const [center,through] of [["C","D"],["O","B"]]){
  const change=(s:string)=>s.replace(/P/g,center).replace(/Q/g,through);
  assert.equal(circleDrawingAgreement(change(stem),{...first,studentAnswer:change(first.studentAnswer),expectedAnswer:change(first.expectedAnswer)},{...cross,studentAnswer:change(cross.studentAnswer),expectedAnswer:change(cross.expectedAnswer)}),true);
 }
});
test("different or missing circle constraints, negation and additional requirements stay unresolved",()=>{
 for(const studentAnswer of ["以R为圆心，圆周经过Q点","以P为圆心，圆经过R点","以P为圆心，PR为半径画圆","以P为圆心已画圆","已画圆，圆周经过Q点","以P为圆心但圆不经过Q点","以P为圆心，圆大概经过Q点","以P为圆心，PQ为直径画圆","以P为圆心，PQ为半径画半圆","以P为圆心，PQ为半径画两个圆","以P为圆心，PQ为半径画圆，但不闭合","以P为圆心，PQ为半径画圆且半径为3cm"]){
  const changed={...cross,studentAnswer};assert.equal(circleDrawingAgreement(stem,first,changed),false,studentAnswer);assert.equal(settleReviewedQuestion(question,[readings[0],{...changed,stage:"crossModel"}]).verdict,"uncertain");
 }
 assert.equal(circleDrawingAgreement(stem,first,{...cross,expectedAnswer:"以P为圆心，PR为半径画圆"}),false);
 for(const otherStem of [stem+"并标注圆心和半径",stem.replace("一个圆","两个圆"),"以P为圆心，半径2cm画圆。","以O为圆心，OA为半径画圆。"]){assert.equal(circleDrawingAgreement(otherStem,first,cross),false);}
 assert.equal(circleDrawingAgreement(stem,first,{...cross,studentAnswer:cross.studentAnswer.replace("P","0")}),false);
});
test("only independent, sufficiently clear positive rounds can settle a circle",()=>{
 assert.equal(circleDrawingAgreement(stem,first),false);
 assert.equal(circleDrawingAgreement(stem,{...first,confidence:"medium"},blind),false);
 for(const changed of [{...cross,verdict:"wrong" as const},{...cross,verdict:"uncertain" as const},{...cross,confidence:"low" as const}])assert.equal(circleDrawingAgreement(stem,first,changed),false);
 assert.equal(settleReviewedQuestion(question,[readings[0],readings[0]]).verdict,"uncertain");
 assert.equal(settleReviewedQuestion({...question,columnLocationUnconfirmed:true},readings).verdict,"uncertain");
 assert.equal(settleReviewedQuestion(question,[...readings,{...cross,stage:"focusOne",studentAnswer:"以R为圆心，圆周经过Q点"}]).verdict,"uncertain");
});

test("identical correct labels and references cannot override conflicting geometry",()=>{
 for(const studentAnswer of ["以R为圆心，圆经过Q点","以P为圆心，圆经过R点","以P为圆心，PR为半径画圆","以P为圆心，圆大概经过Q点","已画圆"]){
  assert.equal(reconcileQuestion("q",first,{...cross,studentAnswer,expectedAnswer:first.expectedAnswer}).verdict,"uncertain",studentAnswer);
  const falsePair={...cross,studentAnswer,expectedAnswer:studentAnswer};
  assert.equal(settleReviewedQuestion(question,[{...falsePair,stage:"focusOne"},{...falsePair,stage:"focusTwo"}]).verdict,"uncertain",studentAnswer);
 }
});

import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {HomeworkStore} from "../src/server/homework/store";
import {HomeworkGrader} from "../src/server/homework/grader";
function fixture(){
 const directory=mkdtempSync(join(tmpdir(),"xiaobu-circle-")),store=new HomeworkStore(directory,Date.now,null,false,true),date="2026-12-07";
 const u=store.begin({date,kind:"homework",files:[{name:"synthetic.png",size:1,sha256:"a".repeat(64)}]});const file=u.files[0].id,page=file+"-p1";store.stored(file,"image/png");store.setPages(file,[{id:page,file_id:file,number:1}]);store.finalize(u.id);
 store.recognized(store.claim()!,{pages:[{fileId:page,readable:true,subject:"数学",book:"模拟画圆",printedPage:"1",content:"模拟几何图",uncertainties:[]}]},["数学"],false,0,"Synthetic fixture");store.db.exec("UPDATE jobs SET status='done'");store.transaction(()=>store.grading.queueDay(date,null));
 return {store,date,page,close(){store.close();rmSync(directory,{recursive:true,force:true});}};
}
test("fresh grading settles wording differences before paid cross-model routing",async()=>{
 const f=fixture();let calls=0,crossCalls=0;
 const policy={policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false,async review(){crossCalls++;throw Error("Equivalent geometry should not need a paid review");}};
 const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){calls++;const q={...first,evidence:[{fileId:f.page,page:1,excerpt:"模拟圆"}]};if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[q]});const id=(metadata as {questions:{questionId:string}[]}).questions[0].questionId;return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...blind,questionId:id}]});}}),{images:()=>[]},undefined,policy as never);
 try{await grader.tick();const batch=f.store.grading.results(f.date).batches[0];assert.equal(batch.result!.questions[0].verdict,"correct");assert.equal(batch.readings![batch.result!.questions[0].id].length,2);assert.equal(calls,2);assert.equal(crossCalls,0);assert.equal(f.store.grading.summary(f.date).uncertain,0);}finally{f.close();}
});
test("cross-model reconciliation accepts matching mathematical facts when primary verdict differs",async()=>{
 const f=fixture();let crossCalls=0;
 const policy={policy:{dailyQuestions:3,monthlyUsd:3},recoveredGradingRound:()=>false,async review(...args:unknown[]){crossCalls++;return {key:"synthetic-review",check:GradingVerificationSchema.shape.checks.element.parse({...cross,questionId:args[5]})};},outcome(){}};
 const grader=new HomeworkGrader(f.store,()=>({async run(task,schema,metadata){const q={...first,verdict:"wrong",evidence:[{fileId:f.page,page:1,excerpt:"模拟圆"}]};if(task==="grade_homework")return schema.parse({scopeComplete:true,note:"",questions:[q]});const id=(metadata as {questions:{questionId:string}[]}).questions[0].questionId;return schema.parse({scopeComplete:true,omittedLabels:[],checks:[{...blind,questionId:id}]});}}),{images:()=>[]},undefined,policy as never);
 try{await grader.tick();assert.equal(f.store.grading.results(f.date).batches[0].result!.questions[0].verdict,"correct");assert.equal(crossCalls,1);}finally{f.close();}
});
test("historic repair is selective, audited, idempotent and preserves parent operations",()=>{
 const f=fixture();try{
  const run=f.store.grading.claim()!,id=createHash("sha256").update(run.id+":"+first.label).digest("hex"),q={...question,id,evidence:[{fileId:f.page,page:1,excerpt:"模拟圆"}]};
  const adjacent={...q,id:"other",label:"第2题",verdict:"wrong" as const,verification:"agreed" as const};f.store.grading.save(run,{version:"grading-v2",scopeComplete:true,note:"",questions:[q,adjacent]});
  const cache=(key:string,result:unknown)=>f.store.db.prepare("INSERT INTO analysis_cache(key,result) VALUES(?,?)").run(key,JSON.stringify(result));
  cache(`grade-first:grading-v2:${run.id}`,{scopeComplete:true,note:"",questions:[first]});cache(`grade-verify-blind-v2:grading-v2:${run.id}`,{scopeComplete:true,omittedLabels:[],checks:[{...blind,questionId:id}]});cache(`grade-cross:grading-v2:${run.id}`,[{...cross,questionId:id}]);
  const get=()=>f.store.grading.results(f.date).batches[0];const before=get(),raw=f.store.db.prepare("SELECT * FROM analysis_cache ORDER BY key").all();
  const p=f.store.grading.proposeReadingReview(run.id,id,before.reviewVersions![id],"verification");assert.throws(()=>f.store.grading.repairCircleQuestions(run.id,[id]));f.store.db.prepare("DELETE FROM grading_previews WHERE id=?").run(p.id);
  assert.deepEqual(f.store.grading.repairCircleQuestions(run.id,[id]),[id]);assert.deepEqual(f.store.grading.repairCircleQuestions(run.id,[id]),[]);assert.equal(get().result!.questions[0].verdict,"correct");assert.deepEqual(get().result!.questions[1],adjacent);assert.deepEqual(get().readings,before.readings);assert.deepEqual(f.store.db.prepare("SELECT * FROM analysis_cache ORDER BY key").all(),raw);assert.equal(f.store.db.prepare("SELECT COUNT(*) n FROM grading_reviews").get()?.n,1);assert.equal(f.store.completions.revision(f.date),1);
  const chosen=f.store.grading.proposeReadingReview(run.id,id,get().reviewVersions![id],"inspection");f.store.grading.confirmReview(chosen.id,"parent");assert.equal(get().result!.questions[0].drawingAgreement,undefined);assert.throws(()=>f.store.grading.repairCircleQuestions(run.id,[id]));
 }finally{f.close();}
});

test("a numeric radius compares the same length, including unit spelling and annotations",()=>{
 const stem="以P为圆心，画一个半径为3 cm的圆。";
 const a={...first,studentAnswer:"画出以P为圆心、半径3 cm的圆，并标有“3cm r”",expectedAnswer:"以P为圆心、半径3 cm的圆"};
 const b={...blind,studentAnswer:"以P为圆心、半径标为30毫米的圆已画出",expectedAnswer:"以P为圆心，画一个半径为3cm的圆。"};
 const c={...cross,studentAnswer:"以P为圆心画了一个圆，连接圆心与圆周并标注半径3cm。",expectedAnswer:b.expectedAnswer};
 assert.equal(circleDrawingAgreement(stem,a,b,c),true);assert.equal(reconcileQuestion("q",{...first,...a,question:stem},b).verdict,"correct");
 for(const studentAnswer of [b.studentAnswer.replace("30毫米","30厘米"),a.studentAnswer.replace("3cm r","4cm r"),b.studentAnswer.replace("半径","直径"),b.studentAnswer.replace("P","R"),b.studentAnswer.replace("半径标为30毫米","半径大概30毫米")])assert.equal(circleDrawingAgreement(stem,a,{...b,studentAnswer}),false,studentAnswer);
 assert.equal(circleDrawingAgreement(stem,a,{...b,expectedAnswer:b.expectedAnswer.replace("3cm","3mm")}),false);
 const decimalStem="以P为圆心，画一个半径为2.5厘米的圆。";assert.equal(circleDrawingAgreement(decimalStem,{...a,studentAnswer:"以P为圆心，半径为25毫米的圆",expectedAnswer:"以P为圆心，半径2.5cm的圆"},{...b,studentAnswer:"以P为圆心，半径0.025m的圆",expectedAnswer:"以P为圆心，半径25mm的圆"}),true);
 assert.equal(circleDrawingAgreement("以P为圆心，画一个半径为0cm的圆。",a,b),false);
});
