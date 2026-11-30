import type { GradedQuestion, GradingQuestionSchema, GradingVerificationSchema } from "./grading";
import type { z } from "zod";

type Inspection = z.infer<typeof GradingQuestionSchema>;
type Check = z.infer<typeof GradingVerificationSchema>["checks"][number];

// On a word-copying exercise, one reader may transcribe both copies and the
// other summarize the word. Keep the full transcription and the original evidence.
export function agreedWordCopies(subject: string, primaryPageId: string, first: Inspection, second: Check): GradedQuestion | null {
  if (subject !== "语文" || !/抄(?:写)?[^。！？\n]{0,30}(?:两|二|2)遍/u.test(first.label + " " + first.question)) return null;
  if ([first, second].some(q => q.kind !== "objective" || q.verdict !== "correct" || q.confidence === "low")) return null;
  if (!first.evidence.some(e => e.fileId === primaryPageId)) return null;
  const readings = [first.studentAnswer, second.studentAnswer, first.expectedAnswer, second.expectedAnswer]
    .map(text => text.trim().split(/[，,、\s]+/u));
  const word = readings[0][0];
  if (!/^\p{Script=Han}{1,12}$/u.test(word) || !readings.every(parts => parts.length <= 2 && parts.every(part => part === word))) return null;
  if (readings[0].length + readings[1].length !== 3 || (first.confidence !== "high" && second.confidence !== "high")) return null;
  const notes = [first, second].map(q => q.explanation + " " + q.causeExplanation);
  if (notes.some(note => /看不清|辨不清|不确定|无法确认|少抄|漏抄|只(?:写|抄)了?一遍|疑似|可能有误/u.test(note))) return null;
  return {...first, id:second.questionId, studentAnswer:readings[0].length === 2 ? first.studentAnswer : second.studentAnswer,
    expectedAnswer:word, verification:"agreed", confidence:second.confidence === "medium" || first.confidence === "medium" ? "medium" : "high"};
}
