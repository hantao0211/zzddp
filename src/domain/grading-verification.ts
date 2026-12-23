import type { GradedQuestion } from "./grading";
import { reconcileQuestion, type GradingQuestionSchema, type GradingVerificationSchema } from "./grading";
import type { z } from "zod";
type Question = z.infer<typeof GradingQuestionSchema> & { id: string };
type Check = z.infer<typeof GradingVerificationSchema>["checks"][number];
const translationPart = /短语翻译|句子翻译|英译中|中译英|翻译/u;
export function verificationPages<T extends { id: string }>(pages: T[], primaryId: string, selected: Pick<Question, "label" | "evidence">[], correctionTask = false) {
  const primary = pages.find(p => p.id === primaryId);
  if (!primary) throw new Error("批改主图缺失");
  const localTranslation = selected.length > 0 && selected.every(q =>
    translationPart.test(q.label.split(/[（(：:]/u, 1)[0]) && q.evidence.length > 0 && q.evidence.every(e => e.fileId === primaryId));
  return localTranslation && !correctionTask ? [primary] : [primary, ...pages.filter(p => p.id !== primaryId)];
}
/** Only location hints cross the boundary. OCR answers, answer-bearing titles and excerpts must not. */
export function blindGradingQuestions(questions: Question[], selected: Pick<Question, "id" | "label" | "evidence">[] = questions) {
  return selected.map(q => ({ questionId: q.id, locator: {
    order: questions.findIndex(item => item.id === q.id) + 1,
    numbers: q.label.match(/\d+/g)?.slice(0, 5) || [],
    ...(/^[ABC]级第\d+题[（(]\d+[）)]$/u.test(q.label) ? { printedLabel: q.label } : {}),
    ...(/^\s*([一二三四五六七八九十百]+)[、．.]/u.test(q.label)
      ? { section: q.label.trim().split(/[、．.]/u, 1)[0] } : {}),
    part: q.label.match(/短语翻译|句子翻译|英译中|中译英|翻译|回答问题|选词填空|涂色|画图|填空|选择|计算|判断|默写|听写|抄写|作文/)?.[0] || null,
    pages: q.evidence.map(e => {
      // Forward a printed location per image, never the answer-bearing evidence excerpt.
      const rowFirst = /^\s*第\s*(\d{1,3})\s*行\s*(左|右)\s*(?:列|栏)/u.exec(e.excerpt);
      const columnFirst = /^\s*(左|右)(?:列|栏)\s*(?:第\s*)?(\d{1,3})(?!\d)/u.exec(e.excerpt);
      const correctionRow = /^\s*订正(?:区|栏)第\s*(\d{1,3})\s*行/u.exec(e.excerpt);
      const side = /^\s*(?:本页|页面)?(左|右)(?:侧|中|部|栏)/u.exec(e.excerpt);
      const location = rowFirst ? {row:Number(rowFirst[1]), column:rowFirst[2]}
        : columnFirst ? {row:Number(columnFirst[2]), column:columnFirst[1]} : correctionRow ? {section:"订正区",row:Number(correctionRow[1])}
        : side ? {column:side[1]} : {};
      return {fileId:e.fileId, page:e.page, ...location};
    }),
  } }));
}
export function reconcileFocusedQuestion(original: Question, one: Check, two: Check, subject: string): GradedQuestion {
  const result = reconcileQuestion(original.id, { ...original, ...one }, two, subject);
  // Repeating the same full-page OCR does not supply new evidence of a disputed extra stroke.
  const disputedGlyph = subject === "语文" && original.kind === "objective" && original.confidence !== "high" && (original.cause === "书写或单位" || /默写|听写|词语|生字|字形|形近字/.test([original.label, original.question, ...original.knowledgePoints].join(" ")));
  if (result.verdict === "wrong" && disputedGlyph) return { ...original, verdict: "uncertain", confidence: "low", verification: "uncertain", studentAnswer: "手写字暂未辨清", explanation: "这处手写字的辨认仍有疑点，重复识读得到相同文字不足以确认写错，暂不判错。", cause: "原因待确认", causeExplanation: "", nextStep: "暂不要求订正；需要更清楚的字形依据后再判断。" };
  return result;
}

// Two independent readings of the rewrite can agree even when the crossed-out
// original is transcribed differently. Both must have graded the correction.
export function agreedRewrite(correctionTask: boolean, first: Question, second: Check): GradedQuestion | null {
  if (!correctionTask || first.id !== second.questionId || [first,second].some(q => q.kind !== "objective" || q.confidence !== "high" || q.verdict !== "correct")) return null;
  const rewrite = (s: string) => /^原答[：:][^\n]*\n订正[：:]([^\n]+)$/u.exec(s.trim())?.[1].trim().replace(/\s+/gu," ");
  const text = rewrite(first.studentAnswer);
  if (!text || text !== rewrite(second.studentAnswer) || !first.expectedAnswer.trim() ||
      first.expectedAnswer.trim() !== second.expectedAnswer.trim() || /未见|看不清|未辨|不确定|无法确认|未写/u.test(text)) return null;
  return {...first, verification:"agreed", explanation:"两轮均在本题读到订正「"+text+"」，符合本次订正要求。"};
}

export function isCorrectionAssignment(title: string, requirements: string[]) {
  if (/不(?:用|必|需|要求)?订正|无需订正|免订正/u.test(title)) return false;
  return /订正|^订(?:签|练习册|错题)/u.test(title) || requirements.some(req => /^(?:请|完成)?订正/u.test(req.trim()));
}
