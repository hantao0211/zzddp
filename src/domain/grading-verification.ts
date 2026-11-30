import type { GradedQuestion } from "./grading";
import { reconcileQuestion, type GradingQuestionSchema, type GradingVerificationSchema } from "./grading";
import type { z } from "zod";
type Question = z.infer<typeof GradingQuestionSchema> & { id: string };
type Check = z.infer<typeof GradingVerificationSchema>["checks"][number];
const translationPart = /短语翻译|句子翻译|英译中|中译英|翻译/u;
export function verificationPages<T extends { id: string }>(pages: T[], primaryId: string, selected: Pick<Question, "label" | "evidence">[]) {
  const primary = pages.find(p => p.id === primaryId);
  if (!primary) throw new Error("批改主图缺失");
  const localTranslation = selected.length > 0 && selected.every(q =>
    translationPart.test(q.label.split(/[（(：:]/u, 1)[0]) && q.evidence.length > 0 && q.evidence.every(e => e.fileId === primaryId));
  return localTranslation ? [primary] : [primary, ...pages.filter(p => p.id !== primaryId)];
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
      const location = rowFirst ? {row:Number(rowFirst[1]), column:rowFirst[2]}
        : columnFirst ? {row:Number(columnFirst[2]), column:columnFirst[1]} : {};
      return {fileId:e.fileId, page:e.page, ...location};
    }),
  } }));
}
export function reconcileFocusedQuestion(original: Question, one: Check, two: Check, subject: string): GradedQuestion {
  const result = reconcileQuestion(original.id, { ...original, ...one }, two);
  // Repeating the same full-page OCR does not supply new evidence of a disputed extra stroke.
  const disputedGlyph = subject === "语文" && original.kind === "objective" && original.confidence !== "high" && (original.cause === "书写或单位" || /默写|听写|词语|生字|字形|形近字/.test([original.label, original.question, ...original.knowledgePoints].join(" ")));
  if (result.verdict === "wrong" && disputedGlyph) return { ...original, verdict: "uncertain", confidence: "low", verification: "uncertain", studentAnswer: "手写字暂未辨清", explanation: "这处手写字的辨认仍有疑点，重复识读得到相同文字不足以确认写错，暂不判错。", cause: "原因待确认", causeExplanation: "", nextStep: "暂不要求订正；需要更清楚的字形依据后再判断。" };
  return result;
}
