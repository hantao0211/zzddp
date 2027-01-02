import {practiceTargets} from "@/domain/practice-parts";
import {sharedCorrections,type Slot,type SharedCorrection} from "@/domain/shared-correction";
import {QuestionInline,questionSections} from "./question-layout";

export function CorrectionNote({note}:{note:SharedCorrection}){
  return <div className="shared-correction">
    <strong>第{note.blanks.join("、")}空一起看</strong>
    <QuestionInline text={note.text}/>
  </div>;
}

// The paper overlay and the per-question card use the same printed positions.
export function practiceCorrections(question:string, parts:readonly Slot[], sub:number){
  const sections=questionSections(question);
  const body=sub?sections.find(s=>s.number===sub)?.body:!sections.length?question:undefined;
  if(!body)return [];
  const targets=practiceTargets(question).filter(t=>t.sub===sub);
  const group=parts.filter(p=>p.sub===sub).sort((a,b)=>a.blank-b.blank);
  if(group.length!==targets.length || targets.some((t,i)=>t.blank!==group[i].blank))return [];
  return sharedCorrections(body,group);
}
