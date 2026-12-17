import type { z } from "zod";
import type { GradedQuestion, GradingVerificationSchema } from "./grading";
import { blindGradingQuestions } from "./grading-verification";

export const COPY_COLUMN_CHECK = "词语抄写同一行分左右栏时，先按行、栏定位，再逐遍读本栏笔迹。左右读成同一词时回看两处，各自确认，不从邻栏推断答案。";

export function isChineseCopying(subject: string, assignment: string) {
  return subject === "语文" && /抄写|誊写/u.test(assignment);
}

export function copiedWord(text: string) {
  const [word, ...copies] = text.trim().split(/[，,、\s]+/u);
  return /^\p{Script=Han}{1,12}$/u.test(word) && copies.every(copy => copy === word) ? word : "";
}

type Question = Parameters<typeof blindGradingQuestions>[0][number];
type Check = z.infer<typeof GradingVerificationSchema>["checks"][number];
type Reading = { id: string; column: string; first: string; blind: string };

// Different words read first, then one shared blind reading. Only the changed
// column is suspect. Two columns genuinely repeating a word are normal.
export function possibleColumnMixups(pageId: string, questions: Question[], checks: Check[]) {
  const checksById = new Map(checks.map(check => [check.questionId, check]));
  const rows = new Map<number, Reading[]>();
  for (const [index, { locator }] of blindGradingQuestions(questions).entries()) {
    const question = questions[index], check = checksById.get(question.id);
    const place = locator.pages.find(page => page.fileId === pageId && page.column && page.row);
    if (!place?.row || !place.column) continue;
    const first = question.kind === "objective" ? copiedWord(question.studentAnswer) : "";
    const blind = check?.kind === "objective" ? copiedWord(check.studentAnswer) : "";
    const row = rows.get(place.row) ?? [];
    row.push({ column: place.column, id: question.id, first, blind });
    rows.set(place.row, row);
  }
  const suspects = new Set<string>();
  for (const row of rows.values()) {
    if (row.length !== 2) continue;
    const [a, b] = row;
    if (!a.first || !b.first || !a.blind || a.blind !== b.blind) continue;
    if (a.column === b.column || a.first === b.first) continue;
    if (a.first === a.blind) suspects.add(b.id);
    if (b.first === b.blind) suspects.add(a.id);
  }
  return suspects;
}

// A list of several different words cannot independently verify one copied word.
export function readsWholeColumn(question: Question, check: Check) {
  if (!/抄写/u.test(question.label + question.question) || !copiedWord(question.studentAnswer)) return false;
  const words = check.studentAnswer.trim().split(/[、，,；;\s]+/u);
  return new Set(words.filter(word => /^\p{Script=Han}{1,12}$/u.test(word))).size >= 3;
}

export function unresolvedColumn(question: Question): GradedQuestion {
  return {
    ...question, columnLocationUnconfirmed: true, verdict: "uncertain", confidence: "low",
    verification: "uncertain", explanation: "已按行和栏复查，仍未能确认这栏的字词。请对照本题原图查看。",
  };
}
