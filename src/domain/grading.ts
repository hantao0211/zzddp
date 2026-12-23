import { circleDrawingAgreement, isCircleDrawingQuestion } from "./circle-agreement";
import { sameChoice } from "./grading-decision";
import { blankCount, matchingCorrectAnswer, mixedCalculationReading, numericSlots, singleCalculation } from "./grading-decision";
import type { GradingFailure } from "./grading-failure";
import { z } from "zod";
import { EvidenceSchema } from "./ai-contracts";
export const GRADING_VERSION = "grading-v2";
export const CauseSchema = z.enum(["计算错误", "概念理解", "审题偏差", "方法步骤", "书写或单位", "原因待确认"]);
export const ReadingStageSchema=z.enum(["inspection","verification","focusOne","focusTwo","crossModel"]);
const JudgmentSchema = z.enum(["correct", "wrong", "blank", "uncertain", "feedback"]);
const AnswerSchema = z.object({
  kind: z.enum(["objective", "subjective"]), studentAnswer: z.string().max(3000), expectedAnswer: z.string().max(3000),
  verdict: JudgmentSchema, confidence: z.enum(["high", "medium", "low"]), explanation: z.string().max(1800),
  knowledgePoints: z.array(z.string().max(100)).max(8), cause: CauseSchema, causeExplanation: z.string().max(900), nextStep: z.string().max(900),
});
export const GradingQuestionSchema = AnswerSchema.extend({ sourcePartLabels: z.array(z.string().max(200)).max(160).default([]), label: z.string().min(1).max(180), question: z.string().min(1).max(5000), evidence: z.array(EvidenceSchema).min(1).max(4) });
export const GradingInspectionSchema = z.object({ scopeComplete: z.boolean(), note: z.string().max(1200), questions: z.array(GradingQuestionSchema).max(80) });
export const GradingVerificationSchema = z.object({ scopeComplete: z.boolean(), omittedLabels: z.array(z.string().max(180)).max(80), checks: z.array(AnswerSchema.extend({ questionId: z.string().min(1).max(100) })).max(80) });
export const GradedQuestionSchema = GradingQuestionSchema.extend({ recheckFailures: z.array(z.object({round:z.enum(["focusOne","focusTwo"]),code:z.string().max(48)})).max(2).optional(), columnLocationUnconfirmed: z.literal(true).optional(), drawingAgreement:z.literal(true).optional(), dictationCorrection: z.string().max(3000).optional(), verdict: z.enum([...JudgmentSchema.options, "passedWithNote"]), familyReview: z.object({ correction: z.string(), evidence: z.string(), adoptedStage:ReadingStageSchema.optional() }).optional(), id: z.string(), verification: z.enum(["agreed", "uncertain", "subjective"]) });
export type GradedQuestion = z.infer<typeof GradedQuestionSchema>;
export const GradingResultSchema = z.object({ pageLocated: z.literal(true).optional(), version: z.enum(["grading-v1", "grading-v2"]), scopeComplete: z.boolean(), note: z.string(), questions: z.array(GradedQuestionSchema).max(80) });
export type GradingResult = z.infer<typeof GradingResultSchema>;
export type GradingCounts = { passedWithNote?: number; correct: number; wrong: number; blank: number; uncertain: number; feedback: number };
export type GradingSummary = GradingCounts & { enabled: boolean; pending: number; failed: number; pages: number; finished: number; incomplete: number; tasks: Record<string, GradingCounts & { running?: number; pending: number; failed: number; incomplete: number }> };
export type GradingReading = Pick<GradedQuestion, "studentAnswer" | "expectedAnswer" | "confidence" | "verdict" | "explanation"> & { stage: "inspection" | "crossModel" | "verification" | "focusOne" | "focusTwo"; provider?:"deepseek"|"openai"; model?:string };
export function canAdoptGradingReading(reading:GradingReading){return ["correct","wrong","blank","feedback"].includes(reading.verdict);}
export const readingStageLabels = {inspection:"初次批改",verification:"独立核对",focusOne:"复查一",focusTwo:"复查二",crossModel:"独立复核"} as const;
export function gradingReadingTitle(reading: GradingReading) {
  if(reading.stage!=="crossModel") return readingStageLabels[reading.stage];
  return `${reading.provider==="deepseek"?"DeepSeek":"OpenAI"} 独立复核${reading.model ? " · "+reading.model : ""}`;
}
export type InterruptedGrading = {
  questions: Pick<z.infer<typeof GradingQuestionSchema>, "label" | "studentAnswer" | "verdict" | "explanation">[];
  calls: { attempt: number; phase: import("./homework-usage").HomeworkPhase; status: import("./homework-usage").HomeworkCallStatus; reason: string }[];
};
export type GradingBatchView = { interrupted?: InterruptedGrading; ruleUses?: {id:string;trigger:string;quote:string;sourceDate:string}[]; taskIds?: string[]; rulesChanged?: boolean; reviewVersions?: Record<string,string>; previews?: Record<string, import("./grade-review").GradePreview>; readings?: Record<string, GradingReading[]>; failure?: GradingFailure | null; attempts?: number; retryAllowed?: boolean; id: string; title: string; subject: string; status: string; note: string; primaryPageId: string; result: GradingResult | null };
export type MistakeProvenance =
  | { kind: "assignment" | "practice" | "exam"; title: string }
  | { kind: "unmatched"; title?: string };
