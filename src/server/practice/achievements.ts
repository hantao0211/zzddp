import {practiceRewardRules} from "../reading/reward-settings";
import {randomUUID} from "node:crypto";
import {recapRange} from "../../domain/growth-recap";
import {shanghaiDay} from "../../domain/homework";
import {PracticeGradeSchema,type PracticeGrade,type PracticePaper} from "../../domain/practice";
import {PracticeAchievementQuerySchema,PracticeAchievementClaimSchema,type PracticeAchievementState} from "../../domain/practice-achievements";
import type {ReadingRewardReceipt} from "../../domain/reading-achievements";
import type {Viewer} from "../../domain/accounts";
import {HomeworkError} from "../homework/store";
import type {PracticeStore} from "./store";
type SavedTask={id:string;paper:string;result:string;version:number;scope:string};
type FirstAnswer={day:string;correct:boolean;practiceId:string;questionId:string;version:number};
const parseGrade=(json:string)=>{try{const r=PracticeGradeSchema.safeParse(JSON.parse(json));return r.success?r.data:null;}catch{return null;}};
export class PracticeAchievements{
 constructor(private store:PracticeStore){store.reading.db.exec(`CREATE TABLE IF NOT EXISTS practice_achievement_claims(claim_key TEXT PRIMARY KEY,points INTEGER NOT NULL,actor_id TEXT NOT NULL,claimed_at TEXT NOT NULL,evidence TEXT NOT NULL);`);}
 private key(start:string,target:string){return `practice-achievement:week:${start}:${target}`;}
 private receipt(key:string){return this.store.reading.db.prepare("SELECT points,claimed_at FROM practice_achievement_claims WHERE claim_key=?").get(key);}
 private evidence(){
  const db=this.store.db,found:FirstAnswer[]=[];
  const tasks=db.prepare("SELECT id,paper,result,version,scope FROM practice_tasks WHERE paper IS NOT NULL AND result IS NOT NULL AND scope='curricular'").all() as SavedTask[];
  for(const task of tasks){
   let paper:PracticePaper;try{paper=JSON.parse(task.paper);if(!Array.isArray(paper.questions))continue;}catch{continue;}
   const current=parseGrade(task.result);if(!current)continue;
   const history=db.prepare("SELECT version,result FROM practice_history WHERE practice_id=? ORDER BY version").all(task.id) as {version:number;result:string}[];
   // Parent verification updates the current version; later resubmissions cannot turn a first wrong answer into first-time success.
   const versions=new Map<number,PracticeGrade>();for(const h of history){const grade=parseGrade(h.result);if(grade)versions.set(h.version,grade);}versions.set(task.version,current);
   const submissions=new Map((db.prepare("SELECT version,photos,created_at FROM practice_submissions WHERE practice_id=?").all(task.id) as {version:number;photos:string;created_at:string}[]).map(r=>[r.version,r]));
   const knownPhotos=new Set((db.prepare("SELECT id FROM practice_photos WHERE practice_id=?").all(task.id) as {id:string}[]).map(r=>r.id));
   const questionIds=new Set(paper.questions.map(q=>q.id));
   for(const id of questionIds){
    const latest=current.answers.find(a=>a.questionId===id);
    if(!latest||!["correct","wrong"].includes(latest.verdict)||!latest.studentAnswer.trim())continue;
    for(const [version,grade] of [...versions].sort((a,b)=>a[0]-b[0])){
     const answers=grade.answers.filter(a=>a.questionId===id);if(answers.length!==1)continue;
     const answer=answers[0],submission=submissions.get(version);if(!submission||!["correct","wrong"].includes(answer.verdict)||!answer.studentAnswer.trim()||!answer.evidenceIds.length)continue;
     let photos:string[];try{photos=JSON.parse(submission.photos);if(!Array.isArray(photos))continue;}catch{continue;}
     if(answer.evidenceIds.some(p=>!photos.includes(p)||!knownPhotos.has(p)))continue;
     const time=Date.parse(submission.created_at);if(!Number.isFinite(time)||time>this.store.reading.now())continue;
     found.push({day:shanghaiDay(time),correct:answer.verdict==="correct",practiceId:task.id,questionId:id,version});break;
    }
   }
  }
  return found;
 }
 available(){const rows=this.evidence(),weeks=new Map(rows.map(row=>{const range=recapRange("week",row.day);return[range.start,range.end<this.store.today()?range.end:this.store.today()];}));return [...weeks.values()].map(day=>this.state(day,rows));}
 state(day:string,evidence=this.evidence()):PracticeAchievementState{
  PracticeAchievementQuerySchema.parse({day});if(day>this.store.today())throw new HomeworkError(400,"请选择今天或之前的日期。");
  const range=recapRange("week",day),rows=evidence.filter(r=>r.day>=range.start&&r.day<=range.end),completed=rows.length,correct=rows.filter(r=>r.correct).length;
  const rules=practiceRewardRules(this.store.reading);
  const items=([{target:"completed",title:`认真完成${rules.completed.goal}题`,...rules.completed,progress:completed},{target:"correct",title:`首次答对${rules.correct.goal}题`,...rules.correct,progress:correct}] as const).map(t=>{
   const old=this.receipt(this.key(range.start,t.target));return{...t,points:old?Number(old.points):t.points,claimed:!!old,eligible:rules.achievementsEnabled&&t.points>0&&!old&&t.progress>=t.goal&&(t.target==="completed"||rules.completed.points===0||!!this.receipt(this.key(range.start,"completed")))};
  });return{enabled:rules.achievementsEnabled,start:range.start,end:range.end,completed,correct,items};
 }
 claim(value:unknown,viewer:Viewer):ReadingRewardReceipt{
  const v=PracticeAchievementClaimSchema.parse(value);if(v.day>this.store.today())throw new HomeworkError(400,"请选择今天或之前的日期。");
  // Only the reading database is mutated. The homework read transaction keeps all evidence queries on one snapshot.
  return this.store.homework.transaction(()=>this.store.reading.transaction(()=>{
   const s=this.store.reading,range=recapRange("week",v.day),key=this.key(range.start,v.target),old=this.receipt(key);
   if(old)return{pointsAdded:0,points:Number(old.points),alreadyClaimed:true,balance:s.balance(),claimedAt:String(old.claimed_at)};
   const state=this.state(v.day),item=state.items.find(i=>i.target===v.target)!;
   if(!item.eligible)throw new HomeworkError(409,v.target==="correct"&&!state.items[0].claimed?"请先领取本周完成题目的奖励。":"这项答题奖励尚未达标，请继续练习或核对待确认题目。");
   const time=s.time();s.db.prepare("INSERT INTO practice_achievement_claims VALUES(?,?,?,?,?)").run(key,item.points,viewer.id,time,JSON.stringify({start:state.start,end:state.end,completed:state.completed,correct:state.correct,questions:this.evidence().filter(r=>r.day>=state.start&&r.day<=state.end)}));
   s.db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),key,s.today(),item.points,item.title+" · 答题成就","practice_achievement",viewer.id,time);
   s.audit(viewer.id,"claim-practice-achievement",key);return{pointsAdded:item.points,points:item.points,alreadyClaimed:false,balance:s.balance(),claimedAt:time};
  }));
 }
}
