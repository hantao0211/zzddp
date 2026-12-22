import {BookOpen, Check, Lightbulb, PenLine, X} from "lucide-react";
import type {ReactNode} from "react";

// Only recognise explicit emphasis, line breaks and phonetic transcriptions.
// Leave HTML, URLs, mathematical operators and unmatched punctuation as text.
const token = /(\*\*[^*\n]+\*\*|\/[a-zA-Zɐ-ʯˈˌːˑ.˞̃θðŋæœ]+\/|[_＿]{2,}[。；，、？]?|[（(][ \t　]*[）)]|□)/gu;
export function QuestionInline({text,slots=false}:{text:string;slots?:boolean}){
  return <>{text.split(token).map((part,i)=>{
    if(i%2===0)return part;
    if(part.startsWith("**"))return <strong key={i}><QuestionInline text={part.slice(2,-2)} slots={slots}/></strong>;
    if(part.startsWith("/"))return /[^a-zA-Z/.]/.test(part)||/^\/[a-z]{1,2}\/$/.test(part)?<span key={i} className="question-ipa">{part}</span>:part;
    if(!slots)return part;
    if(/^[_＿]/.test(part)){
      const rule=part.replace(/[。；，、？]$/,"");
      return <span key={i} className="question-blank"><span className="question-rule" role="img" aria-label="填空"
        style={{width:Math.min(14,Math.max(2,rule.length*.49))+"em"}}>{rule}</span>{part.slice(rule.length)}</span>;
    }
    if(part==="□")return part;
    return <span key={i} className="question-slot">{part[0]}<span>{part.slice(1,-1)}</span>{part.at(-1)}</span>;
  })}</>;
}

export function questionSections(text:string){
  const matches=[...text.matchAll(/^[ \t　]*(?:[（(](\d{1,2})[）)]|([①-⑳])|(\d{1,2})[、．])/gmu)];
  if(matches.length<2||matches.some((m,i)=>Number(m[1]||m[2]?.normalize("NFKC")||m[3])!==i+1))return [];
  return matches.map((m,i)=>({
    number:i+1, start:m.index!,
    body:text.slice(m.index!+m[0].length,matches[i+1]?.index).trim()
  }));
}

function Lines({text}:{text:string}){
  return <>{text.split("\n").map((line,i)=>{
    const english=/^[ \t]*[A-Za-z]/.test(line)&&/[a-z]{2}/i.test(line)&&!/[一-龥]/.test(line);
    return <span key={i} className={english?"question-example":undefined} lang={english?"en":undefined}>
      {i>0&&"\n"}<QuestionInline text={line} slots/>
    </span>;
  })}</>;
}

type Choice={studentAnswer?:string;verdict:string};
function Block({text,answer}:{text:string;answer?:Choice}){
  const lines=text.split("\n");
  const start=lines.findIndex(line=>/^A[.．、]\s*\S/.test(line));
  const options=lines.slice(start).map(line=>/^([A-H])[.．、]\s*(.+)$/.exec(line));
  if(start<1||options.length<2||!options.every((m,i)=>m?.[1]==="ABCDEFGH"[i]))
    return <p className="question-lines"><Lines text={text}/></p>;
  return <>
    <p className="question-lines"><Lines text={lines.slice(0,start).join("\n")}/></p>
    <ul className="practice-choices" data-choice={answer?.verdict}>{options.map(match=>{
      const [,letter,option]=match!;
      const selected=answer?.studentAnswer?.trim().toUpperCase()===letter&&
        (answer.verdict==="correct"||answer.verdict==="wrong");
      return <li key={letter} data-selected={selected||undefined}>
        <b>{letter}</b><span><QuestionInline text={option} slots/></span>
        {selected&&(answer?.verdict==="correct"?<Check size={16} aria-label="选对"/>:<X size={16} aria-label="选错"/>)}
      </li>;
    })}</ul>
  </>;
}

export function QuestionText({text,answer,feedback,activeSub,className=""}:{
  text:string;answer?:Choice;activeSub?:number;feedback?:ReadonlyMap<number,ReactNode>;className?:string
}){
  const normalized=text.replace(/\r\n?/g,"\n")
    .replace(/[ \t　]+(?=[（(]\d{1,2}[）)])/g,"\n")
    .replace(/(?: {2}|\\)\n/g,"\n");
  const sections=questionSections(normalized);
  const intro=normalized.slice(0,sections[0]?.start).trim();
  return <div className={"question-layout "+className}>
    {intro&&<Block text={intro} answer={sections.length?undefined:answer}/>}
    {sections.map(({number,body})=><div className="question-sub" key={number} data-current={number===activeSub||undefined}>
      <div className="question-sub-body"><b className="question-no">{number}</b>
        <div><Block text={body}/></div>
      </div>
      {feedback?.get(number)}
    </div>)}
  </div>;
}

type Value={label:string;value:ReactNode};
export function QuestionAnswers({student,reference,wrong=false,stack=false}:{
  student:Value;reference?:Value;wrong?:boolean;stack?:boolean
}){
  const long=[student.value,reference?.value].some(t=>typeof t==="string"&&(t.length>18||t.includes("\n")));
  return <dl className="practice-comparison question-answers" data-stacked={stack||long} data-wrong={wrong||undefined}>
    <div><dt><PenLine size={15} aria-hidden="true"/>{student.label}</dt><dd>{student.value}</dd></div>
    {reference&&<div className="practice-expected"><dt><BookOpen size={15} aria-hidden="true"/>{reference.label}</dt><dd>{reference.value}</dd></div>}
  </dl>;
}

export function QuestionNote({label="解析",text}:{label?:string;text:string}){
  return <div className="practice-explanation question-note">
    <strong><Lightbulb size={16} aria-hidden="true"/>{label}</strong>
    <p><QuestionInline text={text}/></p>
  </div>;
}
