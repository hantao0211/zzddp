import type { GradedQuestion, GradingReading } from "./grading";

type Reading = Pick<GradingReading, "studentAnswer" | "expectedAnswer" | "verdict" | "confidence">;

// Require explicit row numbers and ordered cells, including units. In particular
// a diagonal stroke is not a zero, a blank, a division sign or a generic wildcard.
function table(text: string, reference: boolean) {
  const rows = text.normalize("NFKC").trim().replace(/。$/u,"").split(/[;\n]/u);
  if (rows.length < 2 || rows.length > 20) return;
  const cells: string[][] = [];
  for (const [i,row] of rows.entries()) {
    const match = /^第([一二三四五六七八九十]|\d{1,2})行\s*:\s*(.+)$/u.exec(row.trim());
    if (!match || (Number(match[1]) || "零一二三四五六七八九十".indexOf(match[1])) !== i+1) return;
    const values = match[2].split(/[,、]/u).map(cell => {
      const v = cell.trim();
      if (reference ? /^无整数(?:解|辆数方案|方案)$/u.test(v) : /^(?:\/|斜线|斜杠)$/u.test(v)) return "/";
      return /^\d{1,9}[\u4e00-\u9fff]{0,3}$/u.test(v) ? v : "";
    });
    if (!values.every(Boolean) || values.length < 2 || i && values.length !== cells[0].length) return;
    cells.push(values);
  }
  return cells;
}

export function sameEnumerationTable(q: GradedQuestion, first: Reading, second: Reading) {
  if (q.kind !== "objective" || !/下表|表格/u.test(q.question) ||
      ![first,second].every(r=>r.confidence==="high" && r.verdict==="correct")) return false;
  const cells = table(first.studentAnswer,false);
  if (!cells || cells.flat().length !== q.sourcePartLabels.length || !cells.flat().includes("/") ||
      !cells.some(row=>!row.includes("/"))) return false;
  return [table(second.studentAnswer,false),table(first.expectedAnswer,true),table(second.expectedAnswer,true)]
    .every(other=>JSON.stringify(other)===JSON.stringify(cells));
}

// Three independent readings may disagree about a final digit. Grade only an
// independently verifiable false equality in the common, uncorrected work.
function planSteps(text:string) {
  const [work,answer,...extra] = text.replace(/(^|[;；])\s*[①-⑳]/gu,"$1").normalize("NFKC").split(/答\s*:/u);
  if (!answer || extra.length || /改|划|草稿|更正|舍去|排除|不对|错误|作废|验证|尝试|举例|未辨|看不清/u.test(text)) return;
  const rows = work.trim().replace(/^\d+\s*[-+×÷]\s*\d+\(未写结果\)\s*;\s*/u,"").replace(/;$/u,"").split(";");
  if (rows.length < 2 || rows.length > 12) return;
  const steps = [];
  for (const row of rows) {
    const match = /^(\d{1,5})×(\d{1,5})\+(\d{1,5})×(\d{1,5})=(\d{1,10})(\([\u4e00-\u9fff]{1,3}\))?$/u.exec(row.trim().replace(/\s*([×+=])\s*/gu,"$1"));
    if (!match) return;
    const [,a,b,c,d,r] = match;
    steps.push({line:match[0], actual:Number(a)*Number(b)+Number(c)*Number(d), written:Number(r)});
  }
  return steps;
}

export function sharedPlanError(q:GradedQuestion, readings:readonly Reading[]):GradedQuestion | undefined {
  if (q.kind!=="objective" || q.familyReview || readings.length!==3 || !/各有多少|各有几|各需要多少/u.test(q.question)
      || /判断|举例|错误|订正|改错|对不对|是否|试算|反例|对吗/u.test(q.question)) return;
  const reference = readings[0].expectedAnswer.normalize("NFKC").trim().replace(/。$/u,"");
  if (!/\d/u.test(reference) || /待定|不清|存疑|未辨|未知|不确定|无法/u.test(reference) || !readings.every(r=>r.verdict==="wrong" && r.confidence==="high" &&
      r.expectedAnswer.normalize("NFKC").trim().replace(/。$/u,"")===reference)) return;
  const steps = planSteps(readings[0].studentAnswer);
  if (!steps || !readings.slice(1).every(r=>JSON.stringify(planSteps(r.studentAnswer))===JSON.stringify(steps))) return;
  const index = steps.findIndex(step=>step.actual!==step.written);
  if (index<0) return;
  const error = steps[index];
  return {...q, studentAnswer:steps.map(s=>s.line).join("；"), expectedAnswer:reference,
    verdict:"wrong", verification:"agreed", confidence:"high",cause:"原因待确认",causeExplanation:"",
    explanation:"第"+(index+1)+"式 "+error.line.split("=")[0]+" 应得 "+error.actual+"，写成了 "+error.written+"。这里只按三轮都读到的算式判定，答句中读法不同的字不另判错。",
    nextStep:"逐一验算每种方案是否满足题目中的全部条件。"};
}
