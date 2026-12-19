import type { PracticePart } from "./practice";
import { formatPracticeQuestionText } from "./practice-question-text";

export type PartPosition = Pick<PracticePart, "sub" | "blank">;

export function partLabel({ sub, blank }: PartPosition) {
  return (sub ? "（" + sub + "）" : "") + (blank ? "第" + blank + "空" : "");
}

// Use the printed text, after removing redundant answer lines. Don't count
// equation parentheses or a set of choice options as separate responses.
export function practiceTargets(question: string): PartPosition[] {
  const text = formatPracticeQuestionText(question);
  const groups = [...text.matchAll(/[（(](\d{1,2})[）)]|[①-⑳]|(?:^|\n)[ \t]*(\d{1,2})[、．]/gu)];
  const numbers = groups.map(m => Number(m[1] || m[2] || m[0].normalize("NFKC")));
  const numbered = groups.length >= 2 && numbers.every((n, i) => n === i + 1);
  function positions(body: string, sub: number) {
    const count = body.match(/[_＿]{2,}|[（(][ \t　]*[）)]|□/gu)?.length ?? 0;
    return count ? Array.from({ length: count }, (_, i) => ({ sub, blank: i + 1 })) : [{ sub, blank: 0 }];
  }
  const targets = numbered
    ? groups.flatMap((m, i) => positions(text.slice(m.index! + m[0].length, groups[i + 1]?.index), numbers[i]))
    : positions(text, 0);
  return targets.length > 1 ? targets : [];
}
