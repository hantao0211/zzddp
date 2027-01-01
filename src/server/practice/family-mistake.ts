import {createHash, randomUUID} from "node:crypto";
import {z} from "zod";
import {GradedQuestionSchema} from "../../domain/grading";
import {PracticeSubjectSchema} from "../../domain/practice";
import type {PracticeStore} from "./store";

// Only for explicitly delegated maintenance. Keep these observations separate
// from photographed submissions, AI rounds and reward-bearing grading runs.
const inputSchema = GradedQuestionSchema.pick({
  label:true, question:true, studentAnswer:true, expectedAnswer:true, knowledgePoints:true,
  explanation:true, nextStep:true,
}).extend({
  subject:PracticeSubjectSchema,
  scope:z.enum(["curricular","extracurricular"]),
  solutionSteps:z.string().trim().min(1).max(1200),
}).strict();

export function recordFamilyMistake(store:PracticeStore, input:z.input<typeof inputSchema>, actor:string) {
  const {subject,scope,...question}=inputSchema.parse(input);
  if(!actor.trim() || !question.knowledgePoints.length || !question.expectedAnswer.trim())
    throw new Error("请提供登记人、知识点与参考答案。");
  const date=store.today(), time=store.time();
  const id=createHash("sha256").update(JSON.stringify(["family",date,subject,question.question.trim()])).digest("hex");
  const payload={...question,id,familySupplement:true,sourcePartLabels:[],kind:"objective",
    verdict:"wrong",cause:"原因待确认",causeExplanation:"",confidence:"high",verification:"agreed",evidence:[]};
  return store.homework.transaction(()=>{
    const existing=store.db.prepare("SELECT payload FROM grading_mistakes WHERE id=?").get(id);
    if(existing){
      if(existing.payload!==JSON.stringify(payload))throw new Error("当天已登记这道题，请先核对已有内容。");
      return id;
    }
    store.db.prepare(`INSERT INTO grading_mistakes(id,first_date,last_date,subject,title,page_id,payload,status)
      VALUES(?,?,?,?,?,'',?,'verified')`).run(id,date,date,subject,"家长补充 · "+question.label,JSON.stringify(payload));
    store.db.prepare("INSERT INTO learning_scopes(mistake_id,scope,actor,updated_at) VALUES(?,?,?,?)").run(id,scope,actor,time);
    store.db.prepare("INSERT INTO practice_audit(id,actor,action,target,created_at) VALUES(?,?,?,?,?)")
      .run(randomUUID(),actor,"family_mistake",id,time);
    return id;
  });
}
