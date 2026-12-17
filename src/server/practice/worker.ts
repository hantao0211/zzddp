import {RoomTrials,type TrialImage} from "./room-trial";
import {createHash} from "node:crypto";
import {formatPracticeQuestionText} from "../../domain/practice-question-text";
import { record, failureCode } from "../diagnostics/events";
import {CurriculumWorker} from "./curriculum-worker";
import {CurriculumStore} from "./materials";
import {PracticePaperSchema,PracticeGradeSchema,type PracticePaper,type PracticeGrade,type PracticeAnswer} from "../../domain/practice";
import {PracticeVerificationSchema} from "../../domain/ai-contracts";
import {equivalentAnswer} from "../../domain/grading";
import {AIServiceError,type StructuredAI} from "../ai/provider";
import {HomeworkExecution} from "../homework/execution";
import {HomeworkError} from "../homework/store";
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
 async tick(){if(this.running||this.stopped)return false;this.running=true;let row:PracticeRow|undefined;try{row=this.store.homework.transaction(()=>{const next=this.store.db.prepare("SELECT * FROM practice_tasks WHERE status='queued' AND attempts<2 ORDER BY rowid LIMIT 1").get() as PracticeRow|undefined;if(!next)return;this.store.db.prepare("UPDATE practice_tasks SET status=?,attempts=attempts+1 WHERE id=? AND status='queued'").run(next.stage==="generation"?"generating":"grading",next.id);return{...next,attempts:next.attempts+1};});if(!row){
    if(this.store.db.prepare("SELECT 1 FROM analysis_queue LIMIT 1").get())this.store.analysis.sync(24);
    if(await this.store.exams.tick(this.execution)||await this.curriculum.tick())return true;
    const trials=new RoomTrials(this.store);
    return await trials.tick(async job=>{
      const ai=this.execution.forJob(undefined,()=>trials.check(job.id),{
        date:this.store.today(),title:"托班测试练习",runId:job.id+":"+job.version,attempt:1
      });
      return this.gradePhotos(job.paper,job.images,{},ai);
    });
  }const ai=this.execution.forJob(undefined,undefined,{date:row.date,title:row.subject+"课内小练习",runId:row.id,attempt:row.attempts});if(row.stage==="generation")await this.generate(row,ai);else await this.grade(row,ai);record({ event: "practice.process", stage: row.stage, attempt: row.attempts });return true;}catch(e){record({ event: "practice.process", error: true, stage: row?.stage, code: failureCode(e) });if(row)this.store.fail(row,e instanceof HomeworkError?e.message:e instanceof AIServiceError&&e.code==="PRACTICE_VERIFICATION"?"这次题目未通过独立校验，未发布练习；请家长稍后重试。":"本次处理未完成，原题和答卷已保存；可以请家长重试，不需重复上传。");return !!row;}finally{this.running=false;}}
 private async generate(row:PracticeRow,ai:ReturnType<HomeworkExecution["forJob"]>){const sources=JSON.parse(row.sources),profile=JSON.parse(row.profile);const sourceEvidence=sources.map((s:any)=>({id:s.id,question:s.question,answer:s.answer,knowledgePoints:s.knowledgePoints,retest:s.stats,weight:s.weight}));
  // A legacy rejection saw incomplete evidence. Revalidate its saved draft once;
  // new-protocol rejections still regenerate on the normal bounded retry.
  const previous=row.attempts-1,legacyKey=`practice-generate-v1:${row.id}:${previous}`;
  const legacy=previous>0&&this.store.db.prepare("SELECT 1 FROM analysis_cache WHERE key=?").get(`practice-verify-v1:${row.id}:${previous}`)&&this.store.db.prepare("SELECT 1 FROM analysis_cache WHERE key=?").get(legacyKey);
  const key=legacy?legacyKey:`practice-generate-v1:${row.id}:${row.attempts}`;const draft=PracticePaperSchema.parse(await this.execution.cached(key,()=>ai.run("generate_practice",PracticePaperSchema,{subject:row.subject,grade:profile.grade,semester:profile.semester,currentScope:profile.textbooks?.[row.subject]?.scope||"未补充，仅复习来源错题涉及的知识",curriculum:this.materials.context(row.subject,profile.grade,profile.semester),textbook:profile.textbooks[row.subject],scope:"curricular",targetMinutes:15,instructions:"只基于真实来源错题生成3至6道变式，尽量覆盖各个来源并均衡分配。有多个来源时不要把同一来源套用到每一道题，只有一个来源时也要变化情境和解题角度。只关联真正考查的原题。估计总用时12至18分钟。以一张A4纸正反面（最多2页）为排版目标，题干简明，每题小问尽量控制在1至2个，不为凑题量增加重复题或长篇材料。按题型安排作答位置：填空题在题干留横线或空括号，已有填空位置时不要再追加独立作答区；选择、判断题只留一处答案位置；计算过程、理由说明、简答或作图确有需要时才留相应空间，不要每道题统一附加作答区。遵守年级、学期和已学范围；没有教材原文时不声称来自课本某页，不编造出处。使用纯文本、标准分数a/b，勿用LaTeX，只出有明确可核对答案的纸笔题，不出开放作文，不出需要音频或缺失图形才能作答的题。",mistakes:sourceEvidence})));
  if(draft.subject!==row.subject||new Set(draft.questions.map(q=>q.id)).size!==draft.questions.length||draft.questions.some(q=>q.sourceMistakeIds.some(id=>!sources.some((s:any)=>s.id===id))))throw new AIServiceError("INVALID_PRACTICE_SOURCE",false,"练习来源不匹配。");
  const verification={candidate:draft,profile,scope:"curricular",sourceMistakes:sourceEvidence,instructions:"重新独立解答每题，不能只同意候选答案。sourceMistakes与出题步骤使用相同来源快照：answer是原题参考答案，retest是原题的复测统计，不能当成新题答案，也不能由复测次数为0推断孩子是否掌握。核对题意完整、答案正确、知识点对应、年级/已学范围合适、总用时约15分钟。解析引用来源答案或统计时，以这份来源快照核实；未提供的事实仍不能编造。"};
  const evidenceHash=createHash("sha256").update(JSON.stringify(verification)).digest("hex");
  const verified=await this.execution.cached(`practice-verify-v2:${row.id}:${row.attempts}:${evidenceHash}`,()=>ai.run("verify_practice",PracticeVerificationSchema,verification));
  if(!verified.approved||verified.checks.length!==draft.questions.length||new Set(verified.checks.map(c=>c.questionId)).size!==draft.questions.length||verified.checks.some(c=>!c.correct||!draft.questions.some(q=>q.id===c.questionId)))throw new AIServiceError("PRACTICE_VERIFICATION",false,"独立校验未通过。");
  const allowed=new Set(this.store.candidates(row.subject).filter(c=>c.scope==="curricular").map(c=>c.id));if(sources.some((s:any)=>!allowed.has(s.id)))throw new HomeworkError(409,"来源错题归属刚有变化，本次未发布。请家长核对课内分类后重试。");
  this.store.db.prepare("UPDATE practice_tasks SET status='ready',paper=?,note='',updated_at=? WHERE id=?").run(JSON.stringify(draft),this.store.time(),row.id);
 }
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
