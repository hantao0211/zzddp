import {z} from "zod";
import type { HomeworkScopeSource } from "./homework-scope";
export const PracticeSubjectSchema=z.enum(["语文","数学","英语"]);
export type PracticeSubject=z.infer<typeof PracticeSubjectSchema>;
export const LearningScopeSchema=z.enum(["curricular","extracurricular","unknown"]);
export type LearningScope=z.infer<typeof LearningScopeSchema>;
export const scopeLabels:Record<LearningScope,string>={curricular:"课内",extracurricular:"课外",unknown:"待分类"};
/** Absence of a 课外 label is not evidence that a task is curricular. */
export function inferLearningScope(text: string, fallback: LearningScope = "unknown"): LearningScope {
  if (/课内外|校内外/.test(text)) return "unknown";
  const extra = /课外|校外|培训班|兴趣班|extracurricular/i.test(text);
  const inside = /课内|校内|课堂|学校练习/i.test(text);
  if (extra && inside) return "unknown";
  return extra ? "extracurricular" : inside ? "curricular" : fallback;
}
export type RetestStats={attempts:number;correct:number;wrong:number;blank:number;uncertain:number;rounds:number;passRate:number|null;lastDate:string|null;lastVerdict:"correct"|"wrong"|"blank"|"uncertain"|null;passedRounds:number;consecutivePasses:number;consecutiveWrongRounds?:number};
export const emptyRetestStats=():RetestStats=>({attempts:0,correct:0,wrong:0,blank:0,uncertain:0,rounds:0,passRate:null,lastDate:null,lastVerdict:null,passedRounds:0,consecutivePasses:0,consecutiveWrongRounds:0});
export function practiceWeight(candidate:{occurrences:number;lastDate:string;stats:RetestStats},today:string){
 const s=candidate.stats;
 const gap=Math.max(0,(Date.parse(today)-Date.parse(s.lastDate||candidate.lastDate))/86400000);
 // Each graded sheet can add at most one step. Further misses cannot keep raising the score.
 const reinforcement=Math.min(2,s.consecutiveWrongRounds??0)*1.5;
 const mastery=Math.min(2,s.consecutivePasses)*.7;
 return Math.max(.2,2.5+Math.min(5,candidate.occurrences)*.6+Math.min(3,gap/7)+reinforcement-mastery);
}

// Only explicit evidence about this attempt qualifies. A broad cause such as
// “计算错误”, a small numerical difference or a single occurrence is not evidence.
export function hasSlipEvidence(q:{cause?:string;causeExplanation?:string;explanation?:string;teacherMark?:string;confidence?:string;confident?:boolean;familyReview?:{evidence:string}}){
 const family=q.familyReview?.evidence?.trim();
 if(!family&&(q.confident===false||q.confidence==="low"))return false;
 const reason=[q.cause,q.causeExplanation,q.explanation,q.teacherMark,family].filter(Boolean).join(" ");
 if(/概念理解|方法步骤|不会|不理解|没(?:有)?(?:弄)?懂|不熟|混淆|没掌握|未掌握|不清楚|理解错误|多次|反复|经常|屡次|并非|非笔误|不是|没(?:有)?(?:抄错|看错|漏|写错)|不存在|无法|难以|不确定|可能|也许|疑似|猜测|看不清|未辨清|避免|防止|不要|注意|检查是否/.test(reason))return false;
 return /笔误|誊写(?:时)?(?:出错|错误|有误)|抄写(?:时)?(?:错误|有误)|抄错|看错(?:了)?(?:数字|符号|题号|运算符)|漏(?:写|抄)(?:了)?(?:答案的?)?(?:单位|符号|负号|小数点|数字|一个零|一个0)|忘(?:了|记)?写(?:了)?单位|粗心(?:大意)?(?:导致|造成|写错|抄错)|马虎(?:导致|造成|写错|抄错)/.test(reason);
}

export function practicePriority(weight:number,source:Pick<PracticeCandidate,"stats"|"occurrences"|"slipHint">,manualCause?:string[]){
 if(source.occurrences>1||source.stats.wrong>0)return weight;
 const slip=manualCause?.length?manualCause.every(c=>/^(粗心|马虎|笔误|抄错|漏写单位|粗心大意)$/.test(c.trim())):source.slipHint;
 return slip?weight*.9:weight;
}

// history is newest first. Count an original once per sheet, even for several variants.
export function needsReinforcement(candidate:PracticeCandidate){
 return candidate.familySupplement===true && candidate.stats.consecutivePasses<2;
}

