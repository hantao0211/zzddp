import type { GradedQuestion, GradingQuestionSchema, GradingVerificationSchema } from "./grading";
import type { z } from "zod";

type Inspection = z.infer<typeof GradingQuestionSchema>;
type Check = z.infer<typeof GradingVerificationSchema>["checks"][number];

function wordList(text: string) {
  const words = text.normalize("NFKC").trim().split(/\s*[/、,]\s*/u);
  return words.every(word => /^[a-zA-Z]+(?:[-'][a-zA-Z]+)*$/.test(word)) ? words : [];
}

function correctedWords(value: string) {
  const text = value.normalize("NFKC").trim();
  const match = /^([a-zA-Z'-]+)\s*\(\s*订正\s*:\s*([^()]+)\s*\)$/u.exec(text)
    ?? /^([a-zA-Z'-]+)\s*\(原(?:答|写)?\)\s*[;,]\s*([^()]+?)\s*\(订正\)$/u.exec(text);
  if (!match) return null;
  const corrected = wordList(match[2]);
  return corrected.length ? { original:match[1], corrected } : null;
}

function targets(value: string) {
  // Only strip an explicit list of accepted spellings. Uncertainty notes carry evidence.
  const text = value.normalize("NFKC").trim();
  const optional = /^([^()]+)\(([A-Za-z/'或、\s-]+)均可\)$/u.exec(text);
  const words = wordList(optional ? optional[1] : text);
  if (optional && wordList(optional[2].replace(/或/g,"/")).sort().join("/") !== [...words].sort().join("/")) return [];
  return words;
}

/** Both independent reads must identify the same original and a documented target. */
export function agreedDictationCorrection(subject: string, primaryPageId: string, first: Inspection, second: Check): GradedQuestion | null {
  if (subject !== "英语" || !/默写|听写/.test(first.label + first.question)) return null;
  if ([first, second].some(q=>q.kind !== "objective" || q.verdict !== "wrong" || q.confidence !== "high")) return null;
  const a = correctedWords(first.studentAnswer), b = correctedWords(second.studentAnswer);
  if (!a || !b || a.original !== b.original) return null;
  const reference = targets(first.expectedAnswer);
  if (!reference.length || [...reference].sort().join("/") !== targets(second.expectedAnswer).sort().join("/")) return null;
  if (reference.includes(a.original) || [...a.corrected, ...b.corrected].some(w=>!reference.includes(w))) return null;
  const set = (words: string[]) => [...new Set(words)].sort().join("/");
  if (set(a.corrected) !== set(b.corrected)) return null;
  const documented = first.evidence.some(e => {
    const marker = e.fileId === primaryPageId ? /(?:原词|目标词|指定词|词表)\s*[:：]?\s*/u : /(?:原词|目标词|指定词|词表|默写|听写)\s*[:：]?\s*/u;
    const following = e.excerpt.split(marker)[1]?.replace(/^(?:第\s*)?\d*\s*(?:词|项|题)?[.:：、\s]*/u, "");
    const printed = following?.match(/^[a-zA-Z'-]+(?:\s*[/、或]\s*[a-zA-Z'-]+)*/u)?.[0];
    return !!printed && set(wordList(printed.replace(/或/g,"/"))) === set(reference);
  });
  if (!documented) return null;
  return { ...first, id:second.questionId, verification:"agreed", verdict:"wrong", confidence:"high",
    dictationCorrection:[...new Set(a.corrected)].join("、"),
    explanation:"原答「" + a.original + "」拼写错误，已订正为「" + [...new Set(a.corrected)].join("、") + "」。" };
}
