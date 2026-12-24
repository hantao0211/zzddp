import type { GradedQuestion, GradingResult } from "./grading";
import type { WrittenCompletion } from "./written-completion";

export const HELP_POLICY = "孩子在答题处明确写「不会」「不会做」「不会写」是求助。原样转录，不能当成照片模糊、空白、答对或已完成。分清题干原文、默写词和孩子的求助，也要分清已划去的草稿与最后的补答。已作答的其他小问照常检查，不能整页跳过。";
export const HELP_INSPECTION = HELP_POLICY + "只对明确求助且未补答的位置记 needs_help，evidence.excerpt 只抄求助原话。不要因旁边有浅字就漏掉求助。确有冲突才记 unclear。";
export const HELP_GRADING = HELP_POLICY + "只有求助而没有实际答案时，studentAnswer只抄求助原话，verdict用blank，仍独立给出参考答案和解题步骤。scopeComplete只表示要求的题目是否都已收录，明确求助的题也算已收录，不因求助要求重拍。";
export const HELP_MESSAGE = "孩子写了「不会」，需要讲解。讲解后补做，再上传补好的部分。";

export function helpText(text: string) {
  return /^(?:答[:：])?[“「"]?不会(?:做|写|算|解)?[”」"]?[。！!]?$/u.test(text.replace(/\s+/gu,""));
}

// Some older readings prefix a clear final response with an unreadable draft.
// Do not strip numbers, expressions, corrections or any other substantive text.
function helpReading(text: string) {
  const note = /^(?:上方)?(?:浅色|浅字|淡色)(?:算式|文字|算式及文字)(?:未辨清|看不清|无法辨认)[；;]\s*/u;
  return helpText(text.trim().replace(note,""));
}
type Observation = {studentAnswer:string;verdict:string};
export function agreedHelp(question: GradedQuestion, readings: readonly Observation[]): GradedQuestion | undefined {
  if (question.kind !== "objective" || question.familyReview || question.columnLocationUnconfirmed ||
      question.recheckFailures?.length || /不会|默写|听写|抄写|造句/u.test(question.question) ||
      !["uncertain","blank"].includes(question.verdict) || !helpReading(question.studentAnswer)) return;
  if (readings.length < 2 || !readings.every(r=>["blank","uncertain"].includes(r.verdict) && helpReading(r.studentAnswer))) return;
  const clear = readings.find(r=>helpText(r.studentAnswer));
  if (!clear || (readings.some(r=>!helpText(r.studentAnswer)) && !readings.some(r=>r.verdict==="blank" && helpText(r.studentAnswer)))) return;
  return {...question,studentAnswer:clear.studentAnswer,verdict:"blank",verification:"agreed",confidence:"high",
    explanation:"孩子明确写了「不会」，这题需要讲解后再补做。",cause:"原因待确认",causeExplanation:"",nextStep:"讲解后再独立做一次。"};
}

export function isHelpQuestion(q: Pick<GradedQuestion,"studentAnswer"|"verdict"|"question"|"familyReview">) {
  return !q.familyReview && q.verdict==="blank" && helpText(q.studentAnswer) && !/不会|默写|听写|抄写|造句/u.test(q.question);
}

// Only replace an unresolved observation tied to the same original photo and
// exact part label. A later answered part always wins over the old photo.
export function linkHelpParts(completion:WrittenCompletion, questions:readonly GradedQuestion[]):WrittenCompletion {
  const parts=completion.parts.map(part=>{
    if(part.status!=="unclear" && part.status!=="blank")return part;
    const matches=questions.filter(q=>q.sourcePartLabels.includes(part.label) && q.evidence.some(e=>e.fileId===part.evidence.fileId));
    if(matches.length!==1 || !isHelpQuestion(matches[0]))return part;
    return {...part,status:"needs_help" as const,evidence:{...part.evidence,excerpt:matches[0].studentAnswer}};
  });
  if (!parts.some((p,i)=>p!==completion.parts[i]))return completion;
  return {...completion,parts,status:"incomplete",reason:HELP_MESSAGE};
}

// Some older inspections used scopeComplete for legibility. Only retire that
// flag if the single reshoot request is accounted for and the blind check
// independently confirms the complete set of assignments on this photo.
export function resolveHelpCoverage(result: GradingResult, labels: readonly string[], page: string,
  verification: {scopeComplete:boolean; omittedLabels:string[]; checks:{questionId:string}[]}) {
  if (result.scopeComplete || !labels?.length || !verification.scopeComplete || verification.omittedLabels.length) return;
  const {questions} = result;
  const ids = new Set(verification.checks.map(c => c.questionId));
  if (ids.size !== questions.length || ids.size !== verification.checks.length ||
      questions.some(q => !ids.has(q.id) || !q.evidence.some(e => e.fileId === page) || q.recheckFailures?.length)) return;
  const covered = questions.flatMap(q => q.sourcePartLabels);
  if (covered.length !== labels.length || new Set(covered).size !== covered.length ||
      new Set(labels).size !== labels.length || !labels.every(label => covered.includes(label))) return;
  const help = questions.filter(isHelpQuestion);
  if (help.length !== 1 || !help[0].sourcePartLabels.length) return;
  const note = result.note.trim().replace(/^已收到印刷第[、，\d至—-]+页，本次仅批改第\d+页开始的题目。/u,"");
  if (!note.startsWith(help[0].label)) return;
  const reason = note.slice(help[0].label.length);
  if (!/^(?:有|的|[:：])?[^。；;！？\d]{0,60}(?:未辨清|看不清|无法辨认|字迹不清)[^。；;！？\d]{0,40}。?$/u.test(reason)
      || /缺|漏|未拍|遮挡|裁切|另|其余|其他|未覆盖|未收录|不完整|[一二三四五六七八九十]题/u.test(reason)) return;
  result.scopeComplete = true;
  result.note = help[0].label + "已记录为需要讲解，讲解后补做。";
}
