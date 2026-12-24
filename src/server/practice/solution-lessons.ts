import {createHash} from "node:crypto";
import {z} from "zod";
import type {GradingResult,GradedQuestion} from "../../domain/grading";
import type {Observation} from "../../domain/assessment";
import type {PracticeGrade} from "../../domain/practice";
import {methodLines,usableMethod,type LessonResult} from "../../domain/solution-lesson";
import {isSignatureRecord} from "../../domain/grading-signature";
import {gradingDisplayQuestion} from "../../domain/grading-display";
import {HomeworkExecution} from "../homework/execution";
import {HomeworkError} from "../homework/store";
import type {StructuredAI} from "../ai/provider";
import type {PracticeStore} from "./store";
import {paperContent} from "./paper-content";

const id=z.string().min(1).max(160);
const target=z.discriminatedUnion("source",[
  z.object({source:z.literal("homework"),id,runId:id}).strict(),
  z.object({source:z.literal("mistake"),id}).strict(),
  z.object({source:z.literal("exam"),id}).strict(),
  z.object({source:z.literal("practice"),id,sheet:z.string().uuid()}).strict()
]);
const response=z.object({
  status:z.enum(["ready","missing"]),
  steps:z.array(z.string().trim().min(2).max(420)).max(6),
  missing:z.enum(["","原文","图表","完整题干","可核实的条件"])
});
type Material={subject:string;question:string;answer:string;method?:string};
function unavailable():never{throw new HomeworkError(404,"这道错题已更新，请重新打开。");}

// The browser can request an existing wrong question only. Never accept user
// prompts, copy photos, or write the generated teaching aid into grading evidence.
export class SolutionLessons {
  private execution?:HomeworkExecution;
  constructor(private store:PracticeStore,ai?:()=>StructuredAI){
    if(ai)this.execution=new HomeworkExecution(store.homework,ai);
  }

  private material(t:z.infer<typeof target>,withKey:boolean):Material {
    const db=this.store.db;
    if(t.source==="practice"){
      const row=this.store.row(t.sheet);
      this.store.requireActive(row);
      if(row.status!=="graded"||!row.result||!row.paper)return unavailable();
      const reading=(JSON.parse(row.result) as PracticeGrade).answers.find(a=>a.questionId===t.id);
      if(!reading || (reading.verdict!=="wrong"&&!reading.parts?.some(p=>p.verdict==="wrong")))return unavailable();
      const item=paperContent(row,true).questions.find(q=>q.id===t.id);
      if(!item)return unavailable();
      // A child may only receive a solution for an already disclosed, graded answer.
      if(!withKey && (reading.verdict!=="wrong"||!reading.expectedAnswer.trim()||
        reading.expectedAnswer.trim()!==item.answer.trim()||reading.parts?.some(p=>p.verdict==="uncertain"||p.verdict==="blank")))return unavailable();
      return {subject:row.subject,question:item.question,answer:item.answer,method:item.explanation};
    }
    if(t.source==="exam"||t.source==="mistake"){
      const row=db.prepare(`SELECT q.payload,e.metadata FROM exam_questions q JOIN exam_pages p ON q.page_id=p.id
        JOIN active_exams e ON e.id=p.exam_id WHERE q.id=? AND q.verdict='wrong'`).get(t.id);
      if(row){
        const q=JSON.parse(String(row.payload)) as Observation;
        if(q.verdict!=="wrong")return unavailable();
        return {subject:JSON.parse(String(row.metadata)).subject||"",question:q.question,answer:q.expectedAnswer};
      }
      if(t.source==="exam")return unavailable();
    }
    let subject:string,q:GradedQuestion|undefined;
    if(t.source==="homework"){
      const row=db.prepare("SELECT source,result FROM grading_runs WHERE id=? AND active=1 AND status='done'").get(t.runId);
      if(!row?.result)return unavailable();
      subject=JSON.parse(String(row.source)).subject;
      q=(JSON.parse(String(row.result)) as GradingResult).questions.find(x=>x.id===t.id);
    }else{
      const row=db.prepare("SELECT subject,payload FROM grading_mistakes WHERE id=? AND status='verified'").get(t.id);
      if(!row)return unavailable();
      q=JSON.parse(String(row.payload));subject=String(row.subject);
    }
    if(!q||isSignatureRecord(q)||q.verification!=="agreed"||q.verdict!=="wrong")return unavailable();
    const clean=gradingDisplayQuestion(q);
    return {subject,question:clean.question,answer:clean.expectedAnswer,method:q.familyReview?undefined:clean.solutionSteps};
  }

  async get(input:unknown,withKey:boolean):Promise<LessonResult>{
    const t=target.parse(input);
    const {subject,question,answer,method}=this.material(t,withKey);
    const known=usableMethod(method,answer);
    if(known)return {steps:methodLines(known)};
    if(!question.trim())return {missing:"完整题干"};
    const execution=this.execution;
    if(!execution)throw new HomeworkError(503,"暂时无法补充讲解。");
    const data={subject,question,answer};
    const key="wrong-lesson:v1:"+createHash("sha256").update(JSON.stringify(data)).digest("hex");
    return execution.cached(key,async()=>{
      const ai=execution.forJob(undefined,undefined,{date:this.store.today(),title:"错题解题思路",runId:key});
      const result=await ai.run("explain_mistake",response,data);
      if(result.status==="missing")return {missing:result.missing||"可核实的条件"};
      const steps=result.steps.map(s=>s.replace(/^\d+[、.]\s+/u,""));
      if(steps.length<2||new Set(steps).size!==steps.length||!steps.some(s=>usableMethod(s,answer))||
        steps.some(s=>!s||/(?:[a-f0-9]{64}|https?:\/\/)/iu.test(s)))
        throw new HomeworkError(502,"讲解步骤不完整，请重试。");
      return {steps};
    });
  }
}