export type MistakeView = { reviewed?:boolean; reviewAgain?:boolean; reviewStamp?:string; scope?:import("./practice").LearningScope;scopeSource?:import("./homework-scope").HomeworkScopeSource;provenance?:MistakeProvenance;retest?:import("./practice").RetestStats;origin?:"homework"|"practice"|"exam";tags?:import("./assessment").Tags;tagRevision?:number;manualTags?:Partial<import("./assessment").Tags>;imageUrl?:string; id: string; date: string; lastDate: string; subject: string; title: string; pageId: string; occurrences: number; question: GradedQuestion };
export function readAutoGrading(env: Record<string, string | undefined> = process.env) {
  if (env.ASSISTANT_AUTO_GRADING === undefined || env.ASSISTANT_AUTO_GRADING === "0") return false;
  if (env.ASSISTANT_AUTO_GRADING !== "1") throw new Error("Invalid auto grading setting");
  return true;
}
export const emptyCounts = () => ({ passedWithNote: 0, correct: 0, wrong: 0, blank: 0, uncertain: 0, feedback: 0 });
function normalized(value: string) { const slots = numericSlots(value); if (slots) return slots.join(","); return value.normalize("NFKC").toLowerCase().replace(/\\(?:d?frac)\{([^{}]+)\}\{([^{}]+)\}/g, "$1/$2").replace(/[\s$\\,，。；;]/g, "").replace(/^(?:答案[:：]?|选项[:：]?)/, ""); }
export function equivalentAnswer(a: string, b: string) {
  const x = normalized(a), y = normalized(b); if (!x || !y) return false; if (x === y) return true;
  const fraction = (v: string) => /^[-+]?\d{1,30}(?:\/\d{1,30})?$/.test(v) ? v.split("/").map(BigInt) : null;
  const p = fraction(x), q = fraction(y); return !!p && !!q && (p[1] ?? 1n) !== 0n && (q[1] ?? 1n) !== 0n && p[0] * (q[1] ?? 1n) === q[0] * (p[1] ?? 1n);
}
/** Both readings must preserve the calculation, quantity and measured result. */
export function wordProblemAgreement(subject: string, first: z.infer<typeof GradingQuestionSchema>, second: z.infer<typeof GradingVerificationSchema>["checks"][number]) {
  if (subject !== "数学" || [first, second].some(q => q.kind !== "objective" || q.verdict !== "correct" || q.confidence !== "high")) return false;
  const compact = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");
  const reference = compact(first.expectedAnswer);
  if (reference !== compact(second.expectedAnswer)) return false;
  const stem = compact(first.question);
  function reading(text: string) {
    // Some solvers label the original and explicitly report no correction.
    // Never discard a real rewrite, a second equation or a different unit.
    const raw = compact(text);
    const answerText = /^原答:(.+)订正:无[。.]?$/u.exec(raw)?.[1] ?? raw;
    const match = /^([0-9.+×÷*/()−-]+)=(-?\d+(?:\.\d+)?)\(([\p{Script=Han}]+)\)[;,。]?(?:答:)?([\p{Script=Han}]+)(-?\d+(?:\.\d+)?)([\p{Script=Han}]+)[。.]?$/u.exec(answerText);
    if (!match) return null;
    const [, expression, result, unit, phrase, answer, answerUnit] = match;
    if (result !== answer || unit !== answerUnit || result + unit !== reference) return null;
    return { expression, phrase, unit };
  }
  const a = reading(first.studentAnswer), b = reading(second.studentAnswer);
  if (!a || !b || a.expression !== b.expression) return false;
  // Require the action and qualifier in the actual question, not just the same number.
  const action = (s: string) => s.replace(/(至少|最多)要(?=[\p{Script=Han}])/gu, "$1");
  if (action(a.phrase) === action(b.phrase) && action(stem).includes(action(a.phrase) + "多少" + a.unit)) return true;
  const object = (phrase: string) => /^(.+)(?:是|为)$/u.exec(phrase)?.[1];
  const firstObject = object(a.phrase), secondObject = object(b.phrase);
  if (!firstObject || !secondObject) return false;
  if (firstObject === secondObject) return stem.includes(firstObject);
  const [longer, shorter] = firstObject.length > secondObject.length ? [firstObject,secondObject] : [secondObject,firstObject];
  const noun = /的(?=(?:种植面积|占地面积|面积|体积|长度|宽度|高度|重量|质量|数量|总价|单价)$)/u;
  return longer.replace(noun, "") === shorter && [longer,shorter].some(object => stem.includes(object));
}

