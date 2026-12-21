import type { PracticePart } from "./practice";
import { formatPracticeQuestionText } from "./practice-question-text";

export type PartPosition = Pick<PracticePart, "sub" | "blank">;

export function partLabel({ sub, blank }: PartPosition) {
  return (sub ? "（" + sub + "）" : "") + (blank ? "第" + blank + "空" : "");
}

const slot = /[_＿]{2,}|[（(][ \t　]*[）)]|□/gu;
const slots = (text: string) => text.match(slot)?.length ?? 0;

function singleCalculation(text: string) {
  // Only plain ruled lines after a single expression are workspace.
  const working = /\n\s*(?:计算过程|演算过程|解题过程)[：:]\s*[_＿]{2,}(?:[ \t]*\n[ \t]*[_＿]{2,})+\s*$/u.exec(text);
  if (!working) return false;
  const prompt = text.slice(0, working.index).trim();
  const lines = prompt.split("\n");
  const expression = lines.pop()!.trim();
  if (lines.some(line => /\d\s*[＋+−×÷*/-]/u.test(line))) return false;
  return !slots(prompt) && /^[\d.＋+−×÷*/()（） \t-]+$/u.test(expression) &&
    /\d\s*[＋+−×÷*/-]/u.test(expression);
}

export function practiceTargets(question: string): PartPosition[] {
  return practiceLayout(question).targets;
}

// A known single response also constrains the fallback for open-ended tasks.
export function practiceLayout(question: string): { targets: PartPosition[]; singleResponse: boolean } {
  const text = formatPracticeQuestionText(question);
  const groups = [...text.matchAll(/[（(](\d{1,2})[）)]|[①-⑳]|(?:^|\n)[ \t]*(\d{1,2})[、．]/gu)];
  const numbers = groups.map(m => Number(m[1] || m[2] || m[0].normalize("NFKC")));
  const numbered = groups.length >= 2 && numbers.every((n, i) => n === i + 1);
  const stem = text.slice(0, groups[0]?.index);
  const firstSlot = stem.matchAll(slot).next().value;
  const countOptions = numbered && firstSlot && slots(text) === 1 &&
    /^\s*[种项个条句组道]/u.test(stem.slice(firstSlot.index! + firstSlot[0].length)) &&
    !/分别(?:作答|判断|说明)|逐[个项条]判断/u.test(stem);
  if (countOptions || (!groups.length && singleCalculation(text))) return { targets: [], singleResponse: true };

  function positions(body: string, sub: number) {
    const count = slots(body);
    return count ? Array.from({ length: count }, (_, i) => ({ sub, blank: i + 1 })) : [{ sub, blank: 0 }];
  }
  const targets = numbered
    ? groups.flatMap((m, i) => positions(text.slice(m.index! + m[0].length, groups[i + 1]?.index), numbers[i]))
    : positions(text, 0);
  return { targets: targets.length > 1 ? targets : [], singleResponse: false };
}
