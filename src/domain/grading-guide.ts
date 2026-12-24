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
  if (q.familyReview?.correction.trim() || q.kind!=="objective" || q.verification!=="agreed" ||
      !["correct","wrong","blank"].includes(q.verdict)) return;
  const stem=q.question.replace(/\s/g,"");
  const match=/^(\d{1,3})人(?:去|要|去公园)?(?:坐|乘|租)(船|车)[，,。]大\2(?:限坐|可坐|能坐|坐)(\d{1,2})人[，,、]小\2(?:限坐|可坐|能坐|坐)(\d{1,2})人[，,。](?:如果)?每(?:条|辆)(?:\2)?都坐满[，,。](?:那么)?(?:可以|有几种|能|应该)?(?:怎样|怎么)?租\2[？?。]?$/.exec(stem);
  if (!match) return packingGuide(q,stem);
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
  const checks=checkedSums(q,total,large,small,"人");
  const statements=checks?.sentence && q.verdict==="wrong" ? checkStatements(checks.sentence,noun,unit,large,small,total,"人") : undefined;
  return {method:method+"\n"+example, answers:key.join("\n"), checks, statements};
}

// Two independent constraints: a fixed number of full containers and a fixed
// total. Derive the unique solution, then require the recorded key to match it.
// The current reviewed transcription is authoritative, never use pre-review steps.
function packingGuide(q:GradedQuestion, stem:string) {
  const match=/^(?:[\p{Script=Han}]{0,10}?(?:买了|有|购入|购买了|共有))?(\d{1,4})([个支本件只颗块袋])([\p{Script=Han}]{1,6})[，,。](?:要|想)?(?:分装|装)(?:在|入|进)大[、,，]?小(?:一共|共)(\d{1,3})个(盒子|盒|箱子|箱|袋子|袋)(?:里|中)?[。，,]每个大\5(?:可|能)?装(\d{1,3})\2\3[，,。]每个小\5(?:可|能)?装(\d{1,3})\2\3[。，,](?:如果)?每个\5都装满[，,。](?:那么)?大[、,，]?小\5各(?:有|要|需要)?(?:多少|几)个[？?。]?$/u.exec(stem);
  if (!match) return;
  const [,amount,unit,item,count,noun,a,b]=match;
  const total=Number(amount), containers=Number(count), large=Number(a), small=Number(b);
  if (!containers || !small || large<=small) return;
  const base=containers*small, extra=total-base, diff=large-small;
  const big=extra/diff, little=containers-big;
  if (!Number.isInteger(big) || big<0 || little<0) return;
  const key=q.expectedAnswer.replace(/\s/g,"").replace(/[。.]$/,"").replace(/[、,]/g,"，");
  if (key!=="大"+noun+big+"个，小"+noun+little+"个" && key!=="小"+noun+little+"个，大"+noun+big+"个") return;
  const method="先把 "+containers+" 个都当成小"+noun+"，能装 "+containers+" × "+small+" = "+base+" "+unit+item+"。每换成一个大"+noun+"，就多装 "+large+" − "+small+" = "+diff+" "+unit+"。\n"
    +"大"+noun+"有（"+total+" − "+base+"）÷ "+diff+" = "+big+" 个，小"+noun+"有 "+containers+" − "+big+" = "+little+" 个。";
  const checks=checkedSums(q,total,large,small,unit,{count:containers,unit:noun[0]});
  const statements=checks?.sentence && q.verdict==="wrong" ? checkStatements(checks.sentence,noun,"个",large,small,total,unit,containers) : undefined;
  return {method,answers:q.expectedAnswer,checks,statements};
}

// Each product can be written either way round. Identify the two capacities
// before treating the other factors as counts, even when the small one comes first.
function counts(a:number,b:number,c:number,d:number,large:number,small:number) {
  const other=(x:number,y:number,size:number)=>x===size?y:y===size?x:undefined;
  for (const [x,y] of [[large,small],[small,large]]) {
    const left=other(a,b,x),right=other(c,d,y);
    if (left!==undefined && right!==undefined) return left+right;
  }
}

function checkedSums(q:GradedQuestion,total:number,large:number,small:number,unit:string,fixed?:{count:number;unit:string}) {
  if (q.verdict==="blank" || /草稿|试算|舍去|排除|作废|划掉|反例|不能这样|订正[：:]/u.test(q.studentAnswer)) return;
  const parts=q.studentAnswer.trim().split(/[；;。\n]\s*(?=答[：:]|答句)/u);
  if (parts.length>2) return;
  const lines=parts[0].replace(/[；;。]$/u,"").split(/[；;。\n]\s*/u);
  if (!lines.length || lines.length>20) return;
  const sums=lines.map(raw=>{
    const line=raw.trim();
    const normalized=line.replace(/^[①-⑳]/u,"").normalize("NFKC").replace(/\s+/gu,"");
    const m=/^(\d{1,4})×(\d{1,4})\+(\d{1,4})×(\d{1,4})=(\d{1,8})(?:\((.)\))?$/u.exec(normalized);
    if (!m || (m[6] && m[6]!==unit)) return {line};
    const [a,b,c,d,written]=m.slice(1,6).map(Number);
    const n=counts(a,b,c,d,large,small);
    if (n===undefined) return {line};
    const actual=a*b+c*d;
    const issues=[];
    if (actual!==written) issues.push("应为"+actual);
    else if (actual!==total) issues.push("共"+actual+unit+"，需"+total+unit);
    if (fixed && n!==fixed.count) issues.push((n<fixed.count?"只有":"共")+n+fixed.unit);
    const correct=!issues.length;
    return {line,correct,note:correct ? fixed ? "正好"+n+fixed.unit : "算对了" : issues.join("，")};
  });
  if (!sums.some(s=>s.note) || (q.verdict==="correct" && sums.some(s=>s.correct===false))) return;
  return {sums,sentence:parts[1]?.replace(/^答[：:]/u,""),hasAnswerLabel:/^答[：:]/u.test(parts[1]??"")};
}

// Compare only affirmative, fully parsed pairs. An inequality shows that
// this pair cannot work, not which digit the child intended to write.
function checkStatements(sentence:string,noun:string,unit:string,large:number,small:number,total:number,itemUnit:string,fixed?:number) {
  const lines=sentence.match(/[^。；;]+[。；;]?/g);
  if (!lines || lines.join("")!==sentence) return;
  const verb=fixed===undefined?"租?":"";
  const pair=new RegExp("^(?:还?可以)?大"+noun+verb+"(\\d{1,3})"+unit+"[，、,]小"+noun+verb+"(\\d{1,3})"+unit+"[。；;]?$");
  const results=[];
  for (const line of lines) {
    const m=pair.exec(line.replace(/\s/g,""));
    if (!m) return;
    const seats=Number(m[1])*large+Number(m[2])*small;
    const n=Number(m[1])+Number(m[2]);
    const note=fixed===undefined ? "共"+seats+itemUnit : n+noun[0]+"，共"+seats+itemUnit;
    results.push({line,seats,note,correct:seats===total && (fixed===undefined || n===fixed)});
  }
  return results;
}
