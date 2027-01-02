import {HomeworkError} from "../homework/store";
import {RoomTrials,type TrialImage} from "./room-trial";
import {generatePractice,practiceFailure} from "./generation";
import {formatPracticeQuestionText} from "../../domain/practice-question-text";
import { record, failureCode } from "../diagnostics/events";
import {CurriculumWorker} from "./curriculum-worker";
import {CurriculumStore} from "./materials";
import {type PracticePaper} from "../../domain/practice";
import {practiceLayout} from "../../domain/practice-parts";
import {checkedPass,practicePassSchema,practicePassKey,reconcilePractice} from "./grading";
export {agreeOnMark,reconcilePractice} from "./grading";
import {type StructuredAI} from "../ai/provider";
import {HomeworkExecution} from "../homework/execution";
import {PracticeStore,type PracticeRow} from "./store";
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
  if(!images.length)throw new HomeworkError(409,"没有对应答卷照片。");
  const metadata = {
    subject: paper.subject, profile, scope: "curricular",
    instructions: "按照片独立求解，参考答案不在输入中。用字母作答的选择题，expectedAnswer只填选项字母，选项内容写入解析。每个questionId恰好一条answers。遇到不清楚的空或题只标这一处，继续核对后面所有题和所有照片。不要推测孩子未答的原因。题号不明、缺页或看不清用uncertain，空着没写用blank，不得推算孩子原答。不要照抄老师红勾。"
      + "targets非空时按每个{sub,blank}逐一返回parts，不可合并、遗漏、重编号。sub是印刷小题号，无编号用0；blank是该小题从左到右、自上而下的第几空，从1开始，无填空用0。"
      + "singleResponse为真时只判一个答案，不要把供选择的编号或同一道计算的演算横线分成parts。圈写数字按原字形抄录，看不清不要猜。计算题保留原过程，独立答案只写最后结果，错误步骤写进依据。空白项用blank且studentAnswer为空字符串。singleResponse为假且没有targets但有多个独立作答时也要分开，无编号的小问按顺序编号。单个作答不用parts。每一处单独给出原答、独立答案、判定、置信度、简短依据和evidenceIds。多空整题用中文分号依次串联，整题mark为null。"
      + "每个part的mark指向对应手写答案右侧紧邻的空白落笔处，没有空间就选其上方，不要盖住字或定位大题号。单一作答题mark仍定位印刷题号中心。photo取该页fileId，x、y为从左、从上占整张照片宽高的千分比0至1000，未答时定位该空，字迹模糊但能定位时也给出mark。按照片边缘核对行列，避免错行或落在页脚。位置不确定用null。",
    questions: paper.questions.map(({answer:_a, explanation:_e, ...q}) => ({
      ...q, question:formatPracticeQuestionText(q.question), ...practiceLayout(q.question)
    })),
    pages:images.map(i => i.fileId),
  };
  const inspect = async(pass:"one"|"two") => {
    const run = async() => {
      // The provider remembers failures per round. A user-requested retry
      // needs a fresh fallback for the missing pass only. The outer cache
      // continues to reuse successful reads of this submission.
      const round = row && row.attempts>1 ? pass+":v"+row.version+":attempt"+row.attempts : pass;
      const candidate = await ai.run("grade_practice",practicePassSchema,metadata,images,{round});
      return checkedPass(candidate,paper,metadata.pages);
    };
    return row ? this.execution.cached(practicePassKey(row,pass),run) : run();
  };
  const one=await inspect("one"),two=await inspect("two");
  return reconcilePractice(paper,one,two);
 }
}
