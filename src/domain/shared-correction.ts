import {practiceExplanation} from "./practice-explanation";
import {practiceTargets} from "./practice-parts";
import type {PracticePart} from "./practice";

export type Slot = Pick<PracticePart,"blank"|"sub"|"verdict"> &
  Partial<Pick<PracticePart,"studentAnswer"|"expectedAnswer"|"confidence"|"explanation">>;
export type SharedCorrection = {blanks:number[]; text:string};

const flexible = /顺序不限|不分先后|可互换|可以交换|答案不唯一|任意|任选|不同填法|举例/;
const token = /^(?:-?\d+(?:\.\d+)?|[a-zA-Z]{1,20}|[\u4e00-\u9fff]{1,10})$/u;

// Only describe equal values when the printed equation actually has this
// structure. A reversed pair in a subtraction, for instance, changes the value.
function associative(text:string, expected:string[]){
  const stem=text.normalize("NFKC").replace(/\s/g,"");
  const equation=/(?:^|[：:,，。])\((\d{1,6})([+×])(\d{1,6})\)\2(\d{1,6})=\1\2\(_{2,}\2_{2,}\)[。.]?$/.exec(stem);
  if(!equation || !stem.includes("结合律") || expected.length!==2 ||
    expected[0]!==equation[3] || expected[1]!==equation[4])return;
  const [,a,op,b,c]=equation;
  const order=[a,b,c].join("、");
  return "按你的填法，得数也一样。不过，"+b+"和"+c+"换了位置，这一步用到了交换律。题目只让用结合律，只能改变先算哪两个数。"+
    "先按"+order+"的顺序读一遍，再给后两个数加括号，写成"+a+op+"（"+b+op+c+"）。";
}

// Consume only confirmed positions within ONE subquestion. Never change
// the readings, marks or score, or infer a child's motivation.
export function sharedCorrections(question:string, slots:readonly Slot[]):SharedCorrection[]{
  if(slots.length<2 || slots.some((p,i)=>p.sub!==slots[0].sub || p.blank!==i+1))return [];
  const wrong=slots.filter(p=>p.verdict==="wrong" && p.confidence!=="low" &&
    p.studentAnswer?.trim() && p.expectedAnswer?.trim() && p.studentAnswer.trim()!==p.expectedAnswer.trim());
  if(wrong.length<2)return [];
  const blanks=wrong.map(p=>p.blank);
  const expected=wrong.map(p=>p.expectedAnswer!.trim());
  const written=wrong.map(p=>p.studentAnswer!.trim());
  const reversed=!flexible.test(question) && new Set(expected).size===expected.length &&
    expected.every(v=>token.test(v)&&written.includes(v)) &&
    slots.every(p=>p.verdict==="correct"||wrong.includes(p));
  if(reversed && slots.length===2){
    const method=associative(question,expected);
    if(method)return [{blanks,text:method}];
  }
  // New papers can give the same concrete explanation for several related
  // blanks. Independent or unconfirmed answers keep their own notes.
  const groups=new Map<string,number[]>();
  for(const p of wrong){
    const text=practiceExplanation(p.explanation??"").trim();
    if(text.length<8 || /^(?:答案|作答)?(?:不正确|错误|有误)[，。！]/.test(text))continue;
    const positions=groups.get(text)??[];
    positions.push(p.blank);
    groups.set(text,positions);
  }
  const notes=[...groups].filter(([,positions])=>positions.length>1).map(([text,blanks])=>({text,blanks}));
  if(notes.length || !reversed)return notes;
  // Independent swaps in a longer list must not be presented as one mistake.
  const seen=new Set<number>();
  for(let i=0;i<wrong.length;i++){
    if(seen.has(i))continue;
    const cycle:number[]=[];
    for(let j=i;!seen.has(j);j=expected.indexOf(written[j])){
      seen.add(j);
      cycle.push(j);
    }
    cycle.sort((a,b)=>a-b);
    const order=cycle.map(j=>expected[j]).join("、");
    notes.push({blanks:cycle.map(j=>blanks[j]),text:"这几项都写到了，但位置"+(cycle.length===2?"填反":"填乱")+
      "了。按题目从左到右对照，这几空依次填"+order+"。"});
  }
  return notes;
}

// Historical homework and exam records store a flat answer. Only consider
// a single, clearly delimited list when the item is already confirmed wrong.
export function listCorrection(question:string,student:string,reference:string){
  const positions=practiceTargets(question);
  if(positions.length<2 || positions.some(p=>p.sub!==0) || flexible.test(question))return;
  const split=(s:string)=>s.trim().split(/\s*[,，、；;]\s*/);
  const actual=split(student), key=split(reference);
  if(actual.length!==positions.length||key.length!==positions.length||
     ![...actual,...key].every(v=>token.test(v)))return;
  const notes=sharedCorrections(question,positions.map((p,i)=>({...p,studentAnswer:actual[i],expectedAnswer:key[i],
    verdict:actual[i]===key[i]?"correct":"wrong"})));
  return notes.length===1?notes[0]:undefined;
}
