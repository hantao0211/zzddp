import { formatPracticeQuestionText, requiresWrittenWorking } from "./practice-question-text";

const placeholder = /([_＿]{2,}|[（(][ \t\u3000]*[）)])/gu;
const drawing = /画(?:出|图|圆|线|一[个条幅])|作图|绘制|\b(?:draw|sketch)\s+(?:a|an|the)\b/iu;
const working = /过程|步骤|列式|竖式|简便方法|计算过程|脱式|验算|说明理由|写一段|写几句|写一写|仿写|作文|用自己的话|解答|解方程/;

export function handwritingLayout(question: string, subject: string) {
  const text = formatPracticeQuestionText(question)
    .replace(/[^\S\n]+(?=[（(]\d{1,2}[）)]\s*[^+×÷=)）])/gu, "\n");
  const groups = text.split(/\n(?=[ \t\u3000]*[（(]\d{1,2}[）)])/u);
  const needsWorking = requiresWrittenWorking(groups[0]);
  const needsDrawing = drawing.test(groups[0]);
  return groups.map((group, index) => {
    const parts = group.split(placeholder);
    const segments = parts.map((value, i) => {
      if (i % 2 === 0) return { text: value };
      const parentheses = /^[（(]/.test(value);
      const width = subject === "数学" ? 24 : 38;
      return { text: value, parentheses, width: Math.min(85, Math.max(width, parentheses ? 0 : value.length * 3)) };
    });
    const intro = groups.length > 1 && index === 0 && !/^[（(]\d/.test(group);
    let space = 0;
    if (!intro) {
      const multi = groups.length > 1;
      const workSpace = needsDrawing || drawing.test(group) ? (multi ? 40 : 60) : (multi ? 28 : 42);
      if (parts.length > 1) space = needsWorking || requiresWrittenWorking(group) ? workSpace : 0;
      else if (needsWorking || requiresWrittenWorking(group) || working.test(group)) space = workSpace;
      else if (/选择|判断|\nA[.．、]/.test(group)) space = 8;
      else space = multi ? 20 : 32;
    }
    return { segments, space };
  });
}

// Physical units give the preview, A4 PDF and standalone download the same writing area.
export const handwritingCSS = `
.xb-writing-group { display:block; break-inside:avoid; padding-bottom:var(--work-space); }
.xb-writing-group + .xb-writing-group { margin-top:1.5mm; }
@media print {
  article.xb-worksheet-question, .xb-worksheet-question > :first-child { break-inside:auto; break-after:auto; }
  .xb-worksheet-question .xb-writing-group:first-child:not(:only-child) { break-after:avoid; }
}
.xb-writing-blank { display:inline-block; box-sizing:border-box; max-width:95%; height:7.5mm; margin:0 .5mm; overflow:hidden; vertical-align:baseline; border-bottom:1px solid currentColor; font-size:0; }
`;
