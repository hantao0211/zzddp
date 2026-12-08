import {practiceRewardRules} from "../reading/reward-settings";
import type {AwardTiming} from "../../domain/boost-cards";
import type {ReadingStore} from "../reading/store";
import type {PracticeSubject} from "../../domain/practice";
/** A receipt bridges the two private SQLite stores without double-crediting after a crash. */
export class PracticeRewards{
 constructor(private reading:ReadingStore){reading.db.exec("CREATE TABLE IF NOT EXISTS practice_reward_receipts(practice_id TEXT PRIMARY KEY,day TEXT NOT NULL,subject TEXT NOT NULL,points INTEGER NOT NULL)");}
 private remaining(day:string){if(this.reading.db.prepare("SELECT 1 FROM ledger WHERE event_key=?").get(`practice:daily:${day}`))return 0;return Math.max(0,practiceRewardRules(this.reading).dailyPoints-Number(this.reading.db.prepare("SELECT COALESCE(SUM(points),0) n FROM ledger WHERE kind='practice' AND date=? AND points>0 AND event_key NOT LIKE 'boost:%'").get(day)!.n));}
 eligible(_subject:PracticeSubject,day:string){return this.remaining(day)>0;}
 credit(practiceId:string,subject:PracticeSubject,day:string,actor:string,timing?:AwardTiming){const s=this.reading;return s.transaction(()=>{const prior=s.db.prepare("SELECT points FROM practice_reward_receipts WHERE practice_id=?").get(practiceId) as {points:number}|undefined;if(prior)return prior.points;s.boosts.practiceCompleted(practiceId,day,timing);const points=s.award(`practice:daily:${day}`,day,this.remaining(day),`完成${subject}课内小练习`,"practice",actor,timing);s.db.prepare("INSERT INTO practice_reward_receipts VALUES(?,?,?,?)").run(practiceId,day,subject,points);if(points)s.audit(actor,"practice-completed",practiceId);return points;});}
}