export function rotatePracticeSources(pool:PracticeCandidate[],history:ReadonlySet<string>[]){
 if(pool.length<=1)return pool;
 const recent=history.slice(0,4);
 const ranked=pool.map(c=>{
   const last=history.findIndex(ids=>ids.has(c.id));
   const count=recent.filter(ids=>ids.has(c.id)).length;
   return {c,count,age:last<0?history.length:last};
 });
 const spaced=ranked.filter(x=>x.age!==0||!history.length);
 const eligible=spaced.filter(x=>x.count<2);
 // Only a tiny pool or a change in available originals can exhaust the window.
 if(!eligible.length){
   const oldest=(spaced.length?spaced:ranked).sort((a,b)=>a.count-b.count||b.age-a.age||b.c.weight-a.c.weight);
   return [oldest[0].c];
 }
 // Leave enough alternatives for subsequent sheets. Prefer a different skill
 // for each slot, and use the last slot to rotate through older originals.
 const limit=Math.min(4,Math.max(1,Math.floor(pool.length*2/5)));
 const chosen:PracticeCandidate[]=[];
 const seen=new Set<string>();
 while(chosen.length<limit&&eligible.length){
   const rotate=limit>1&&chosen.length===limit-1;
   const priority=(x:typeof ranked[number])=>x.c.weight+Math.min(6,x.age)*.45;
   // Reserve the first eligible slot only. Keep the same spacing and rotation limits.
   eligible.sort((a,b)=>(chosen.length===0?Number(needsReinforcement(b.c))-Number(needsReinforcement(a.c)):0)||
      Number(seen.has(a.c.knowledgePoints[0]))-Number(seen.has(b.c.knowledgePoints[0]))||
      (rotate?b.age-a.age:0)||priority(b)-priority(a)||b.age-a.age||a.c.id.localeCompare(b.c.id));
   const pick=eligible.shift()!.c;
   chosen.push(pick);
   if(pick.knowledgePoints[0])seen.add(pick.knowledgePoints[0]);
 }
 return chosen;
}
const QuestionSchema=z.object({id:z.string().min(1).max(60),sourceMistakeIds:z.array(z.string().min(1).max(100)).min(1).max(3),knowledgePoint:z.string().min(1).max(200),question:z.string().min(1).max(3000),answer:z.string().min(1).max(1500),explanation:z.string().min(1).max(2000),estimatedMinutes:z.number().int().min(1).max(8)}).strict();
export const PracticePaperSchema=z.object({title:z.string().min(1).max(120),subject:PracticeSubjectSchema,questions:z.array(QuestionSchema).min(3).max(8)}).strict().refine(v=>{const minutes=v.questions.reduce((n,q)=>n+q.estimatedMinutes,0);return minutes>=12&&minutes<=18;},"练习需接近15分钟");
export type PracticePaper=z.infer<typeof PracticePaperSchema>;
const PracticeReadingSchema=z.object({studentAnswer:z.string().max(2500),expectedAnswer:z.string().max(1500),verdict:z.enum(["correct","wrong","blank","uncertain"]),confidence:z.enum(["high","medium","low"]),explanation:z.string().max(1400),evidenceIds:z.array(z.string().max(100)).max(4),mark:z.object({photo:z.string().max(100),x:z.number().min(0).max(1000),y:z.number().min(0).max(1000)}).nullable().optional().catch(null)}).strict();
export const PracticePartSchema = PracticeReadingSchema.extend({
  sub: z.number().int().min(0).max(99),
  blank: z.number().int().min(0).max(99),
});
// Added only to the family view, never to the model contract or stored verdict.
export type PracticeRound = Pick<z.infer<typeof PracticeReadingSchema>, "studentAnswer" | "verdict" | "confidence"> & {expectedAnswer?:string};
type Comparison = {rounds?:[PracticeRound|null, PracticeRound|null]};
export type PracticePart = z.infer<typeof PracticePartSchema> & Comparison;
export const PracticeAnswerSchema = PracticeReadingSchema.extend({
  questionId: z.string().min(1).max(60),
  parts: z.array(PracticePartSchema).max(64).optional(),
});
export const PracticeGradeSchema=z.object({scopeComplete:z.boolean(),note:z.string().max(1500),answers:z.array(PracticeAnswerSchema).max(8)}).strict();
export type PracticeAnswer=Omit<z.infer<typeof PracticeAnswerSchema>,"parts"> & Comparison & {parts?:PracticePart[]};
export type PracticeGrade=Omit<z.infer<typeof PracticeGradeSchema>,"answers"> & {answers:PracticeAnswer[]};
export type PracticeStatus="queued"|"generating"|"ready"|"grading"|"graded"|"failed";
export type PracticeView={expiresOn?:string;id:string;date:string;subject:PracticeSubject;scope:"curricular";status:PracticeStatus|"expired";stage:string;note:string;attempts:number;paper:Omit<PracticePaper,"questions">&{questions:Omit<PracticePaper["questions"][number],"answer"|"explanation">[]}|null;result:PracticeGrade|null;photos:{id:string;name:string}[];rewarded:number;rewardPoints?:number;rewardSettled?:boolean;rewardEligible:boolean;retryAllowed:boolean;profileLabel:string;sources:{id:string;title:string;question:string;knowledgePoints:string[];photoUrl:string|null}[]};
export type PracticeCandidate={id:string;familySupplement?:boolean;slipHint?:boolean;subject:PracticeSubject|"科目待补充";title:string;question:string;answer:string;knowledgePoints:string[];occurrences:number;lastDate:string;scope:LearningScope;stats:RetestStats;weight:number;origin:"homework"|"practice"|"exam";pageId?:string;scopeSource?:HomeworkScopeSource;assignmentTitle?:string};
export type CurriculumMaterial={id:string;subject:PracticeSubject;scope:LearningScope;kind:"textbook"|"school-exercise"|"other";grade:number;semester:1|2;title:string;version:string;unit:string;content:string;files:{id:string;name:string;mime:string;bytes:number}[];createdAt:string;revision:string};
export const CurriculumInputSchema=z.object({id:z.string().uuid(),subject:PracticeSubjectSchema,scope:LearningScopeSchema,kind:z.enum(["textbook","school-exercise","other"]),grade:z.number().int().min(1).max(6),semester:z.union([z.literal(1),z.literal(2)]),title:z.string().trim().min(1).max(150),version:z.string().trim().max(100).default(""),unit:z.string().trim().max(150).default(""),content:z.string().trim().max(16000).default(""),revision:z.string().regex(/^[a-f0-9]{64}$/).optional()}).strict();

export const CurriculumIndexSchema=z.object({subject:PracticeSubjectSchema.nullable(),unit:z.string().max(150),pages:z.array(z.object({page:z.number().int().min(1).max(2000),text:z.string().max(12000)}).strict()).min(1).max(8),knowledgePoints:z.array(z.string().max(150)).max(30),uncertainties:z.array(z.string().max(300)).max(20)}).strict();
