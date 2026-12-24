import type { GradedQuestion, GradingResult } from "./grading";
import type { WrittenCompletion } from "./written-completion";

export const HELP_POLICY = "孩子在答题处明确写「不会」「不会做」「不会写」是求助。原样转录，完成检查计为已作答，批改记错并标为需要讲解。不得当成照片模糊、空白或答对。分清题干原文、默写词和孩子的求助，也要分清已划去的草稿与最后的补答。已作答的其他小问照常检查，不能整页跳过。";
export const HELP_INSPECTION = HELP_POLICY + "只对明确求助且未补答的位置记 needs_help，evidence.excerpt 只抄求助原话。不要因旁边有浅字就漏掉求助。确有冲突才记 unclear。";
export const HELP_GRADING = HELP_POLICY + "只有求助而没有实际答案时，studentAnswer只抄求助原话，客观题verdict用wrong，expectedAnswer 只写简短结论。solutionSteps 单独写给孩子看：先点出从哪个条件入手，再一步一步解释为什么这样做，最后验证答案。用孩子学过的方法，每步另起一行。不能仅验证一个猜出的答案。scopeComplete只表示要求的题目是否都已收录，明确求助的题也算已收录，不因求助要求重拍。";
export const HELP_MESSAGE = "已写「不会」，算作已作答。这题需要讲解。";

export function helpText(text: string) {
  return /^(?:答[:：])?[“「"]?不会(?:做|写|算|解)?[”」"]?[。！!]?$/u.test(text.replace(/\s+/gu,""));
}

// Some older readings prefix a clear final response with an unreadable draft.
// Do not strip numbers, expressions, corrections or any other substantive text.
function helpReading(text: string) {
  const note = /^(?:上方)?(?:浅色|浅字|淡色)(?:算式|文字|算式及文字)(?:未辨清|看不清|无法辨认)[；;]\s*/u;
  return helpText(text.trim().replace(note,""));
}
type Observation = {studentAnswer:string;verdict:string;expectedAnswer?:string;solutionSteps?:string;confidence?:string};
export function agreedHelp(question: GradedQuestion, readings: readonly Observation[]): GradedQuestion | undefined {
  if (question.kind !== "objective" || question.familyReview || question.columnLocationUnconfirmed ||
      question.recheckFailures?.length || /不会|默写|听写|抄写|造句/u.test(question.question) ||
      !["uncertain","blank","wrong"].includes(question.verdict) || !helpReading(question.studentAnswer)) return;
  if (readings.length < 2 || !readings.every(r=>["blank","uncertain","wrong"].includes(r.verdict) && helpReading(r.studentAnswer))) return;
  const clear = readings.find(r=>helpText(r.studentAnswer));
  if (!clear || (readings.some(r=>!helpText(r.studentAnswer)) && !readings.some(r=>(r.verdict==="blank" || r.verdict==="wrong") && helpText(r.studentAnswer)))) return;
  // An agreeing reading can supply teaching steps even when reconciliation
  // kept only the original answer. Never borrow a method for a different key.
  const key=question.expectedAnswer.trim();
  const lesson=key && readings.find(r=>r.expectedAnswer?.trim()===key && r.confidence==="high" &&
    r.verdict!=="uncertain" && r.solutionSteps?.trim() && r.solutionSteps.trim()!==key);
  const steps=question.solutionSteps?.trim();
  const solutionSteps=steps && steps!==key ? steps : lesson ? lesson.solutionSteps : undefined;
  return {...question,solutionSteps,studentAnswer:clear.studentAnswer,verdict:"wrong",verification:"agreed",confidence:"high",
    explanation:"孩子写了「不会」，已记为错题，需要讲解。",cause:"原因待确认",causeExplanation:"",nextStep:"讲解后再独立做一次。"};
}

export function isHelpQuestion(q: Pick<GradedQuestion,"studentAnswer"|"verdict"|"question"|"familyReview">) {
  return !q.familyReview && q.verdict==="wrong" && helpText(q.studentAnswer) && !/不会|默写|听写|抄写|造句/u.test(q.question);
}

// Only replace an unresolved observation tied to the same original photo and
// exact part label. A later answered part always wins over the old photo.
export function linkHelpParts(completion:WrittenCompletion, questions:readonly GradedQuestion[], coverageComplete: boolean):WrittenCompletion {
  const parts=completion.parts.map(part=>{
    if(part.status!=="unclear" && part.status!=="blank")return part;
    const matches=questions.filter(q=>q.sourcePartLabels.includes(part.label) && q.evidence.some(e=>e.fileId===part.evidence.fileId));
    if(matches.length!==1 || !isHelpQuestion(matches[0]))return part;
    // A single response must not clear a second, independently empty slot.
    if (completion.parts.filter(p => p.status!=="answered" && p.evidence.fileId===part.evidence.fileId &&
        matches[0].sourcePartLabels.includes(p.label)).length !== 1) return part;
    return {...part,status:"needs_help" as const,evidence:{...part.evidence,excerpt:matches[0].studentAnswer}};
  });
  if (!parts.some(p=>p.status==="needs_help") || completion.status==="missing") return completion;
  const covered = coverageComplete && completion.scopeComplete === true;
  const checked = parts.map(p=>p.status==="needs_help" && !helpText(p.evidence.excerpt) ? {...p,status:"unclear" as const} : p);
  const status = checked.some(p=>p.status==="blank") ? "incomplete" :
    !covered || checked.some(p=>p.status==="unclear") ? "unclear" : "done";
  return {...completion,parts:checked,status,reason:status==="done" ? HELP_MESSAGE :
    status==="incomplete" ? "另有空题还没填写。" : "仍有作答或范围待核对。"};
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
  result.note = help[0].label + "已记为错题，需要讲解。";
}
