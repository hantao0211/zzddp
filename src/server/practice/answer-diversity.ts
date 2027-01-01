// Compare the work required of the student, not the count of distinct answer keys.
export const diversityRule = "整卷交叉检查，含各小题。不要在不同题反复要求写同一个词语、短语或句子，即使题型或情境不同。避免另一题的题干、选项、近似错字直接提示答案。同一来源可换考点角度或换同难度材料，不超出已学范围。选择序号、判断结果、无关算式的数值偶合不算重复。";
export const verifyDiversity = diversityRule+"独立解完各题后横向对照。发现重复考答或互相泄题，保留合适的一题，在需要替换的题号标 correct=false、issue=question，并注明和哪一题冲突。";

type Draft = {subject:string; questions:{id:string;answer:string}[]};

// Only unambiguous written answers get a hard veto. Leave semantic overlap,
// homophones, single characters and common function words to the verifier.
function writtenAnswers(subject:string, answer:string) {
  if(subject!=="语文" && subject!=="英语")return [];
  return answer.normalize("NFKC").split(/[;\n]/u).map(part=>part.trim()
    .replace(/^(?:\(\d+\)|\d+[.、])\s*/u,"")
    .replace(/^(?:参考答案|答案|应填|答)\s*:\s*/u,"")
    .replace(/^[“"'‘「《]+|[”"'’」》。.!?]+$/gu,"").trim()
    .toLowerCase().replace(/\s+/gu,subject==="语文"?"":" "))
    .filter(value=>subject==="语文"
      ? /^\p{Script=Han}{2,}$/u.test(value) && !/^(?:正确|错误|不对|可以|不可以|不能|不是|符合|不符合|无法判断|不正确|不一定)$/u.test(value)
      : /^[a-z][a-z' -]+$/u.test(value) && !/^(?:true|false|yes|no|an|the|to|at|of|on|in|is|are|am|do|did|does|was|were|and|or|it|he|she|we|they|you)$/u.test(value));
}

export function repeatedAnswers(paper:Draft, replacing:ReadonlySet<string>=new Set()){
  const seen=new Map<string,number>();
  const conflicts=new Map<string,number>();
  for(const [index,q] of paper.questions.entries()){
    if(replacing.has(q.id))continue;
    const answers=writtenAnswers(paper.subject,q.answer);
    const earlier=answers.map(a=>seen.get(a)).find(n=>n!==undefined);
    if(earlier!==undefined){
      conflicts.set(q.id,earlier);
      continue; // A replaced question must not force another replacement.
    }
    for(const answer of answers)seen.set(answer,index+1);
  }
  return conflicts;
}
