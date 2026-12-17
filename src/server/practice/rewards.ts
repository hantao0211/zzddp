import {practiceRewardRules} from "../reading/reward-settings";
import type {AwardTiming} from "../../domain/boost-cards";
import type {ReadingStore} from "../reading/store";
import type {PracticeSubject} from "../../domain/practice";

/** A receipt bridges the two private SQLite stores without double-crediting after a crash. */
export class PracticeRewards {
  constructor(private reading:ReadingStore){
    reading.db.exec(`CREATE TABLE IF NOT EXISTS practice_reward_receipts(
      practice_id TEXT PRIMARY KEY,day TEXT NOT NULL,subject TEXT NOT NULL,points INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS practice_receipts_day ON practice_reward_receipts(day)`);
  }

  next(day:string,rules=practiceRewardRules(this.reading)){
    // Receipts include zero-point completions and boosts. Only base ledger entries
    // consume the cap, including awards written by the old once-a-day scheme.
    const row=this.reading.db.prepare(`SELECT
      EXISTS(SELECT 1 FROM practice_reward_receipts WHERE day=?) AS completed,
      COALESCE(SUM(points),0) AS earned FROM ledger
      WHERE kind='practice' AND date=? AND points>0 AND event_key NOT LIKE 'boost:%'`).get(day,day)!;
    const earned=Number(row.earned);
    const rate=row.completed||earned>0?rules.laterPoints:rules.firstPoints;
    return Math.min(rate,Math.max(0,rules.dailyPoints-earned));
  }

  offer(day=this.reading.today(),base=this.next(day)){
    const boosted=!!this.reading.boosts.match(base,"practice",{completedAt:this.reading.now()});
    return {day,points:boosted?base*2:base,boosted};
  }

  eligible(_subject:PracticeSubject,day:string){return this.next(day)>0;}

  credit(practiceId:string,subject:PracticeSubject,day:string,actor:string,timing?:AwardTiming){
    const s=this.reading;
    return s.transaction(()=>{
      const prior=s.db.prepare("SELECT points FROM practice_reward_receipts WHERE practice_id=?").get(practiceId);
      if(prior)return Number(prior.points);
      s.boosts.practiceCompleted(practiceId,day,timing);
      const points=s.award(`practice:sheet:${practiceId}`,day,this.next(day),`完成${subject}课内小练习`,"practice",actor,timing);
      s.db.prepare("INSERT INTO practice_reward_receipts VALUES(?,?,?,?)").run(practiceId,day,subject,points);
      if(points)s.audit(actor,"practice-completed",practiceId);
      return points;
    });
  }
}
