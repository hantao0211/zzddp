import {createHash} from "node:crypto";
import {z} from "zod";
import {isParent,type Viewer} from "../../domain/accounts";
import {PracticeRewardRulesSchema} from "../../domain/reward-settings";
import {ReadingAchievementRulesSchema} from "../../domain/reading-achievements";
import {HomeworkError} from "../homework/store";
import type {ReadingStore} from "./store";
export function practiceRewardRules(s:ReadingStore){const r=s.db.prepare("SELECT value FROM settings WHERE key='practice_reward_rules'").get();
 const saved=r?JSON.parse(String(r.value)):{};
 // Upgrade only the former two-point default. Keep custom caps and disabled rewards.
 if(saved.dailyPoints===2&&saved.firstPoints===undefined&&saved.laterPoints===undefined)saved.dailyPoints=5;
 return PracticeRewardRulesSchema.parse(saved);
}
export function rewardSettings(s:ReadingStore){const reading=s.achievements.rules(),practice=practiceRewardRules(s);return{reading,practice,revision:createHash("sha256").update(JSON.stringify({reading,practice})).digest("hex")};}
export function saveRewardSettings(s:ReadingStore,value:unknown,viewer:Viewer){
 if(!isParent(viewer))throw new HomeworkError(403,"请家长修改奖励设置。");
 const v=z.object({revision:z.string(),reading:ReadingAchievementRulesSchema,practice:PracticeRewardRulesSchema}).strict().parse(value);
 return s.transaction(()=>{
  const old=rewardSettings(s);if(v.revision!==old.revision)throw new HomeworkError(409,"设置已被其他页面修改，请重新读取后再保存。");
  // Stable claim identities survive changes to thresholds and amounts.
  if(v.reading.weekly.days!==old.reading.weekly.days||v.reading.monthly.days!==old.reading.monthly.days||v.reading.minutesPerDay!==old.reading.minutesPerDay||v.reading.term.length!==old.reading.term.length||v.reading.term.some((t,i)=>(t.claimTarget??t.days)!==(old.reading.term[i].claimTarget??old.reading.term[i].days)))throw new HomeworkError(400,"请保留已有奖励档位，修改分钟数和奖励即可。");
  if(JSON.stringify(v.practice.boost)!==JSON.stringify(old.practice.boost)){
   // Rule edits never mint old rewards; already recorded days cannot be reused under a shorter threshold.
   s.db.exec("INSERT OR IGNORE INTO boost_practice_used_days(date,card_id) SELECT date,'rule-change' FROM boost_practice_days UNION SELECT date,'rule-change' FROM practice_repair_days");
   s.db.prepare("INSERT INTO settings VALUES('practice_boost_configured_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(s.now()));
  }
  for(const [key,rules] of [["reading_achievement_rules",v.reading],["practice_reward_rules",v.practice]] as const)s.db.prepare("INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key,JSON.stringify(rules));
  s.audit(viewer.id,"reward-settings",JSON.stringify({before:old,after:v}));return rewardSettings(s);
 });
}
