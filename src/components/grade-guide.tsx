import {listCorrection} from "@/domain/shared-correction";
import {CorrectionNote} from "./shared-correction";
import { BookOpen } from "lucide-react";
import {LessonBox,SolutionLesson} from "./solution-lesson";
import type {LessonTarget} from "@/domain/solution-lesson";
import { wrongGuide } from "@/domain/help-guide";
import type { GradedQuestion } from "@/domain/grading";
import { capacityGuide, gradedSlots, separateWorking } from "@/domain/grading-guide";
import { isHelpQuestion } from "@/domain/homework-help";
import { QuestionAnswers, QuestionInline, QuestionNote } from "./question-layout";

function LineMark({correct,note}:{correct:boolean;note:string}) {
  return <b className={correct?"grade-key":"grade-mismatch"}>
    <span aria-label={correct?"正确":"错误"}>{correct?"✓":"×"}</span> {note}
  </b>;
}

export function GradeGuide({q,signature,takeaway,expanded,target}:{
  target?:LessonTarget;q:GradedQuestion;signature:boolean;takeaway:string;expanded:boolean
}) {
  const checked=q.verification==="agreed" && ["wrong","correct","blank"].includes(q.verdict);
  const wrong=q.verdict==="wrong", help=isHelpQuestion(q);
  const slots=checked && !signature ? gradedSlots(q) : undefined;
  const shared=q.kind==="objective" && checked && wrong && !signature && !help && !q.familyReview && q.confidence!=="low"
    ? listCorrection(q.question,q.studentAnswer,q.expectedAnswer) : undefined;
  const guide=checked && !signature ? capacityGuide(q) : undefined;
  const lesson=wrong && checked && !signature ? wrongGuide(q,guide?.method) : undefined;
  if (help && checked && !signature && (lesson||target)) return <>
    <QuestionAnswers student={{label:"我的作答",value:q.studentAnswer}}/>
    {lesson?<LessonBox {...lesson}/>:<SolutionLesson target={target} revision={q.question+q.expectedAnswer}/>}
    {(lesson||q.expectedAnswer)&&<dl className="practice-comparison question-answers" data-stacked="true">
      <div className="practice-expected"><dt><BookOpen size={15} aria-hidden="true"/>参考答案</dt>
        <dd><QuestionInline text={lesson?.answer||q.expectedAnswer}/></dd></div>
    </dl>}
  </>;
  const steps=checked && !wrong && !help && !signature && q.expectedAnswer ? guide?.method || (!q.familyReview && q.solutionSteps?.trim()) : "";
  const showKey=!!q.expectedAnswer && !signature && q.verdict!=="uncertain" && q.verdict!=="passedWithNote";
  const comment = q.explanation && !/^(正确|错误|未作答|回答正确)[。！]?$/.test(q.explanation) &&
    q.explanation!=="两次识别或独立解答未取得一致结果，尚未判对错。" &&
    ((expanded && q.verdict!=="uncertain" && q.verdict!=="passedWithNote") || q.explanation!==takeaway) ? q.explanation : "";
  const hint=wrong && !help && !lesson && !target && q.nextStep && q.nextStep!==comment ? q.nextStep : "";
  const sums=guide?.checks;
  return <>
    {slots ? <ul className="grade-slots">{slots.map((slot,i)=>
      <li key={i}><b>第{i+1}空</b><span>作答 <b>{slot.answer}</b></span>
        {!slot.correct && <span className="grade-key">应填 <b>{slot.expected}</b></span>}
        <strong data-correct={slot.correct}>{slot.correct?"✓ 正确":"× 错误"}</strong></li>)}</ul> :
      <QuestionAnswers wrong={wrong && !sums && !help && q.studentAnswer.length<=18} stack={!!sums} student={{
        label:signature?"签名及日期":q.verdict==="uncertain"?"AI 读到的作答":"我的作答",
        value:sums ? <>{sums.sums.map(({line,correct,note},i)=>
          <span className="grade-sum" key={i}>{line} {note && <LineMark correct={correct} note={note}/>}</span>)}
          {sums.sentence && <span className="grade-sentence" data-observation={!sums.hasAnswerLabel}>{guide?.statements ? guide.statements.map(({line,note,correct},i)=>
            <span className="grade-sum" key={i}>{i===0?"答：":""}{line} <LineMark correct={correct} note={note}/></span>)
            : (sums.hasAnswerLabel?"答：":"")+sums.sentence}</span>}</> :
          separateWorking(q.studentAnswer) || (q.verdict==="blank"?"未作答":"未填写或未识别清楚")}}
        reference={showKey?{label:q.verdict==="feedback"?"参考思路":"参考答案",value:guide?.answers || separateWorking(lesson?.answer || q.expectedAnswer)}:undefined}/>}
    {shared&&<CorrectionNote note={shared}/>}
    {comment && !help && comment!==steps && !lesson?.steps.some(s=>s.text===comment) && (shared ?
      <details className="grade-more"><summary>查看原批改说明</summary><QuestionInline text={comment}/></details> :
      <div className="grade-comment" data-wrong={wrong}>
      <strong>{wrong?"订正提示":q.verdict==="feedback"?"点评":q.verdict==="uncertain"||q.verdict==="passedWithNote"?"核对说明":"解析"}</strong>
      <QuestionInline text={comment}/>
    </div>)}
    {wrong && checked && !signature && (lesson?<LessonBox {...lesson}/>:
      <SolutionLesson target={target} revision={q.question+q.expectedAnswer}/>)}
    {steps && <QuestionNote label="解题思路" text={steps}/>}
    {hint && <QuestionNote label="订正方法" text={hint}/>}
    {wrong && q.cause!=="原因待确认" && q.causeExplanation && q.causeExplanation!==comment &&
      <details className="grade-more"><summary>可能的错因 · {q.cause}</summary><QuestionInline text={q.causeExplanation}/></details>}
  </>;
}
