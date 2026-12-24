import {methodLines,usableMethod} from "./solution-lesson";
import type { GradedQuestion } from "./grading";
import { isHelpQuestion } from "./homework-help";

type Step = { title?: string; text: string };
type Guide = { answer: string; steps: Step[]; start?: string };

// Use only plain, full-price ticket problems. Check the recorded answer against
// both limits before reconstructing a worked example for a legacy card.
function ticketGuide(stem:string, key:string): Guide | undefined {
  const text=stem.normalize("NFKC").replace(/\s+/gu,"");
  const match=/(?:一共|共)?准备了(\d{1,5})元用于购买门票。已知[^。:，,\d]{0,12}门票价格为:成人票每张(\d{1,4})元,学生票每张(\d{1,4})元。(?:为了确保安全,)?需要老师陪同,(?:学校规定)?1名老师最多带(\d{1,2})名学生。(?:在这样的预算和规定下,)?最多可以有几名老师和几名学生参加\?(?:请写出你的方案并说明理由。?)?$/u.exec(text);
  if (!match || /[0-9零一二三四五六七八九十百千万]|免|优惠|折扣|至少|至多|限|另|必须|只能|费用|车费|减免/u.test(text.slice(0,match.index))) return;
  const [money,adult,student,limit]=match.slice(1).map(Number);
  if (!limit || !student || adult<=student || money<adult+student) return;
  const options=[];
  for (let teachers=1;teachers<=Math.floor((money-student)/adult);teachers++) {
    const left=money-teachers*adult;
    const affordable=Math.floor(left/student), capacity=teachers*limit;
    const pupils=Math.min(affordable,capacity);
    options.push({teachers,left,affordable,capacity,pupils,total:teachers+pupils});
    // Once the budget binds, replacing a student by a teacher costs more.
    if (affordable<=capacity) break;
    if (teachers>=4) return;
  }
  const best=options.reduce((a,b)=>a.total>b.total?a:b);
  if (best.teachers<2 || best.teachers>4 || best.left%student || best.affordable>best.capacity) return;
  const {teachers,pupils,total}=best;
  const answer=key.normalize("NFKC").replace(/\s+/gu,"").replace(/[。.]+$/u,"");
  if (answer!=="老师"+teachers+"名,学生"+pupils+"名" && answer!==teachers+"名老师,"+pupils+"名学生") return;
  const steps:Step[]=options.slice(0,teachers).map(o=>{
    const title=`安排 ${o.teachers} 名老师，能去几人？`;
    const teacherCost=o.teachers===1 ? String(adult) : `${o.teachers} × ${adult}`;
    const left=`先买老师的票，还剩 ${money} − ${teacherCost} = ${o.left} 元。`;
    const affordable=o.left%student ? `最多能买 ${o.affordable} 张学生票。` : `能买 ${o.left} ÷ ${student} = ${o.affordable} 张学生票。`;
    const rule=o.capacity<o.affordable
      ? `但 ${o.teachers} 名老师最多带 ${o.capacity} 名学生，一共只能去 ${o.total} 人。`
      : `${teachers} 名老师最多能带 ${teachers} × ${limit} = ${o.capacity} 名学生，带 ${pupils} 名符合规定。加上老师，共 ${total} 人。`;
    return {title,text:left+affordable+"\n"+rule};
  });
  const next=total+1, required=Math.ceil(next/(limit+1)), others=next-required;
  const cost=required*adult+others*student;
  if (cost<=money || required!==teachers) return;
  steps.push({title:"能不能再多去 1 人？",text:(required-1)+" 名老师最多只能让 "+(required-1)*(limit+1)+" 人参加。想去 "+next+" 人，至少得有 "+required+" 名老师。\n老师票比学生票贵，最省钱也要 "+required+" × "+adult+" ＋ "+others+" × "+student+" = "+cost+" 元，超过了 "+money+" 元。"});
  return {start:"先从 1 名老师试起。每次都要看两件事：钱够不够，老师能不能带这么多学生。",steps,
    answer:teachers+" 名老师和 "+pupils+" 名学生，最多 "+total+" 人。"};
}

export function helpGuide(q:GradedQuestion, method?:string): Guide | undefined {
  if (isHelpQuestion(q)) return wrongGuide(q,method);
}

export function wrongGuide(q:GradedQuestion, method?:string): Guide | undefined {
  if (q.verdict!=="wrong" || q.kind!=="objective" || q.verification!=="agreed" || !q.expectedAnswer.trim()) return;
  const original=q.expectedAnswer.trim();
  const parts=/^(.{1,120}?)(?:[。；;]\s*|\n\s*)(?:理由|解题思路|解析|解法|分析)[：:]\s*(.+)$/su.exec(original);
  const answer=parts?.[1].trim() || original;
  const tickets=ticketGuide(q.question,answer);
  if (tickets) return tickets;
  const source=[method,!q.familyReview?q.solutionSteps:undefined,parts?.[2]].map(t=>usableMethod(t,answer)).find(t=>t && t!==original);
  if (!source) return;
  return {answer, steps:methodLines(source).map(text=>({text}))};
}
