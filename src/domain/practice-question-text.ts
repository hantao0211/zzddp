/** Keep authored line breaks and recover structure in older, single-line questions. */
export function formatPracticeQuestionText(question: string): string {
  const text = question.replace(/\r\n?/g, "\n").trim();
  const choices = [...text.matchAll(/(^|[\n\t \u3000])([A-H][.．、])(?=[\t \u3000]+\S)/g)];
  const hasChoices = choices.some((choice, index) =>
    choice[2][0] === "A" && choices[index + 1]?.[2][0] === "B");

  const formatted = (hasChoices ? text.replace(/[\t \u3000]+([A-H][.．、])(?=[\t \u3000]+\S)/g, "\n$1") : text)
    .replace(/[\t \u3000]+([（(]\d{1,2}[）)])(?=[\t \u3000]+\S)/g, "\n$1")
    .replace(/(?:^|\n)?[\t \u3000]*(作答区|答题区|你的答案|请作答)[：:][\t \u3000]*/g, "\n$1：")
    .replace(/\n(?:[\t \u3000]*\n){2,}/g, "\n\n")
    .trim();
  return removeRedundantAnswerArea(formatted);
}


const blankPosition = /[_＿]{2,}|[（(][ \t\u3000]*[）)]/gu;
const subquestion = /\n(?=[ \t\u3000]*[（(]\d{1,2}[）)])/u;
const blankCount = (text: string) => [...text.matchAll(blankPosition)].length;
/** A reference to a method/step is different from a request to write one. */
export function requiresWrittenWorking(text: string): boolean {
  if (/\b(?:show\s+(?:your\s+)?(?:work(?:ing)?|steps?)|explain\s+(?:why|how|your|the)|give\s+(?:a|your)\s+reason|draw\s+(?:a|an|the)|sketch\s+(?:a|an|the)|justify|prove)\b/iu.test(text)) return true;
  return /(?:写出|写下|列出|展示|保留|给出|记录|说明|解释)[^\n。！？]{0,16}(?:过程|步骤|理由|原因|方法)|列式|竖式|脱式|验算|解方程|说明理由|解释原因|写一段|写几句|写一写|仿写|作文|用自己的话|画(?:出|图|圆|线|一[个条幅])|作图|绘制/u.test(text);
}
function onlyAnswerSlots(text: string): boolean {
  return blankCount(text) > 0 && /^[\s，,；;。.!！?？：:]*$/u.test(text.replace(blankPosition, ""));
}
/** Remove only blank-only answer rows whose own subquestion already has a writing position. */
function removeRedundantAnswerArea(text: string): string {
  const headings = [...text.matchAll(/(?:^|\n)(作答区|答题区|你的答案|请作答)[：:]/gu)];
  const heading = headings.at(-1);
  if (!heading) return text;
  const body = text.slice(0, heading.index).trimEnd(), tail = text.slice(heading.index! + heading[0].length).trim();
  const groups = body.split(subquestion);
  const numbered = groups.map(group => /^[ \t\u3000]*[（(](\d{1,2})[）)]([\s\S]*)$/u.exec(group)).filter(match => match !== null);
  if (onlyAnswerSlots(tail)) {
    const targets = numbered.length ? numbered.map(match => match[2]) : [body];
    return !requiresWrittenWorking(body) && targets.every(target => blankCount(target) > 0) && blankCount(body) >= blankCount(tail) ? body : text;
  }
  // Answer rows may be stored on one line with no space between the number and blank.
  const rows = tail.split(/[\n\t \u3000]+(?=[（(]\d{1,2}[）)])/u), parsed = rows.map(row => /^[ \t\u3000]*[（(](\d{1,2})[）)]([\s\S]*)$/u.exec(row));
  if (parsed.some(row => !row || !onlyAnswerSlots(row[2]))) return text;
  const seen = new Set<string>();
  if (parsed.some(row => { const key = row![1]; if (seen.has(key)) return true; seen.add(key); return false; })) return text;
  const intro = numbered.length && !/^[ \t\u3000]*[（(]\d/u.test(groups[0]) ? groups[0] : "";
  if (requiresWrittenWorking(intro)) return text;
  const kept = rows.filter((_, index) => {
    const row = parsed[index]!, targets = numbered.filter(target => target[1] === row[1]);
    return targets.length !== 1 || requiresWrittenWorking(targets[0][2]) || blankCount(targets[0][2]) < blankCount(row[2]);
  });
  if (kept.length === rows.length) return text;
  return kept.length ? body + "\n" + heading[1] + "：\n" + kept.join("\n") : body;
}
