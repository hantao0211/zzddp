import type { PracticeAnswer, PracticeGrade, PracticePart } from "./practice";
import { partLabel } from "./practice-parts";

export function answerPartLabel(parts: PracticePart[], part: PracticePart) {
  // A sequence of one-slot prompts can be read as a single list of blanks.
  if (parts.length > 1 && parts.every((p,i) => p.sub === i+1 && p.blank === 1))
    return "第"+part.sub+"空";
  return partLabel(part);
}

type Issue = { answer: PracticeAnswer; part?: PracticePart; number: number; location: string };

export function practiceIssues(result: PracticeGrade | null, questions?: {id:string}[]) {
  const blank: Issue[] = [], review: Issue[] = [];
  const answers = (result?.answers ?? []).map((answer,i) => {
    const index = questions?.findIndex(q => q.id === answer.questionId) ?? -1;
    const number = (index < 0 ? i : index)+1;
    const location = "第"+number+"题";
    const parts = answer.parts ?? [];
    for (const verdict of ["blank","uncertain"] as const) {
      const target = verdict === "blank" ? blank : review;
      const matches = parts.filter(p => p.verdict === verdict);
      for (const part of matches)
        target.push({answer,part,number,location:location+answerPartLabel(parts,part)});
      if (!matches.length && answer.verdict === verdict)
        target.push({answer,number,location});
    }
    return {answer,number};
  });
  // Unanswered slots can themselves make scopeComplete false. Only an
  // unresolved verdict calls for someone to check the handwriting.
  const state = review.length ? "review" : blank.length ? "blank" : "done";
  const label = {review:"待核对",blank:"有未答",done:"已批改"}[state];
  return {answers,blank,review,state,label};
}
