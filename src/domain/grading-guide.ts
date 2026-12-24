import { blankCount, numericSlots } from "./grading-decision";
import type { GradedQuestion } from "./grading";

// Only split positional, integer answers with an unambiguous one-to-one match.
// A different spelling of a fraction is not evidence of a wrong answer.
export function gradedSlots(q: GradedQuestion) {
  if (q.kind !== "objective" || q.verification !== "agreed" || !["correct","wrong"].includes(q.verdict) ||
      /任意|任选|顺序不限|不分先后|答案不唯一|举例|写出一种|不同填法/.test(q.question)) return;
  const written = numericSlots(q.studentAnswer), key = numericSlots(q.expectedAnswer);
  if (!written || !key || written.length !== key.length || written.length !== blankCount(q.question) ||
      ![...written,...key].every(s=>/^(?:0|-?[1-9]\d*)$/.test(s))) return;
  const slots = written.map((answer,i)=>({answer, expected:key[i], correct:answer===key[i]}));
  if (slots.every(slot=>slot.correct) === (q.verdict==="correct")) return slots;
}

export function separateWorking(text:string) {
  // Keep free text intact. Break only at explicit numbered steps and the answer line.
  return text.replace(/([；;。])\s*(?=[①-⑳]|答[：:])/gu,"$1\n");
}

// For older full-capacity exercises reconstruct the method only if the entire
// recorded key agrees with independent enumeration. Never change a verdict.
export function capacityGuide(q:GradedQuestion) {
  if (q.familyReview || q.kind!=="objective" || q.verification!=="agreed" ||
      !["correct","wrong","blank"].includes(q.verdict)) return;
  const stem=q.question.replace(/\s/g,"");
  const match=/^(\d{1,3})人(?:去|要|去公园)?(?:坐|乘|租)(船|车)[，,。]大\2(?:限坐|可坐|能坐|坐)(\d{1,2})人[，,、]小\2(?:限坐|可坐|能坐|坐)(\d{1,2})人[，,。](?:如果)?每(?:条|辆)(?:\2)?都坐满[，,。](?:那么)?(?:可以|有几种|能|应该)?(?:怎样|怎么)?租\2[？?。]?$/.exec(stem);
  if (!match) return;
  const [,amount,noun,a,b]=match;
  const total=Number(amount), large=Number(a), small=Number(b), unit=noun==="船"?"条":"辆";
  if (!small || large<=small || total<large || total/large>30) return;
  const pairs=[];
  for (let i=0; i*large<=total; i++) {
    const rest=total-i*large;
    if (rest%small===0) pairs.push({i,j:rest/small,rest});
  }
  if (pairs.length<2 || pairs.length>6) return;
  const key=q.expectedAnswer.replace(/\s/g,"").replace(/[。.]$/,"").split(/[；;]或?/);
  if (key.length!==pairs.length || !pairs.every(({i,j})=>key.includes("大"+noun+i+unit+"、小"+noun+j+unit))) return;
  const sample=pairs[Math.floor(pairs.length/2)];
  const method="大"+noun+"从 0 "+unit+"开始，一次加 1 "+unit+"。用剩下的人数除以 "+small+"，能整除就能坐满。";
  const example="比如大"+noun+"租 "+sample.i+" "+unit+"，还剩 "+total+" − "+large+" × "+sample.i+" = "+sample.rest+" 人，需要 "+sample.rest+" ÷ "+small+" = "+sample.j+" "+unit+"小"+noun+"。";
  const checks=checkedSums(q.studentAnswer,total,large,small);
  const statements=checks && q.verdict==="wrong" ? checkStatements(checks.sentence,noun,unit,large,small,total) : undefined;
  return {method:method+"\n"+example, answers:key.join("\n"), checks, statements};
}

function checkedSums(text:string,total:number,large:number,small:number) {
  const parts=text.split(/[；;]\s*答[：:]/);
  if (parts.length!==2 || !parts[1]) return;
  const lines=parts[0].split(/[；;]/);
  const sums=[];
  for (const line of lines) {
    const m=/^[①-⑳]?(\d{1,3})×(\d{1,3})\+(\d{1,3})×(\d{1,3})=(\d{1,3})(?:\(人\))?$/.exec(line.replace(/\s/g,"").replace("（人）","(人)"));
    if (!m) return;
    const [a,b,c,d,n]=m.slice(1).map(Number);
    if (n!==total || !(a===large || b===large) || !(c===small || d===small) || a*b+c*d!==n) return;
    sums.push(line.trim());
  }
  return {sums, sentence:parts[1]};
}


// Compare only affirmative, fully parsed pairs. An inequality shows that
// this pair cannot work, not which digit the child intended to write.
function checkStatements(sentence:string,noun:string,unit:string,large:number,small:number,total:number) {
  const lines=sentence.match(/[^。；;]+[。；;]?/g);
  if (!lines || lines.join("")!==sentence) return;
  const pair=new RegExp("^(?:还?可以)?大"+noun+"租?(\\d{1,3})"+unit+"[，、,]小"+noun+"租?(\\d{1,3})"+unit+"[。；;]?$");
  const results=[];
  for (const line of lines) {
    const m=pair.exec(line.replace(/\s/g,""));
    if (!m) return;
    const seats=Number(m[1])*large+Number(m[2])*small;
    results.push({line,seats,correct:seats===total});
  }
  return results;
}
