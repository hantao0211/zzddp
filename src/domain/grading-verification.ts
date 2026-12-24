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
  const result = reconcileQuestion(original.id, { ...original, solutionSteps:undefined, ...one }, two, subject);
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

type RewriteScope = {
  assigned: boolean; subject: string; title: string; requirements: string[];
  primaryPageId: string; pages: unknown[]; familyRules?: unknown[];
};
const missingOriginal = /^原答:(?:本页)?(?:未见|未拍到|未提供)(?:\(仅拍到订正页\))?\n订正:([\p{Script=Han}]{2,8})$/u;
const onlySourceDoubt = /^(?:本页)?(?:未见|缺少|没有提供)(?:原题|原答|原作答)(?:(?:及|和|、|与)(?:原答|原作答|原题))?[，,。](?:无法|不能|难以)(?:确认|判断|核实)(?:该)?订正(?:词语|内容)?是否(?:与原题|与原答)?(?:对应|一致|匹配)[。.]?$/u;
const rewriteWord = (s: string) => missingOriginal.exec(s.normalize("NFKC").replace(/[ \t\r]/gu, "").trim())?.[1];

// Same transcription does not imply correct spelling. It only rules out an OCR
// conflict caused by the wording of the missing-original placeholder.
export function sameRewriteWord(source: RewriteScope, first: Question, second: Check) {
  if (source.subject !== "语文" || !source.assigned || !isCorrectionAssignment(source.title, source.requirements)
    || first.id !== second.questionId || !/词语|成语|生字/.test(first.question)) return null;
  const word = rewriteWord(first.studentAnswer);
  return word && word === rewriteWord(second.studentAnswer) ? word : null;
}

export function verifiedRewriteSpelling(source: RewriteScope, first: Question, second: Check): GradedQuestion | null {
  const word = sameRewriteWord(source, first, second);
  if (!word || source.pages.length !== 1 || source.familyRules?.length ||
    !/订正书写|订正字形|重写的字形/.test(first.question) ||
    /原题|原答|原文|原词|词表|拼音|对照|对应|匹配|逐一|查漏|听写|默写|造句|组词|翻译|选词|填空|遍数|[两三四五\d]遍/.test(
      [source.title, ...source.requirements, first.question].join("").replace(/\s+/gu, ""))) return null;
  if (first.kind !== "objective" || second.kind !== "objective" ||
    first.verdict !== "correct" || first.confidence !== "high" || first.expectedAnswer.trim() !== word ||
    second.verdict !== "uncertain" || second.confidence === "low" || second.expectedAnswer.trim() ||
    !onlySourceDoubt.test(second.explanation.replace(/\s+/gu, ""))) return null;
  // A mark alone, an unreadable glyph or a guess about the original never suffices.
  if (first.evidence.length !== 1 || first.evidence[0].fileId !== source.primaryPageId) return null;
  const excerpt = first.evidence[0].excerpt;
  if (!excerpt.includes(word) || !/旁有红色对勾|旁有红勾|旁有红色[✓√]/u.test(excerpt) ||
    /不清|模糊|遮挡|疑|不确定|可能|叉|涂改|错字|看不出|无法|未辨|不明|未见/.test(excerpt + first.explanation)) return null;
  return { ...first, verification: "agreed", explanation: "订正词「" + word + "」书写正确。仅核对本页字形。" };
}
