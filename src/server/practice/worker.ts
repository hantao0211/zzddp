import {HomeworkError} from "../homework/store";
import {RoomTrials,type TrialImage} from "./room-trial";
import {generatePractice,practiceFailure} from "./generation";
import {formatPracticeQuestionText} from "../../domain/practice-question-text";
import { record, failureCode } from "../diagnostics/events";
import {CurriculumWorker} from "./curriculum-worker";
import {CurriculumStore} from "./materials";
import {PracticeGradeSchema,type PracticePaper,type PracticeGrade,type PracticeAnswer} from "../../domain/practice";
import {equivalentAnswer} from "../../domain/grading";
import {AIServiceError,type StructuredAI} from "../ai/provider";
import {HomeworkExecution} from "../homework/execution";
import {PracticeStore,type PracticeRow} from "./store";
const normalize=(v:string)=>v.normalize("NFKC").toLowerCase().replace(/[\s，,。.;；：:]/g,"");
const same=(a:string,b:string)=>normalize(a)===normalize(b)||equivalentAnswer(a,b);
export function agreeOnMark(a:PracticeGrade["answers"][number],b:PracticeGrade["answers"][number]){
 const x=a.mark,y=b.mark;
 if(!x||!y||x.photo!==y.photo||!a.evidenceIds.includes(x.photo)||!b.evidenceIds.includes(x.photo)||
    Math.abs(x.x-y.x)>35||Math.abs(x.y-y.y)>20)return null;
 return {photo:x.photo,x:(x.x+y.x)/2,y:(x.y+y.y)/2};
}
export function reconcilePractice(paper:PracticePaper,one:PracticeGrade,two:PracticeGrade):PracticeGrade{return{scopeComplete:one.scopeComplete&&two.scopeComplete,note:[...new Set([one.note,two.note].filter(Boolean))].join("；"),answers:paper.questions.map(q=>{const a=one.answers.find(a=>a.questionId===q.id)!,b=two.answers.find(a=>a.questionId===q.id)!;const consistent=a.verdict==="correct"?same(a.studentAnswer,q.answer):a.verdict==="wrong"?!same(a.studentAnswer,q.answer):a.verdict==="blank"?!a.studentAnswer.trim():false;const agreed=consistent&&a.confidence==="high"&&b.confidence==="high"&&a.verdict===b.verdict&&same(a.studentAnswer,b.studentAnswer)&&same(a.expectedAnswer,q.answer)&&same(b.expectedAnswer,q.answer)&&(["wrong","blank"].includes(a.verdict)||a.verdict==="correct"&&same(a.studentAnswer,q.answer));const mark=agreeOnMark(a,b);return agreed?{...b,mark,evidenceIds:[...new Set([...a.evidenceIds,...b.evidenceIds])]}:{...a,mark,verdict:"uncertain" as const,confidence:"low" as const,explanation:"两次识别或解答尚未一致，先保留为待确认，可补拍或请家长核对。"};})};}
export class PracticeWorker{
 private running=false;private timer?:ReturnType<typeof setInterval>;private stopped=false;private execution:HomeworkExecution;private curriculum:CurriculumWorker;private materials:CurriculumStore;
 constructor(private store:PracticeStore,ai:()=>StructuredAI){this.execution=new HomeworkExecution(store.homework,ai);this.materials=new CurriculumStore(store);this.curriculum=new CurriculumWorker(this.materials,ai);}
 start(){this.timer=setInterval(()=>void this.tick(),1500);this.timer.unref();void this.tick();}stop(){this.stopped=true;if(this.timer)clearInterval(this.timer);}
 async tick(){if(this.running||this.stopped)return false;this.running=true;let row:PracticeRow|undefined;try{row=this.store.claim();if(!row){
    if(this.store.db.prepare("SELECT 1 FROM analysis_queue LIMIT 1").get())this.store.analysis.sync(24);
    if(await this.store.exams.tick(this.execution)||await this.curriculum.tick())return true;
    const trials=new RoomTrials(this.store);
    return await trials.tick(async job=>{
      const ai=this.execution.forJob(undefined,()=>trials.check(job.id),{
        date:this.store.today(),title:"托班测试练习",runId:job.id+":"+job.version,attempt:1
      });
      return this.gradePhotos(job.paper,job.images,{},ai);
    });
  }const ai=this.execution.forJob(undefined,undefined,{date:row.date,title:row.subject+"课内小练习",runId:row.id,attempt:row.attempts});if(row.stage==="generation")await generatePractice(this.store,this.materials,this.execution,row,ai);else await this.grade(row,ai);record({ event: "practice.process", stage: row.stage, attempt: row.attempts });return true;}catch(e){record({ event: "practice.process", error: true, stage: row?.stage, code: failureCode(e) });if(row)this.store.fail(row,practiceFailure(row,e));return !!row;}finally{this.running=false;}}
 private async grade(row:PracticeRow,ai:ReturnType<HomeworkExecution["forJob"]>){const paper=JSON.parse(row.paper!) as PracticePaper,photos=this.store.currentPhotos(row),images=photos.map(p=>({fileId:p.id,mimeType:"image/jpeg" as const,base64:this.store.photo(p.id).bytes.toString("base64")}));
  const result=await this.gradePhotos(paper,images,JSON.parse(row.profile),ai,row);
  this.store.saveGrade(row,result);
 }
 private async gradePhotos(paper:PracticePaper,images:TrialImage[],profile:unknown,ai:ReturnType<HomeworkExecution["forJob"]>,row?:PracticeRow){
  if(!images.length)throw new HomeworkError(409,"没有对应答卷照片。");const metadata={subject:paper.subject,profile,scope:"curricular",instructions:"所有题都来自同一份打印练习。严格对应每个questionId，只判断已提供照片的实际作答；每题独立求解，参考答案不在输入中。看不清、题号对不上或缺页用uncertain。每题附mark定位印刷题号中心，photo为该页fileId，x和y分别为从左、从上占整张照片宽高的千分比（0到1000）。位置不确定请填null。不要照抄老师红勾，不以字迹或用时判断认真程度。",questions:paper.questions.map(({answer:_a,explanation:_e,...q})=>({...q,question:formatPracticeQuestionText(q.question)})),pages:images.map(i=>i.fileId)};
  const validate=(result:PracticeGrade)=>{if(result.answers.length!==paper.questions.length||new Set(result.answers.map(a=>a.questionId)).size!==paper.questions.length||result.answers.some(a=>!paper.questions.some(q=>q.id===a.questionId)||a.evidenceIds.some(id=>!images.some(p=>p.fileId===id))||a.verdict!=="uncertain"&&!a.evidenceIds.length))throw new AIServiceError("INVALID_PRACTICE_GRADING",false,"批改题目与答卷未完整对应。");};const inspect=async(pass:string)=>{const run=async()=>{const candidate=PracticeGradeSchema.parse(await ai.run("grade_practice",PracticeGradeSchema,metadata,images));validate(candidate);return candidate;};
    return row?this.execution.cached(`practice-grade-v2:${row.id}:${row.version}:${pass}`,run):run();};
  const one=await inspect("one"),two=await inspect("two");return reconcilePractice(paper,one,two);
 }
}