/** A unit printed directly after the only blank is part of the question. */
export function printedUnitAgreement(first: z.infer<typeof GradingQuestionSchema>, second: z.infer<typeof GradingVerificationSchema>["checks"][number]) {
  if ([first, second].some(q => q.kind !== "objective" || q.verdict !== "correct" || q.confidence === "low")) return false;
  const stem = first.question.normalize("NFKC");
  if (blankCount(stem) !== 1) return false;
  const unit = stem.match(/(?:\(\s*\)|_{2,})\s*(千米|厘米|毫米|米|千克|克|分钟|小时|支|本|个|张|只|箱|份|元)/u)?.[1];
  if (!unit) return false;
  const values = [first.studentAnswer, second.studentAnswer, first.expectedAnswer, second.expectedAnswer].map(answer => {
    const text = answer.normalize("NFKC").trim();
    return text.endsWith(unit) ? text.slice(0,-unit.length).trim() : text;
  });
  return first.studentAnswer.trim() !== second.studentAnswer.trim() && values.every(v => /^-?\d+(?:\.\d+|\/[1-9]\d*)?$/u.test(v) && v === values[0]);
}
export function reconcileQuestion(id: string, first: z.infer<typeof GradingQuestionSchema>, second: z.infer<typeof GradingVerificationSchema>["checks"][number]): GradedQuestion {
  if (first.kind === "subjective" || second.kind === "subjective") return { ...first, id, verdict: "feedback", confidence: "medium", explanation: second.explanation || first.explanation, verification: "subjective", cause: "原因待确认" };
  if (singleCalculation(first.question) && [first, second].some(mixedCalculationReading)) {
    const scoped = [first, second].find(r => !mixedCalculationReading(r));
    return { ...first, id, studentAnswer: scoped?.studentAnswer || "", expectedAnswer: scoped?.expectedAnswer || "",
      verdict: "uncertain", verification: "uncertain", confidence: "low", explanation: "有一次复核混入了其他数值，这一小题的结果还需核对。" };
  }
  const count = blankCount(first.question);
  const ordered = [first.studentAnswer, first.expectedAnswer, second.studentAnswer, second.expectedAnswer].map(numericSlots);
  if (count >= 2 && ordered.some(values => values && values.length !== count))
    return { ...first, id, verdict: "uncertain", confidence: "low", verification: "uncertain", explanation: "有填写位置还没核对齐，需要按原图逐空查看。" };
  if (circleDrawingAgreement(first.question,first,second)) return {...first,...second,id,verdict:"correct",verification:"agreed",drawingAgreement:true,explanation:"两轮核对的圆心及半径（或圆经过的点）一致，符合题目要求。",cause:"原因待确认",causeExplanation:"",nextStep:""};
  if (isCircleDrawingQuestion(first.question) && first.verdict==="correct" && second.verdict==="correct") return {...first,id,verdict:"uncertain",confidence:"low",verification:"uncertain",explanation:"画圆的圆心、半径或经过点尚未取得一致依据，请对照原图核对。"};
  const sameStudent = normalized(first.studentAnswer) === normalized(second.studentAnswer) || equivalentAnswer(first.studentAnswer, second.studentAnswer);
  const visualFraction = (s: string) => {
    if (/厘米|毫米|千米|平方米|平方厘米|千克|公斤|(?:cm|mm|km|kg|m2|m²)\b/i.test(s)) return null;
    const values = s.normalize("NFKC").replace(/\\(?:d?frac)\{([^{}]+)\}\{([^{}]+)\}/g, "$1/$2").replace(/\s*\/\s*/g, "/").match(/[-+]?\d{1,30}\/\d{1,30}/g);
    return values?.length && values.every(v => equivalentAnswer(v, values[0])) ? values[0] : null;
  };
  const visualA = /涂色|阴影|涂一涂/.test(`${first.label} ${first.question}`) ? visualFraction(first.expectedAnswer) : null;
  const visualB = visualA ? visualFraction(second.expectedAnswer) : null;
  const sameReference = sameChoice(first.label+" "+first.question,first.expectedAnswer,second.expectedAnswer) || equivalentAnswer(first.expectedAnswer, second.expectedAnswer) || !!visualA && !!visualB && equivalentAnswer(visualA, visualB);
  const numeric = (s: string) => !/[，,;；\n]/.test(s) && !/\d\s+\d/.test(s) && /^[-+]?\d{1,30}(?:\/\d{1,30})?$/.test(normalized(s));
  const consistent = [first, second].every(q => q.verdict !== "correct" || !numeric(q.studentAnswer) || !numeric(q.expectedAnswer) || equivalentAnswer(q.studentAnswer, q.expectedAnswer));
  const agreed = consistent && first.confidence === "high" && second.confidence === "high" && first.verdict === second.verdict && (first.verdict === "correct" ? sameStudent || (sameReference && !ordered.some(Boolean)) : first.verdict === "blank" ? true : sameStudent && sameReference);
  if ((!agreed && !matchingCorrectAnswer(first, second) && !printedUnitAgreement(first, second)) || !["correct", "wrong", "blank"].includes(first.verdict)) return { ...first, id, verdict: "uncertain", confidence: "low", verification: "uncertain", explanation: "两次识别或独立解答未取得一致结果，尚未判对错。" };
  return { ...first, ...second, id, verification: "agreed", cause: first.cause === second.cause ? second.cause : "原因待确认", causeExplanation: first.cause === second.cause ? second.causeExplanation : "已确认答案有误，但仅凭这次作答还不能确定错因。" };
}

export function taskGradingStatus(t?: GradingSummary["tasks"][string]) {
  if (!t) return null;
  const processing = t.running ? "系统正在确认" : "等待系统确认";
  if (t.uncertain) {
    const other = t.pending ? processing : t.failed ? "部分批改未完成" : t.wrong ? `${t.wrong}道错题` : "";
    return { kind: "uncertain", label: [`${t.uncertain}题待家长确认`, other].filter(Boolean).join(" · ") } as const;
  }
  if (t.pending) return { kind: "pending", label: processing } as const;
  if (t.failed) return { kind: "wrong", label: "批改未完成" } as const;
  if (t.wrong) return { kind: "wrong", label: `${t.wrong}道错题` } as const;
  if (t.blank) return { kind: "blank", label: `${t.blank}题未作答` } as const;
  if (t.passedWithNote) return { kind: "uncertain", label: `${t.passedWithNote}题通过但存疑` } as const;
  if (t.incomplete) return { kind: "uncertain", label: "部分题未完整识别" } as const;
  if (t.feedback) return { kind: "feedback", label: "已给出点评" } as const;
  return t.correct ? { kind: "correct", label: "已批改，均正确" } as const : { kind: "neutral", label: "未发现需批改的题" } as const;
}
