import {randomUUID} from "node:crypto";
import {BoostRulesSchema,type BoostRules,type BoostCard,type BoostState,type AwardTiming} from "../../domain/boost-cards";
import {previousDay} from "../../domain/reading";
import {isParent,type Viewer} from "../../domain/accounts";
import {HomeworkError} from "../homework/store";
import type {ReadingStore} from "./store";

const learningKinds=new Set(["daily","streak","homework","activity","practice","exam_goal"]);
export class BoostCards {
 constructor(private store:ReadingStore){store.db.exec(`
 CREATE TABLE IF NOT EXISTS boost_cards(id TEXT PRIMARY KEY,earned_on TEXT NOT NULL,hours INTEGER NOT NULL,created_at TEXT NOT NULL,activated_at INTEGER,expires_at INTEGER);
 CREATE UNIQUE INDEX IF NOT EXISTS boost_activation ON boost_cards(activated_at) WHERE activated_at IS NOT NULL;
 CREATE TABLE IF NOT EXISTS boost_reading_days(date TEXT PRIMARY KEY,card_id TEXT);
 CREATE TABLE IF NOT EXISTS boost_awards(event_key TEXT PRIMARY KEY,card_id TEXT NOT NULL,base_points INTEGER NOT NULL,bonus_points INTEGER NOT NULL,completed_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_actual_times(log_id TEXT PRIMARY KEY,started_at INTEGER NOT NULL,completed_at INTEGER,verified_by TEXT NOT NULL,verified_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_timer_finishes(log_id TEXT NOT NULL,actor_id TEXT NOT NULL,book_id TEXT NOT NULL,finished_at INTEGER NOT NULL,PRIMARY KEY(log_id,actor_id,book_id));
 `);}
 rules():BoostRules|null{const row=this.store.db.prepare("SELECT value FROM settings WHERE key='boost_rules'").get() as {value:string}|undefined;return row?BoostRulesSchema.parse(JSON.parse(row.value)):null;}
 setRules(value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"加速卡规则需要家长设置。");const rules=BoostRulesSchema.parse(value),s=this.store;return s.transaction(()=>{
  if(!s.db.prepare("SELECT 1 FROM settings WHERE key='boost_started'").get()&&rules.enabled){
   s.db.prepare("INSERT INTO settings VALUES('boost_started',?)").run(s.today());
   // Establish already completed blocks without minting a historical backlog.
   const days=(s.db.prepare("SELECT date FROM eligible_days WHERE EXISTS(SELECT 1 FROM active_reading_logs l WHERE l.date=eligible_days.date AND l.backfilled=0) ORDER BY date").all() as {date:string}[]).map(r=>r.date);
   for(const block of this.blocks(days,rules.readingDays))for(const day of block)s.db.prepare("INSERT OR IGNORE INTO boost_reading_days VALUES(?,NULL)").run(day);
  }
  s.db.prepare("INSERT INTO settings VALUES('boost_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));s.audit(viewer.id,"boost-rules","growth");return rules;
 });}
 private blocks(days:string[],size:number){const blocks:string[][]=[];let pending:string[]=[];for(const day of days){if(pending.length&&pending.at(-1)!==previousDay(day))pending=[];pending.push(day);if(pending.length===size){blocks.push(pending);pending=[];}}return blocks;}
 /** Called inside the reading transaction. Consumed dates survive deletion/re-entry. */
 readingChanged(){const rules=this.rules(),s=this.store;if(!rules?.enabled)return;const start=s.db.prepare("SELECT value FROM settings WHERE key='boost_started'").get() as {value:string}|undefined;if(!start)return;
  const days=(s.db.prepare("SELECT date FROM eligible_days WHERE date NOT IN (SELECT date FROM boost_reading_days) AND EXISTS(SELECT 1 FROM active_reading_logs l WHERE l.date=eligible_days.date AND l.backfilled=0) ORDER BY date").all() as {date:string}[]).map(r=>r.date);
  for(const block of this.blocks(days,rules.readingDays)){
   const earned=block.at(-1)!;if(earned<start.value)continue;
   const id=randomUUID();s.db.prepare("INSERT INTO boost_cards(id,earned_on,hours,created_at) VALUES(?,?,?,?)").run(id,earned,rules.hours,s.time());
   for(const day of block)s.db.prepare("INSERT INTO boost_reading_days VALUES(?,?)").run(day,id);
   s.audit("system","boost-earned",id);
  }
 }
 private card(row:Record<string,unknown>):BoostCard{return{id:String(row.id),earnedOn:String(row.earned_on),hours:Number(row.hours),activatedAt:row.activated_at===null?null:new Date(Number(row.activated_at)).toISOString(),expiresAt:row.expires_at===null?null:new Date(Number(row.expires_at)).toISOString()};}
 state():BoostState{const s=this.store;const active=s.db.prepare("SELECT * FROM boost_cards WHERE activated_at<=? AND expires_at>? LIMIT 1").get(s.now(),s.now());return{rules:this.rules(),serverNow:s.time(),available:Number(s.db.prepare("SELECT COUNT(*) AS n FROM boost_cards WHERE activated_at IS NULL").get()!.n),active:active?this.card(active):null,cards:s.db.prepare("SELECT * FROM boost_cards ORDER BY (activated_at IS NOT NULL),rowid DESC LIMIT 100").all().map(r=>this.card(r))};}
 activate(id:string,viewer:Viewer){const s=this.store;return s.transaction(()=>{const row=s.db.prepare("SELECT * FROM boost_cards WHERE id=?").get(id);if(!row)throw new HomeworkError(404,"这张加速卡不存在。");if(row.activated_at!==null)return this.card(row);
  if(s.db.prepare("SELECT 1 FROM boost_cards WHERE expires_at>? AND activated_at<=?").get(s.now(),s.now()))throw new HomeworkError(409,"已有一张加速卡生效，请等它结束后再使用下一张。");
  const now=s.now();s.db.prepare("UPDATE boost_cards SET activated_at=?,expires_at=? WHERE id=? AND activated_at IS NULL").run(now,now+Number(row.hours)*3600000,id);s.audit(viewer.id,"boost-activated",id);return this.card(s.db.prepare("SELECT * FROM boost_cards WHERE id=?").get(id)!);
 });}
 match(points:number,kind:string,timing?:AwardTiming){if(points<=0||!learningKinds.has(kind)||!timing||timing.backfilled||!Number.isSafeInteger(timing.completedAt)||timing.completedAt>this.store.now())return null;
  return this.store.db.prepare("SELECT id FROM boost_cards WHERE activated_at<=? AND expires_at>? LIMIT 1").get(timing.completedAt,timing.completedAt) as {id:string}|undefined;
 }
}
