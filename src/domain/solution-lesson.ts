import { practiceExplanation } from "./practice-explanation";

export type LessonTarget =
  | {source:"homework"; runId:string; id:string}
  | {source:"mistake"|"exam"; id:string}
  | {source:"practice"|"room"; sheet:string; id:string};

export type LessonResult = {steps:string[]} | {missing:string};

// Verdict text, parental corrections and the answer itself are not worked solutions.
export function usableMethod(value:string|undefined,answer:string) {
  const text=practiceExplanation(value||"").trim();
  const compact=(s:string)=>s.replace(/^(?:参考答案|答案|应填|解题思路|解析|答)(?:是|为)?[：:\s]*/u,"").replace(/[\s。！]+/gu,"");
  if(!text || compact(text)===compact(answer) || compact(text).length<5 ||
    /^(?:家长核对|家长确认|受家长委托|暂未|未提供|暂无|略|见答案|详见|答案正确|答案错误|原因待确认|请对照原卷|请仔细审题|请重新作答|请认真读题|先订正这道题)/u.test(text))return "";
  return text;
}

export function methodLines(text:string) {
  const lines=text.split(/\n+/u).map(s=>s.trim()).filter(Boolean);
  if(lines.length===1&&text.length>42){
    const sentences=text.split(/(?<=[。！？])\s*/u).filter(Boolean);
    if(sentences.length>1&&sentences.length<=6)return sentences;
  }
  const numbered=lines.every((s,i)=>s.startsWith((i+1)+"、") || s.startsWith((i+1)+". "));
  return lines.map(line=>numbered?line.replace(/^\d+(?:、|\. )\s*/u,""):line);
}

export const lessonInstruction="为每道错题（包括已作答但答错、部分答错和明确求助）写独立的解题思路。用孩子能读懂的短句，先指出题中哪个条件有用、为什么，再分步示范，最后教孩子核对。多小题逐个标明小题或空号。数学写算式和单位，最值题解释为何不能更优；语文用原文依据或字形、词义辨析；英语用具体语境、语法或读音对照。不要只报答案、重复点评、猜测错因或给空泛建议。不要输出编号以外的内部标识。";
