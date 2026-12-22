import {BookOpen, Check, Circle, CircleHelp, Lightbulb, Pencil, PenLine, X} from "lucide-react";
import type {PracticeAnswer, PracticePart} from "@/domain/practice";
import {answerPartLabel} from "@/domain/practice-issues";
import {partLabel} from "@/domain/practice-parts";
import {formatPracticeQuestionText} from "@/domain/practice-question-text";

const badges = {
  correct: {Icon:Check, text:"正确"},
  wrong: {Icon:X, text:"需要订正"},
  blank: {Icon:Circle, text:"未答题"},
  uncertain: {Icon:CircleHelp, text:"待确认"}
};

function Question({text,answer}:{text:string;answer:PracticeAnswer}) {
  const formatted=formatPracticeQuestionText(text);
  const lines=formatted.split("\n");
  const start=lines.findIndex(line=>/^A[.．、]\s*\S/.test(line));
  const choices=lines.slice(start).map(line=>/^([A-H])[.．、]\s*(.+)$/.exec(line));
  // Decorate only a single, complete A/B/... list. Keep all other text intact.
  if(start<1 || choices.length<2 || !choices.every((match,i)=>match?.[1]==="ABCDEFGH"[i]))
    return <p className="practice-stem">{formatted}</p>;
  const selected=answer.parts?.length?"":answer.studentAnswer?.trim().toUpperCase();
  return <>
    <p className="practice-stem">{lines.slice(0,start).join("\n")}</p>
    <ul className="practice-choices">
      {choices.map(match=>{
        const [,letter,option]=match!;
        const marked=letter===selected && (answer.verdict==="correct" || answer.verdict==="wrong");
        return <li key={letter} data-selected={marked||undefined}>
          <b>{letter}</b><span>{option}</span>
          {marked && (answer.verdict==="correct"?<Check size={16} aria-label="选对"/>:<X size={16} aria-label="选错"/>)}
        </li>;
      })}
    </ul>
  </>;
}

const partLabels={correct:"✓ 正确",wrong:"× 错误",uncertain:"? 待核对",blank:"○ 未答题"};
function PartResults({parts}:{parts:PracticePart[]}) {
  return <ul className="practice-parts">{parts.map(part=>(
    <li key={partLabel(part)} data-verdict={part.verdict}>
      <strong>{answerPartLabel(parts,part)}</strong>
      <strong>{partLabels[part.verdict]}</strong>
      <div className="practice-part-values">
        {part.verdict!=="blank"&&<span>作答 <b>{part.studentAnswer||"未辨清"}</b></span>}
        {(part.verdict==="wrong"||part.verdict==="blank")&&part.expectedAnswer&&
          <span className="practice-expected">应填 <b>{part.expectedAnswer}</b></span>}
      </div>
      {part.verdict!=="correct"&&part.explanation&&<small>{part.explanation}</small>}
    </li>
  ))}</ul>;
}

function AnswerPair({answer}:{answer:PracticeAnswer}) {
  const {studentAnswer,expectedAnswer,verdict}=answer;
  const showKey=verdict!=="uncertain"&&!!expectedAnswer;
  const stacked=[studentAnswer,showKey?expectedAnswer:""].some(value=>value&&(value.length>18||value.includes("\n")));
  return <dl className="practice-comparison" data-stacked={stacked}>
    <div>
      <dt><PenLine size={15} aria-hidden="true"/>我的作答</dt>
      <dd>{verdict==="blank"?"未答":studentAnswer||"未识别清楚"}</dd>
    </div>
    {showKey&&<div className="practice-expected">
      <dt><BookOpen size={15} aria-hidden="true"/>参考答案</dt>
      <dd>{expectedAnswer}</dd>
    </div>}
  </dl>;
}

export function PracticeResult({answer,number,question,onEdit}:{
  answer:PracticeAnswer;number:number;question?:string;onEdit?:(answer:PracticeAnswer)=>void
}) {
  const {verdict,parts,explanation}=answer;
  const {Icon,text}=badges[verdict];
  const status=verdict==="blank"&&parts?.some(p=>p.verdict!=="blank")?"部分未答":
    verdict==="uncertain"&&parts?.some(p=>p.verdict==="blank")?"部分未答 · 待确认":text;
  return <article id={"practice-result-"+number} tabIndex={-1} data-verdict={verdict}>
    <header>
      <strong>第{number}题</strong>
      <span><Icon size={15} strokeWidth={2.5} aria-hidden="true"/>{status}</span>
      {onEdit&&<button type="button" className="text-button" onClick={()=>onEdit(answer)}>
        <Pencil size={14} aria-hidden="true"/>更正本题
      </button>}
    </header>
    {question&&<Question text={question} answer={answer}/>}
    {parts?.length?<PartResults parts={parts}/>:<AnswerPair answer={answer}/>}
    {explanation&&<div className="practice-explanation">
      <strong><Lightbulb size={16} aria-hidden="true"/>{verdict==="uncertain"?"核对说明":verdict==="blank"?"作答说明":"解析"}</strong>
      <p>{explanation}</p>
    </div>}
  </article>;
}
