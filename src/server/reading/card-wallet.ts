import {annualSummer,summerDay,seasonCards,planDay,type Season} from "../../domain/season";
import {addDays} from "../../domain/growth-economy";
import {practiceRewardRules} from "./reward-settings";
import {randomUUID} from "node:crypto";
import {z} from "zod";
import {previousDay} from "../../domain/reading";
import {DaySchema} from "../../domain/calendar";
import {ReadingRepairRulesSchema,type ReadingRepairRules,type ReadingRepairCard,type PracticeRepairCard,type RepairPreview,type CardWalletState,type WalletCardType} from "../../domain/card-wallet";
import {isParent,type Viewer} from "../../domain/accounts";
import {HomeworkError} from "../homework/store";
import type {ReadingStore} from "./store";

/** Entitlements use Shanghai calendar months, with an exclusive next-month boundary. */
export function repairMonthExpiry(month:string){const [year,m]=month.split("-").map(Number);return new Date(Date.UTC(year,m,1)-8*3600000).toISOString();}
export class CardWallet {
 constructor(private store:ReadingStore){store.db.exec(`
 CREATE TABLE IF NOT EXISTS practice_repair_cards(id TEXT PRIMARY KEY,month TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL,used_on TEXT,used_at TEXT,actor_id TEXT);
 CREATE TABLE IF NOT EXISTS reading_repair_cards(id TEXT PRIMARY KEY,month TEXT NOT NULL,slot INTEGER NOT NULL,expires_at TEXT NOT NULL,created_at TEXT NOT NULL,count_rewards INTEGER NOT NULL,used_on TEXT,used_at TEXT,actor_id TEXT,UNIQUE(month,slot));
 CREATE TABLE IF NOT EXISTS reading_repair_links(log_id TEXT PRIMARY KEY,date TEXT NOT NULL UNIQUE,missed_date TEXT NOT NULL UNIQUE,card_id TEXT NOT NULL UNIQUE,count_rewards INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_repair_days(date TEXT PRIMARY KEY,card_id TEXT UNIQUE NOT NULL,count_rewards INTEGER NOT NULL,created_at TEXT NOT NULL);
 `);}
 rules():ReadingRepairRules|null{const row=this.store.db.prepare("SELECT value FROM settings WHERE key='reading_repair_rules'").get();return row?ReadingRepairRulesSchema.parse(JSON.parse(String(row.value))):null;}
 setRules(value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"阅读补卡规则需要家长设置。");const rules=ReadingRepairRulesSchema.parse(value),s=this.store;return s.transaction(()=>{s.db.prepare("INSERT INTO settings VALUES('reading_repair_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));s.audit(viewer.id,"reading-repair-rules","card-wallet");return rules;});}
 private issueCurrent(){const s=this.store;const practiceMonth=s.today().slice(0,7);if(practiceRewardRules(s).repairEnabled)s.db.prepare("INSERT OR IGNORE INTO practice_repair_cards(id,month,expires_at,created_at) VALUES(?,?,?,?)").run(randomUUID(),practiceMonth,repairMonthExpiry(practiceMonth),s.time());const rules=this.rules();if(!rules?.enabled)return;const month=s.today().slice(0,7);for(let slot=1;slot<=rules.monthlyCount;slot++)s.db.prepare("INSERT OR IGNORE INTO reading_repair_cards(id,month,slot,expires_at,created_at,count_rewards) VALUES(?,?,?,?,?,?)").run(randomUUID(),month,slot,repairMonthExpiry(month),s.time(),Number(rules.countRewards));}
 private card(row:Record<string,unknown>):ReadingRepairCard{return{id:String(row.id),month:String(row.month),expiresAt:String(row.expires_at),usedOn:row.used_on===null?null:String(row.used_on),usedAt:row.used_at===null?null:String(row.used_at),countRewards:!!row.count_rewards};}
 private practiceCard(row:Record<string,unknown>):PracticeRepairCard{const {countRewards,...card}=this.card(row);return card;}
 state():CardWalletState{const s=this.store;return s.transaction(()=>{this.issueCurrent();const rules=this.rules(),practice=practiceRewardRules(s),boost=s.boosts.state(),month=s.today().slice(0,7),repairCards=s.db.prepare("SELECT * FROM reading_repair_cards WHERE month=? OR used_on IS NOT NULL ORDER BY month DESC,slot LIMIT 100").all(month).map(r=>this.card(r));
  const hours=new Set<number>(s.db.prepare("SELECT DISTINCT hours FROM boost_cards").all().map(r=>Number(r.hours)));if(boost.rules)hours.add(boost.rules.hours);hours.add(practice.boost.hours);
  const types:WalletCardType[]=[...hours].sort((a,b)=>a-b).map(h=>({key:"boost:"+h,kind:"boost",title:h+"小时加速卡",hours:h,cardId:s.db.prepare("SELECT id FROM boost_cards WHERE hours=? AND activated_at IS NULL ORDER BY rowid LIMIT 1").get(h)?.id as string|undefined,description:"连续计时，不能暂停或叠加。阅读和小练习分别累计赠卡；小练习三科合并，每天实际完成一份计一天，不要求全对，同天多份不重复计天，补做按实际提交日计算；只有消耗小练习补卡才能补上缺少的一天。",source:[boost.rules?.enabled&&boost.rules.hours===h?`每连续阅读${boost.rules.readingDays}天获一张`:"",practice.boost.enabled&&h===practice.boost.hours?`每连续完成${practice.boost.days}天小练习获一张`:""].filter(Boolean).join("；")||"已获得的卡按原时长使用",available:Number(s.db.prepare("SELECT count(*) AS n FROM boost_cards WHERE hours=? AND activated_at IS NULL").get(h)!.n),enabled:practice.boost.enabled&&h===practice.boost.hours||!!boost.rules?.enabled&&boost.rules.hours===h}));
  types.push({key:"reading-repair",kind:"reading_repair",title:"阅读补卡",description:"昨天漏读，用今天的计时阅读和笔记接上。今天只算一天。"+((repairCards.find(c=>c.month===month&&!c.usedOn)?.countRewards??rules?.countRewards)?"计入连续奖励和赠卡，不补发昨天的小脚步。":"修复连续天数，不补发昨天的小脚步。"),source:rules?.enabled?`每月免费${rules.monthlyCount}张，当月使用，月底作废`:"每月赠送规则尚未启用",available:repairCards.filter(c=>c.month===month&&!c.usedOn&&Date.parse(c.expiresAt)>s.now()).length,expiresAt:repairMonthExpiry(month),enabled:!!rules?.enabled});
  const practiceRepairCards=s.db.prepare("SELECT * FROM practice_repair_cards WHERE month=? OR used_on IS NOT NULL ORDER BY month DESC LIMIT 100").all(month).map(r=>this.practiceCard(r));
  types.push({key:"practice-repair",kind:"practice_repair",title:"小练习补卡",description:"消耗一张后，所选日期计入连续练习，按当前赠卡规则累计。不增加答题数，不补发当天小脚步。",source:practice.repairEnabled?"每月免费1张，当月使用，月底作废":"每月赠送已暂停；已发卡仍可使用",available:practiceRepairCards.filter(c=>c.month===month&&!c.usedOn&&Date.parse(c.expiresAt)>s.now()).length,expiresAt:repairMonthExpiry(month),enabled:practice.repairEnabled});
  const seasonRepairDays:string[]=[];
  const row=s.db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_seasons'").get()
   ?s.db.prepare("SELECT body FROM school_seasons WHERE json_extract(body,'$.calendar.start')<=? AND json_extract(body,'$.calendar.end')>=?").get(s.today(),s.today()):undefined;
  const season=row?JSON.parse(String(row.body)) as Season:summerDay(s.today())?annualSummer(Number(s.today().slice(0,4))):undefined;
  if(season){
    const {available,total}=seasonCards(season,s.today());
    for(const d of new Set(season.tasks.map(planDay))){
     if(d<s.today()&&!season.repairs?.[d]&&season.tasks.every(t=>planDay(t)!==d||t.done)&&Number(s.db.prepare("SELECT points FROM ledger WHERE event_key=?").get("homework:"+d)?.points??0)<season.calendar.daily)seasonRepairDays.push(d);
    }
    seasonRepairDays.sort().reverse();
    types.push({key:"season:"+season.id,kind:"season_repair",title:"补作业卡",description:season.calendar.kind+"作业和提升任务都补完后，回到那天的课业补足按时日奖。每张补一天，不改变阶段奖。",source:season.calendar.kind+"开始送 "+total+" 张，本假期内使用",available,enabled:true,expiresAt:addDays(season.calendar.end,1)+"T00:00:00+08:00"});
  }
  return{repairPreview:this.preview(),serverNow:s.time(),types,seasonRepairDays,practiceRepairCards,practiceRepairDays:s.db.prepare("SELECT date FROM practice_repair_days ORDER BY date DESC").all().map(r=>String(r.date)),repairRules:rules,repairCards,repairDays:(s.db.prepare("SELECT date FROM reading_repair_days ORDER BY date DESC").all() as {date:string}[]).map(r=>r.date)};
 });}
 preview():RepairPreview|undefined{
  const s=this.store,today=s.today(),missedDate=previousDay(today);
  const runs=s.readingRuns(),previousDays=runs.get(previousDay(missedDate));
  if(!previousDays||runs.has(missedDate)||s.db.prepare("SELECT 1 FROM reading_repair_links WHERE date=?").get(today))return;
  const reading=this.timedReading(today);
  return {missedDate,previousDays,...(reading?{reading}:{})};
 }
 private timedReading(date:string,logId?:string){
  return this.store.db.prepare(`SELECT l.id AS logId,json_extract(b.data,'$.title') AS title,l.minutes FROM active_reading_logs l
   JOIN reading_actual_times t ON t.log_id=l.id JOIN books b ON b.id=l.book_id
   WHERE l.date=? AND l.backfilled=0 AND length(trim(l.summary))>=2
   AND t.verified_by='timer' AND t.completed_at>t.started_at AND t.completed_at<=?
   AND (? IS NULL OR l.id=?) ORDER BY l.created_at DESC,l.id LIMIT 1`)
   .get(date,this.store.now(),logId??null,logId??null) as RepairPreview["reading"];
 }
 useRepair(id:string,value:unknown,viewer:Viewer){
  const s=this.store;
  return s.transaction(()=>{
   if(!s.db.prepare("SELECT 1 FROM reading_repair_cards WHERE id=?").get(id))throw new HomeworkError(404,"这张阅读补卡不存在，请刷新卡包。");
   const {missedDate,logId}=z.object({missedDate:DaySchema,logId:z.string().uuid()}).strict().parse(value);
   const result=this.linkWithinTransaction(id,missedDate,logId,viewer);
   const date=result.card.usedOn!;
   const pointsAdded=!result.reused&&result.card.countRewards?s.creditReadingStreaks(date,viewer.id,{completedAt:s.now(),backfilled:true}):0;
   if(!result.reused)s.boosts.readingChanged();
   return {...result,pointsAdded,readingStreak:s.readingRuns().get(date)};
  });
 }
 // Called within either the new log's transaction or the existing log's confirmation.
 linkWithinTransaction(id:string,missedDate:string,logId:string,viewer:Viewer){
  const s=this.store,date=s.today();
  const row=s.db.prepare("SELECT * FROM reading_repair_cards WHERE id=?").get(id);
  if(!row)throw new HomeworkError(404,"这张阅读补卡不存在，请刷新卡包。");
  const card=this.card(row);
  if(card.usedOn){
   if(s.db.prepare("SELECT 1 FROM reading_repair_links WHERE card_id=? AND log_id=? AND missed_date=?").get(id,logId,missedDate))return{card,reused:true};
   throw new HomeworkError(409,"这张阅读补卡已经使用过了。");
  }
  if(card.month!==date.slice(0,7)||Date.parse(card.expiresAt)<=s.now())throw new HomeworkError(409,"这张阅读补卡已过期，只能在获赠当月使用。");
  if(this.preview()?.missedDate!==missedDate)throw new HomeworkError(409,"连读情况已变化，请回卡包查看。");
  if(!this.timedReading(date,logId))throw new HomeworkError(409,"请先完成今天的阅读计时并写下笔记。");
  const time=s.time();
  s.db.prepare("INSERT INTO reading_repair_links VALUES(?,?,?,?,?,?)").run(logId,date,missedDate,id,Number(card.countRewards),time);
  s.db.prepare("UPDATE reading_repair_cards SET used_on=?,used_at=?,actor_id=? WHERE id=?").run(date,time,viewer.id,id);
  s.audit(viewer.id,"reading-repair-linked",JSON.stringify({cardId:id,date,missedDate,logId}));
  return{card:{...card,usedOn:date,usedAt:time},reused:false};
 }
 usePracticeRepair(id:string,value:unknown,viewer:Viewer){const {date}=z.object({date:DaySchema}).strict().parse(value),s=this.store;return s.transaction(()=>{
  this.issueCurrent();const row=s.db.prepare("SELECT * FROM practice_repair_cards WHERE id=?").get(id);if(!row)throw new HomeworkError(404,"这张小练习补卡不存在，请刷新卡包。");const card=this.practiceCard(row);
  if(card.usedOn){if(card.usedOn===date)return{card,pointsAdded:0,reused:true};throw new HomeworkError(409,"这张小练习补卡已经使用过了。");}
  if(card.month!==s.today().slice(0,7)||Date.parse(card.expiresAt)<=s.now())throw new HomeworkError(409,"这张小练习补卡已过期，只能在获赠当月使用。");
  if(date>s.today())throw new HomeworkError(400,"只能补今天或过去的日期，不能提前补未来的练习。");
  if(s.db.prepare("SELECT 1 FROM boost_practice_days WHERE date=? UNION SELECT 1 FROM practice_repair_days WHERE date=?").get(date,date))throw new HomeworkError(409,"这一天已计入连续练习，请选择缺少的日期。");
  s.db.prepare("INSERT INTO practice_repair_days VALUES(?,?,?)").run(date,id,s.time());s.db.prepare("UPDATE practice_repair_cards SET used_on=?,used_at=?,actor_id=? WHERE id=? AND used_on IS NULL").run(date,s.time(),viewer.id,id);
  s.boosts.practiceChanged();s.audit(viewer.id,"practice-repair-used",JSON.stringify({cardId:id,date}));return{card:this.practiceCard(s.db.prepare("SELECT * FROM practice_repair_cards WHERE id=?").get(id)!),pointsAdded:0};
 });}

}
