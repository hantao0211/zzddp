import {practiceRewardRules} from "../reading/reward-settings";
import {randomUUID} from "node:crypto";
import {recapRange} from "../../domain/growth-recap";
import {PracticeAchievementQuerySchema,PracticeAchievementClaimSchema,type PracticeAchievementState} from "../../domain/practice-achievements";
import type {ReadingRewardReceipt} from "../../domain/reading-achievements";
import type {Viewer} from "../../domain/accounts";
import {HomeworkError} from "../homework/store";
import type {PracticeStore} from "./store";
type CompletedPractice={day:string;practiceId:string};
export class PracticeAchievements{
 constructor(private store:PracticeStore){store.reading.db.exec(`CREATE TABLE IF NOT EXISTS practice_achievement_claims(claim_key TEXT PRIMARY KEY,points INTEGER NOT NULL,actor_id TEXT NOT NULL,claimed_at TEXT NOT NULL,evidence TEXT NOT NULL);`);}
 // Keep the two historical slot IDs so changing units cannot pay an old claim twice.
 private key(start:string,target:string){return `practice-achievement:week:${start}:${target}`;}
 private receipt(key:string){return this.store.reading.db.prepare("SELECT points,claimed_at FROM practice_achievement_claims WHERE claim_key=?").get(key);}
 private evidence():CompletedPractice[]{
  // The receipt is written once when the whole sheet is completed (AI or parent).
  // Zero-point receipts still count: daily point limits do not limit weekly progress.
  const ids=new Set(this.store.db.prepare("SELECT id FROM practice_tasks WHERE scope='curricular' AND paper IS NOT NULL").all().map(r=>String(r.id)));
  return this.store.reading.db.prepare("SELECT practice_id,day FROM practice_reward_receipts WHERE day<=? ORDER BY day,practice_id").all(this.store.today()).filter(r=>ids.has(String(r.practice_id))).map(r=>({day:String(r.day),practiceId:String(r.practice_id)}));
 }
 available(){const rows=this.evidence(),weeks=new Map(rows.map(row=>{const range=recapRange("week",row.day);return[range.start,range.end<this.store.today()?range.end:this.store.today()];}));return [...weeks.values()].map(day=>this.state(day,rows));}
 state(day:string,evidence=this.evidence()):PracticeAchievementState{
  PracticeAchievementQuerySchema.parse({day});if(day>this.store.today())throw new HomeworkError(400,"请选择今天或之前的日期。");
  const range=recapRange("week",day),rows=evidence.filter(r=>r.day>=range.start&&r.day<=range.end),completed=rows.length,correct=0;
  const rules=practiceRewardRules(this.store.reading);
  const items=([{target:"completed",title:`完成${rules.weeklyTasks.first.goal}份小练习`,...rules.weeklyTasks.first,progress:completed},{target:"correct",title:`完成${rules.weeklyTasks.second.goal}份小练习`,...rules.weeklyTasks.second,progress:completed}] as const).map(t=>{
   const old=this.receipt(this.key(range.start,t.target));return{...t,points:old?Number(old.points):t.points,claimed:!!old,eligible:rules.achievementsEnabled&&t.points>0&&!old&&t.progress>=t.goal&&(t.target==="completed"||rules.weeklyTasks.first.points===0||!!this.receipt(this.key(range.start,"completed")))};
  });return{unit:"tasks",enabled:rules.achievementsEnabled,start:range.start,end:range.end,completed,correct,items};
 }
 claim(value:unknown,viewer:Viewer):ReadingRewardReceipt{
  const v=PracticeAchievementClaimSchema.parse(value);if(v.day>this.store.today())throw new HomeworkError(400,"请选择今天或之前的日期。");
  // Only the reading database is mutated. The homework read transaction keeps all evidence queries on one snapshot.
  return this.store.homework.transaction(()=>this.store.reading.transaction(()=>{
   const s=this.store.reading,range=recapRange("week",v.day),key=this.key(range.start,v.target),old=this.receipt(key);
   if(old)return{pointsAdded:0,points:Number(old.points),alreadyClaimed:true,balance:s.balance(),claimedAt:String(old.claimed_at)};
   const state=this.state(v.day),item=state.items.find(i=>i.target===v.target)!;
   if(!item.eligible)throw new HomeworkError(409,v.target==="correct"&&!state.items[0].claimed?"请先领取本周第一档小练习奖励。":"这项小练习奖励尚未达标，请继续完成小练习。");
   const time=s.time();s.db.prepare("INSERT INTO practice_achievement_claims VALUES(?,?,?,?,?)").run(key,item.points,viewer.id,time,JSON.stringify({start:state.start,end:state.end,completed:state.completed,correct:state.correct,practices:this.evidence().filter(r=>r.day>=state.start&&r.day<=state.end)}));
   s.db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),key,s.today(),item.points,item.title+" · 小练习成就","practice_achievement",viewer.id,time);
   s.audit(viewer.id,"claim-practice-achievement",key);return{pointsAdded:item.points,points:item.points,alreadyClaimed:false,balance:s.balance(),claimedAt:time};
  }));
 }
}
