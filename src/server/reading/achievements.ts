import {editionIsbn,volumeTitle} from "./book-identity";
import {createHash,randomUUID} from "node:crypto";
import {isParent,type Viewer} from "../../domain/accounts";
import {recapRange,recapPeriods,type RecapPeriod} from "../../domain/growth-recap";
import {ReadingAchievementRulesSchema,ReadingAchievementClaimSchema,ReadingAchievementQuerySchema,ReadingPaceVerifySchema,BookReviewInputSchema,readingPace,type ReadingPace,type BookReview,type BookRewardState,type ReadingAchievementState,type ReadingRewardReceipt} from "../../domain/reading-achievements";
import {HomeworkError} from "../homework/store";
import type {ReadingStore} from "./store";

type Evidence={id:string;version:number;date:string;start_page:number;end_page:number;minutes:number;backfilled:number};
type Receipt={points:number;claimed_at:string};
export class ReadingAchievements {
 constructor(private store:ReadingStore){store.db.exec(`
 CREATE TABLE IF NOT EXISTS reading_pace_verifications(log_id TEXT PRIMARY KEY,version INTEGER NOT NULL,actor_id TEXT NOT NULL,note TEXT NOT NULL,verified_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_book_reviews(book_id TEXT PRIMARY KEY,revision INTEGER NOT NULL,rating REAL NOT NULL,reflection TEXT NOT NULL,actor_id TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_achievement_claims(claim_key TEXT PRIMARY KEY,points INTEGER NOT NULL,actor_id TEXT NOT NULL,claimed_at TEXT NOT NULL,evidence TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_book_reward_origins(book_id TEXT PRIMARY KEY,imported_finished INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_book_reward_claims(book_id TEXT PRIMARY KEY,identity_key TEXT NOT NULL UNIQUE,claim_key TEXT NOT NULL UNIQUE);
 `);
 // Freeze old imported completions once; future check-ins must not turn historical imports into new prizes.
 store.db.exec(`INSERT OR IGNORE INTO reading_book_reward_origins(book_id,imported_finished)
 SELECT b.id,CASE WHEN b.finished=1 AND (
 NOT EXISTS(SELECT 1 FROM logs l WHERE l.book_id=b.id) OR EXISTS(
 SELECT 1 FROM audit a WHERE a.target=b.id AND a.action IN ('book-status:finished','finish-book')
 AND (a.created_at<(SELECT MIN(l.created_at) FROM logs l WHERE l.book_id=b.id) OR a.rowid<(SELECT MIN(first.rowid) FROM audit first JOIN logs l ON first.target=l.id WHERE first.action='add-log' AND l.book_id=b.id)))) THEN 1 ELSE 0 END FROM books b;`);
 }
 rules(){const row=this.store.db.prepare("SELECT value FROM settings WHERE key='reading_achievement_rules'").get();return ReadingAchievementRulesSchema.parse(row?JSON.parse(String(row.value)):{});}
 rememberBook(id:string,imported:boolean){this.store.db.prepare("INSERT OR IGNORE INTO reading_book_reward_origins VALUES(?,?)").run(id,Number(imported));}
 pace(row:Evidence):ReadingPace{const verified=this.store.db.prepare("SELECT 1 FROM reading_pace_verifications WHERE log_id=? AND version=?").get(row.id,row.version);return readingPace(row.start_page,row.end_page,row.minutes,this.rules().pace,!!verified);}
 verify(id:string,value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长核实这次阅读页数和用时。");const v=ReadingPaceVerifySchema.parse(value);return this.store.transaction(()=>{
  const row=this.store.row(id);if(!row)throw new HomeworkError(404,"这条阅读记录不存在。");if(row.version!==v.version)throw new HomeworkError(409,"阅读记录已修改，请刷新后重新核实。");
  this.store.db.prepare(`INSERT INTO reading_pace_verifications VALUES(?,?,?,?,?) ON CONFLICT(log_id) DO UPDATE SET version=excluded.version,actor_id=excluded.actor_id,note=excluded.note,verified_at=excluded.verified_at`).run(id,v.version,viewer.id,v.note,this.store.time());
  this.store.audit(viewer.id,"verify-reading-pace",id+":"+v.version);return this.store.log(id,viewer);
 });}
 private evidence(start:string,end:string){return this.store.db.prepare("SELECT id,version,date,start_page,end_page,minutes,backfilled FROM active_reading_logs WHERE date BETWEEN ? AND ? ORDER BY date,rowid").all(start,end) as Evidence[];}
 period(period:RecapPeriod,day:string):ReadingAchievementState {
  ReadingAchievementQuerySchema.parse({period,day});if(day>this.store.today())throw new HomeworkError(400,"不能查看未来的阅读奖励。");
  const rules=this.rules(),range=recapRange(period,day),end=range.end<this.store.today()?range.end:this.store.today();
  const daily=new Map<string,number>();let pendingLogs=0;
  for(const row of this.evidence(range.start,end)){
   if(this.pace(row).status==="pending"){pendingLogs++;continue;}
   // Late entries need the existing actual-time verification, not just an arbitrary backdated form.
   if(row.backfilled)continue;
   daily.set(row.date,(daily.get(row.date)??0)+row.minutes);
  }
  const minutes=[...daily.values()].reduce((sum,value)=>sum+value,0);
  const days=[...daily.values()].filter(minutes=>minutes>=rules.minutesPerDay).length;
  const tiers=period==="term"?rules.term:[period==="week"?rules.weekly:rules.monthly];
  return{period,start:range.start,end:range.end,minutesPerDay:rules.minutesPerDay,days,minutes,pendingLogs,enabled:rules.enabled,
   items:tiers.map(t=>{const target=("claimTarget" in t&&typeof t.claimTarget==="number"?t.claimTarget:t.days);const key=`reading-achievement:${period}:${range.start}:${target}`,claim=this.receipt(key);return{key,title:`${recapPeriods[period]}阅读${(t.minutes??t.days*rules.minutesPerDay)}分钟`,target,targetMinutes:(t.minutes??t.days*rules.minutesPerDay),progress:Math.min(days,t.days),points:claim?.points??t.points,claimed:!!claim,claimedAt:claim?.claimed_at??null,eligible:rules.enabled&&!claim&&minutes>=(t.minutes??t.days*rules.minutesPerDay)&&t.points>0};})};
 }
 private receipt(key:string){return this.store.db.prepare("SELECT points,claimed_at FROM reading_achievement_claims WHERE claim_key=?").get(key) as Receipt|undefined;}
 private payout(key:string,points:number,title:string,viewer:Viewer,evidence:unknown):ReadingRewardReceipt {
  const old=this.receipt(key);if(old)return{pointsAdded:0,points:old.points,alreadyClaimed:true,balance:this.store.balance(),claimedAt:old.claimed_at};
  const time=this.store.time();this.store.db.prepare("INSERT INTO reading_achievement_claims VALUES(?,?,?,?,?)").run(key,points,viewer.id,time,JSON.stringify(evidence));
  // Deliberately separate from boostable learning events: claim time cannot multiply stored achievements.
  this.store.db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),key,this.store.today(),points,title,"reading_achievement",viewer.id,time);
  this.store.audit(viewer.id,"claim-reading-achievement",key);
  return{pointsAdded:points,points,alreadyClaimed:false,balance:this.store.balance(),claimedAt:time};
 }
 claim(value:unknown,viewer:Viewer){const v=ReadingAchievementClaimSchema.parse(value);return this.store.transaction(()=>{
  const range=recapRange(v.period,v.day),key=`reading-achievement:${v.period}:${range.start}:${v.target}`;
  if(this.receipt(key))return this.payout(key,0,"",viewer,{});
  const state=this.period(v.period,v.day),item=state.items.find(i=>i.target===v.target);
  if(v.period==="term"&&state.items.filter(i=>!i.claimed).sort((a,b)=>a.target-b.target)[0]?.target!==v.target)throw new HomeworkError(409,"请先领取当前阅读里程碑，再领取下一档奖励。");
  if(!item?.eligible)throw new HomeworkError(409,"这项阅读奖励尚未达标，请查看进度或先核对待纠正记录。");
  return this.payout(item.key,item.points,item.title+" · 成就奖励",viewer,{start:state.start,end:state.end,days:state.days,minutes:state.minutes,metric:"minutes",rules:this.rules()});
 });}
 review(id:string):BookReview|null{const r=this.store.db.prepare("SELECT revision,rating,reflection,updated_at FROM reading_book_reviews WHERE book_id=?").get(id);return r?{revision:Number(r.revision),rating:Number(r.rating),reflection:String(r.reflection),updatedAt:String(r.updated_at)}:null;}
 saveReview(id:string,value:unknown,viewer:Viewer){const v=BookReviewInputSchema.parse(value);return this.store.transaction(()=>{
  const b=this.store.book(id);if(!b.finished)throw new HomeworkError(409,"这本书还未读完，读完后再留下整本书的评价。");
  const old=this.review(id);if(old?.rating===v.rating&&old.reflection===v.reflection)return this.book(id);
  if((old?.revision??0)!==v.revision)throw new HomeworkError(409,"这本书的评价刚更新过，请重新打开后修改。");
  this.store.db.prepare(`INSERT INTO reading_book_reviews VALUES(?,1,?,?,?,?) ON CONFLICT(book_id) DO UPDATE SET revision=reading_book_reviews.revision+1,rating=excluded.rating,reflection=excluded.reflection,actor_id=excluded.actor_id,updated_at=excluded.updated_at`).run(id,v.rating,v.reflection,viewer.id,this.store.time());
  this.store.audit(viewer.id,"save-book-review",id);return this.book(id);
 });}
 private identity(id:string){
  const b=this.store.book(id),digest=(value:string)=>createHash("sha256").update(value).digest("hex");
  if(!b.isbn)return digest("book:"+[b.title,b.author,b.publisher].map(editionIsbn).join("|"));
  const isbn=editionIsbn(b.isbn),original=digest("isbn:"+isbn);
  // Keep the original receipt, including protection against transferring a removed ISBN.
  // Only a different volume still sharing that ISBN gets its own receipt.
  const owner=this.store.db.prepare("SELECT b.data FROM reading_book_reward_claims c JOIN books b ON b.id=c.book_id WHERE c.identity_key=? AND c.book_id<>?").get(original,id);
  if(owner){
   const other=JSON.parse(String(owner.data));
   if(editionIsbn(other.isbn)===isbn&&volumeTitle(other.title)!==volumeTitle(b.title))
    return digest("volume:"+isbn+"|"+volumeTitle(b.title));
  }
  return original;
 }
 book(id:string):BookRewardState {
  const b=this.store.book(id),rules=this.rules(),review=this.review(id);
  const prior=this.store.db.prepare("SELECT claim_key FROM reading_book_reward_claims WHERE book_id=? OR identity_key=?").get(id,this.identity(id)),claim=prior?this.receipt(String(prior.claim_key)):undefined;
  const rows=this.store.db.prepare("SELECT id,version,date,start_page,end_page,minutes,backfilled FROM active_reading_logs WHERE book_id=?").all(id) as Evidence[];
  const pendingLogs=rows.filter(r=>this.pace(r).status==="pending").length;
  const imported=!!this.store.db.prepare("SELECT 1 FROM reading_book_reward_origins WHERE book_id=? AND imported_finished=1").get(id);
  const valid=rows.filter(r=>r.date<=this.store.today()&&!r.backfilled&&this.pace(r).status!=="pending");
  const points=claim?.points??(b.totalPages?Math.floor(b.totalPages/rules.pagesPerPoint+.5):0);
  const reason=claim?"已领取读完奖励":!rules.enabled?"阅读成就奖励暂未启用":imported?"这本书是录入书架时已读完的历史书，不发读完奖励":!rows.length?"需要真实阅读打卡，历史已读书不发奖励":!b.totalPages?"先补充书籍总页数":!b.finished?"读完这本书后再领取":pendingLogs?"请先核对这本书的待纠正记录":!valid.some(r=>r.end_page>=b.totalPages!)?"需要到末页的有效阅读记录；补记请家长核实实际时间":!review?"打星并写下读后感，即可领取":points===0?"按页数四舍五入，本书奖励为0个小脚步":"可以领取读完奖励";
  return{bookId:id,rewardExcluded:imported||!rows.length,review,points,pagesPerPoint:rules.pagesPerPoint,claimed:!!claim,claimedAt:claim?.claimed_at??null,pendingLogs,enabled:rules.enabled,eligible:!claim&&rules.enabled&&!imported&&!!b.totalPages&&b.finished&&!pendingLogs&&valid.some(r=>r.end_page>=b.totalPages!)&&!!review&&points>0,reason};
 }
 claimBook(id:string,viewer:Viewer){return this.store.transaction(()=>{
  const state=this.book(id),old=this.store.db.prepare("SELECT claim_key FROM reading_book_reward_claims WHERE book_id=? OR identity_key=?").get(id,this.identity(id));
  if(old)return this.payout(String(old.claim_key),0,"",viewer,{});
  if(!state.eligible)throw new HomeworkError(409,state.reason);
  const key="reading-book:"+id,b=this.store.book(id);this.store.db.prepare("INSERT INTO reading_book_reward_claims VALUES(?,?,?)").run(id,this.identity(id),key);
  return this.payout(key,state.points,`读完《${b.title}》`,viewer,{bookId:id,totalPages:b.totalPages,review:state.review,rules:this.rules()});
 });}
}
