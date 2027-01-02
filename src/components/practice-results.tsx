import {CorrectionNote,practiceCorrections} from "./shared-correction";
import type {SharedCorrection} from "@/domain/shared-correction";
import {PracticeComparison} from "./practice-comparison";
import {PracticeSourceLinks} from "./practice-sources";
import {SolutionLesson} from "./solution-lesson";
import {practiceExplanation} from "@/domain/practice-explanation";
import {SolutionText,type Solution} from "./practice-solutions";
import {QuestionText, QuestionAnswers, QuestionInline, QuestionNote, questionSections} from "./question-layout";
import {Check, Circle, CircleHelp, Pencil, X} from "lucide-react";
import type {PracticeAnswer, PracticePart} from "@/domain/practice";
import {answerPartLabel} from "@/domain/practice-issues";
import {partLabel, practiceTargets} from "@/domain/practice-parts";
import {formatPracticeQuestionText} from "@/domain/practice-question-text";

const badges = {
  correct: {Icon:Check, text:"正确"},
  wrong: {Icon:X, text:"需要订正"},
  blank: {Icon:Circle, text:"未答题"},
  uncertain: {Icon:CircleHelp, text:"待确认"}
};

const partLabels={correct:"✓ 正确",wrong:"× 错误",uncertain:"? 待核对",blank:"○ 未答题"};
function PartResults({parts,grouped=false,notes=[]}:{parts:PracticePart[];grouped?:boolean;notes?:SharedCorrection[]}) {
  return <ul className="practice-parts">{parts.map(part=>{
    const shared=notes.find(n=>n.blanks.includes(part.blank));
    const note=!shared && part.verdict!=="correct" && practiceExplanation(part.explanation);
    return <li key={partLabel(part)} data-verdict={part.verdict} data-single={grouped&&parts.length===1||undefined}>
      <strong>{grouped&&parts.length>1?"第"+part.blank+"空":answerPartLabel(parts,part)}</strong>
      <strong>{partLabels[part.verdict]}</strong>
      {part.verdict==="uncertain"?<PracticeComparison reading={part}/>:<div className="practice-part-values">
        {part.verdict!=="blank"&&<span>作答 <b>{part.studentAnswer||"未辨清"}</b></span>}
        {(part.verdict==="wrong"||part.verdict==="blank")&&part.expectedAnswer&&
          <span className="practice-expected">应填 <b>{part.expectedAnswer}</b></span>}
      </div>}
      {part.verdict!=="uncertain"&&note&&<small><b>解析</b>　<QuestionInline text={note}/></small>}
      {shared && shared.blanks.at(-1)===part.blank && <CorrectionNote note={shared}/>}
    </li>;
  })}</ul>;
}

function AnswerPair({answer}:{answer:PracticeAnswer}) {
  const {studentAnswer,expectedAnswer,verdict}=answer;
  if(verdict==="uncertain")return <PracticeComparison reading={answer}/>;
  const showKey=!!expectedAnswer;
  return <QuestionAnswers wrong={verdict==="wrong"}
    student={{label:"我的作答",value:verdict==="blank"?"未答":studentAnswer||"未识别清楚"}}
    reference={showKey?{label:"参考答案",value:expectedAnswer}:undefined}/>;
}

// Never use answer order or the number of lines to infer a grade's location.
function groupedFeedback(text:string,parts:PracticePart[]|undefined,notes:Map<number,SharedCorrection[]>){
  if(!parts?.length)return;
  const sections=questionSections(text);
  if(!sections.length)return;
  const targets=practiceTargets(text);
  const byPosition=new Map(parts.map(p=>[partLabel(p),p]));
  if(targets.length!==parts.length||byPosition.size!==parts.length||
    targets.some(p=>!p.sub||!byPosition.has(partLabel(p)))||
    sections.some(s=>!targets.some(t=>t.sub===s.number))||
    targets.some(t=>t.sub>sections.length))return;
  return new Map(sections.map(({number})=>{
    const group=targets.filter(t=>t.sub===number).map(t=>byPosition.get(partLabel(t))!);
    return [number,<PartResults key={number} parts={group} grouped notes={notes.get(number)}/>];
  }));
}

export function PracticeResult({sheet,answer,number,question,onEdit,solution,visible=true}:{
  sheet?:string;answer:PracticeAnswer;number:number;question?:string;visible?:boolean;solution?:Solution;onEdit?:(answer:PracticeAnswer)=>void
}) {
  const {verdict,parts}=answer;
  const target=sheet&&(verdict==="wrong"||parts?.some(p=>p.verdict==="wrong"))?
    {source:"practice" as const,sheet,id:answer.questionId}:undefined;
  const explanation=practiceExplanation(answer.explanation,solution?.sourceMistakeIds);
  const stem=question?formatPracticeQuestionText(question):"";
  const notes=new Map<number,SharedCorrection[]>();
  if(visible && stem && parts?.length && verdict==="wrong"){
    for(const sub of new Set(parts.map(p=>p.sub)))notes.set(sub,practiceCorrections(stem,parts,sub));
  }
  const feedback=visible?groupedFeedback(stem,parts,notes):undefined;
  const plain=parts?.every(p=>!p.sub)&&parts.every((p,i)=>p.blank===i+1)?notes.get(0):undefined;
  const summarized=!!(feedback||plain)&&verdict==="wrong"&&parts?.some(p=>p.verdict==="wrong")&&
    parts.every(p=>p.verdict==="correct"||notes.get(p.sub)?.some(n=>n.blanks.includes(p.blank)));
  const {Icon,text}=badges[verdict];
  const status=verdict==="blank"&&parts?.some(p=>p.verdict!=="blank")?"部分未答":
    verdict==="uncertain"&&parts?.some(p=>p.verdict==="blank")?"部分未答 · 待确认":text;
  return <article id={"practice-result-"+number} tabIndex={-1} data-verdict={verdict}>
    <header>
      <strong>第{number}题</strong>
      {(visible||!stem)&&<span><Icon size={15} strokeWidth={2.5} aria-hidden="true"/>{status}</span>}
      {(visible||!stem)&&onEdit&&<button type="button" className="text-button" onClick={()=>onEdit(answer)}>
        <Pencil size={14} aria-hidden="true"/>更正本题
      </button>}
    </header>
    {stem&&<QuestionText text={stem} className="practice-stem" feedback={feedback} answer={!visible||parts?.length?undefined:answer}/>}
    {(visible||!stem)&&<>
    {!feedback&&(parts?.length?<PartResults parts={parts} notes={plain}/>:<AnswerPair answer={answer}/>)}
    {!solution&&(onEdit||(verdict==="wrong"&&answer.expectedAnswer?.trim()&&!parts?.some(p=>p.verdict==="blank"||p.verdict==="uncertain")))&&
      <SolutionLesson target={target} revision={answer.expectedAnswer}/>}
    {solution&&<SolutionText solution={solution} target={target}
      omitAnswer={!parts?.length&&verdict!=="uncertain"&&!!answer.expectedAnswer&&solution.answer===answer.expectedAnswer}/>}
    {parts?.length&&answer.rounds?<PracticeComparison reading={answer}/>:
      (verdict!=="uncertain"||!!parts?.length)&&explanation&&explanation!==solution?.explanation&&(summarized?
        <details><summary>查看整题批改说明</summary><QuestionInline text={explanation}/></details>:
        <QuestionNote label={verdict==="uncertain"?"核对说明":verdict==="blank"?"作答说明":"解析"} text={explanation}/>)}
    <PracticeSourceLinks questionId={answer.questionId}/>
    </>}
  </article>;
}
