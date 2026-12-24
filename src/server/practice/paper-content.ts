import {practiceExplanation} from "../../domain/practice-explanation";
import type { PracticeGrade, PracticePaper } from "../../domain/practice";
import type { PracticeRow } from "./store";

export function paperContent(row:PracticeRow,answers:boolean):PracticePaper {
  const paper=JSON.parse(row.paper!) as PracticePaper;
  if(answers&&row.result){
   const result=JSON.parse(row.result) as PracticeGrade;
   paper.questions=paper.questions.map(question=>{
    const correction=result.answers.find(answer=>answer.questionId===question.id&&answer.explanation.startsWith("家长核对：")&&answer.expectedAnswer.trim());
    if(!correction||correction.expectedAnswer.trim()===question.answer.trim())return question;
    return {...question,answer:correction.expectedAnswer,explanation:correction.explanation};
   });
  }
  if(answers) for(const q of paper.questions) {
    q.explanation=practiceExplanation(q.explanation,q.sourceMistakeIds);
  }
  return paper;
}
