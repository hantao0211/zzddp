import type {PracticeAnswer,PracticePart} from "@/domain/practice";
import {practiceExplanation} from "@/domain/practice-explanation";

const verdicts={correct:"判对",wrong:"判错",blank:"未答",uncertain:"未判清"};
const confidence={high:"高",medium:"中",low:"低"};

export function PracticeComparison({reading}:{reading:PracticeAnswer|PracticePart}) {
  const {rounds,explanation}=reading;
  const reason=practiceExplanation(explanation);
  if(!rounds?.some(Boolean)) {
    const fallback=!reason||reason.startsWith("两次识别或解答尚未一致");
    return <div className="practice-rounds-block">
      {reading.studentAnswer&&<div>已记录的作答 <b>{practiceExplanation(reading.studentAnswer)}</b></div>}
      {fallback?"未找到完整的两次识别记录，请对照原卷。":reason}
    </div>;
  }
  const [one,two]=rounds;
  const shared=one?.expectedAnswer===two?.expectedAnswer?one?.expectedAnswer?.trim():undefined;
  return <div className="practice-rounds-block" role="group" aria-label="两次识别结果">
    {rounds.map((round,i)=><div className="practice-round" key={i}>
      <span>{i===0?"第一次":"第二次"}</span>
      {round?<><b>{practiceExplanation(round.studentAnswer.trim())||(round.verdict==="blank"?"空白":"未辨清")}</b>
        <span className="practice-round-status"><span data-judgement={round.verdict}>{verdicts[round.verdict]}</span> · 把握{confidence[round.confidence]}</span>
        {!shared&&round.expectedAnswer&&<div className="practice-round-key">本次解答　{practiceExplanation(round.expectedAnswer)}</div>}
      </>:<span>无对应记录</span>}
    </div>)}
    {shared&&<div className="practice-round-key">两次 AI 解答均为 <b>{practiceExplanation(shared)}</b></div>}
    {reason&&<div className="practice-round-reason">{reason}</div>}
  </div>;
}
