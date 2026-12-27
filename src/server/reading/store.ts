import {sameVolume} from "./book-identity";
import {summerDay} from "../../domain/season";
import {ReadingAchievements} from "./achievements";
import {HomeworkDeadlines} from "./homework-deadlines";
import {CardWallet} from "./card-wallet";
import {BoostCards} from "./boost-cards";
import type {AwardTiming} from "../../domain/boost-cards";
import {z} from "zod";
import {studentProfile} from "./student-profile";
import { FamilyShop } from "./family-shop";
import { Activities } from "./activities";
import type { RedemptionInput } from "../../domain/growth-economy";
import { HOMEWORK_DAILY_STEPS, HomeworkRewardRulesSchema, type HomeworkRewardRules, type HomeworkRewardStatus } from "../../domain/homework-reward";
import { DaySchema } from "../../domain/calendar";
import {DatabaseSync} from "node:sqlite";
import {randomUUID,createHash} from "node:crypto";
import {mkdirSync,readFileSync,writeFileSync,unlinkSync} from "node:fs";
import {join} from "node:path";
import {BookCreateSchema,type ShelfStatus,BookEditSchema,ReadingLogSchema,ReadingReplyInput,type ReadingReply,ReadingDeleteSchema,ReadingRulesSchema,RewardInputSchema,WishInputSchema,WishDecisionSchema,DEFAULT_READING_RULES,continuesReading,streaks,bookReadingStreaks,uniquePages,previousDay,rewardExpired,type ReadingRules,type ReadingBook,type ReadingLog,type ReadingHistoryPage,type ReadingReview,type CatalogBook,type Reward,type Wish,type Redemption,type ReadingState} from "../../domain/reading";
import {shanghaiDay} from "../../domain/homework";
import {isParent,type Viewer} from "../../domain/accounts";
import {HomeworkError} from "../homework/store";
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Row={id:string;book_id:string;version:number;date:string;start_page:number;end_page:number;minutes:number;summary:string;chapter:string;reflection:string;excerpt:string;image_id:string|null;actor_id:string;backfilled:number;created_at:string;updated_at:string;review_status:ReadingLog["reviewStatus"];review:string|null;input_hash:string};
export type ReadingJob={id:number;log_id:string;version:number;attempts:number};
export class BookEditConflict extends HomeworkError { readonly code="BOOK_UPDATED"; constructor(){super(409,"书籍信息刚更新过，请读取最新信息后再保存。你的填写仍保留。");} }
export class ReadingStore{
 readonly achievements:ReadingAchievements;
 readonly deadlines:HomeworkDeadlines;
 readonly db:DatabaseSync;readonly shop:FamilyShop;readonly activities:Activities;readonly boosts:BoostCards;readonly wallet:CardWallet;
 constructor(readonly directory:string,readonly now=Date.now){mkdirSync(directory,{recursive:true,mode:0o700});mkdirSync(join(directory,"images"),{recursive:true,mode:0o700});this.db=new DatabaseSync(join(directory,"reading.sqlite"));this.db.exec(`PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY,data TEXT NOT NULL,finished INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS book_shelf_marks(book_id TEXT PRIMARY KEY REFERENCES books(id),status TEXT NOT NULL CHECK(status IN ('unread','wanted','reading')));
 CREATE TABLE IF NOT EXISTS logs(id TEXT PRIMARY KEY,book_id TEXT NOT NULL,version INTEGER NOT NULL,date TEXT NOT NULL,start_page INTEGER NOT NULL,end_page INTEGER NOT NULL,minutes INTEGER NOT NULL,summary TEXT NOT NULL,chapter TEXT NOT NULL,reflection TEXT NOT NULL,excerpt TEXT NOT NULL,image_id TEXT,actor_id TEXT NOT NULL,backfilled INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,review_status TEXT NOT NULL,review TEXT,input_hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reading_replies(
 log_id TEXT NOT NULL REFERENCES logs(id),version INTEGER NOT NULL,question TEXT NOT NULL,answer TEXT NOT NULL,
 revision INTEGER NOT NULL,actor_id TEXT NOT NULL,PRIMARY KEY(log_id,version,question));
 CREATE TABLE IF NOT EXISTS deleted_reading_logs(id TEXT PRIMARY KEY,version INTEGER NOT NULL,actor_id TEXT NOT NULL,deleted_at TEXT NOT NULL);
 CREATE VIEW IF NOT EXISTS active_reading_logs AS SELECT logs.rowid AS rowid,logs.* FROM logs WHERE NOT EXISTS(SELECT 1 FROM deleted_reading_logs WHERE deleted_reading_logs.id=logs.id);
 CREATE INDEX IF NOT EXISTS logs_date ON logs(date);
 CREATE INDEX IF NOT EXISTS logs_book_date ON logs(book_id,date);
 CREATE TABLE IF NOT EXISTS eligible_days(date TEXT PRIMARY KEY,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY,event_key TEXT UNIQUE NOT NULL,date TEXT NOT NULL,points INTEGER NOT NULL,label TEXT NOT NULL,kind TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS ledger_date ON ledger(date);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS rewards(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,cost INTEGER NOT NULL,active INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS reward_deadlines(reward_id TEXT PRIMARY KEY,expires_on TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS redemptions(id TEXT PRIMARY KEY,reward_id TEXT NOT NULL,reward_title TEXT NOT NULL,cost INTEGER NOT NULL,status TEXT NOT NULL,actor TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS wishes(id TEXT PRIMARY KEY,title TEXT NOT NULL,description TEXT NOT NULL,actor_id TEXT NOT NULL,status TEXT NOT NULL,reward_id TEXT UNIQUE,note TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,decision_hash TEXT);
 CREATE INDEX IF NOT EXISTS wishes_status ON wishes(status);
 CREATE TABLE IF NOT EXISTS reading_timer_starts(log_id TEXT NOT NULL,actor_id TEXT NOT NULL,book_id TEXT NOT NULL,started_at INTEGER NOT NULL,PRIMARY KEY(log_id,actor_id,book_id));
 CREATE TABLE IF NOT EXISTS review_jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,log_id TEXT NOT NULL,version INTEGER NOT NULL,status TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,UNIQUE(log_id,version));
 CREATE TABLE IF NOT EXISTS review_budget(day TEXT PRIMARY KEY,calls INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,bytes INTEGER NOT NULL,mime TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS catalog_cache(id TEXT PRIMARY KEY,data TEXT NOT NULL,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS lookup_budget(day TEXT PRIMARY KEY,calls INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created_at TEXT NOT NULL);
 UPDATE review_jobs SET status=CASE WHEN attempts<3 THEN 'queued' ELSE 'failed' END WHERE status='running';UPDATE logs SET review_status=COALESCE((SELECT status FROM review_jobs WHERE log_id=logs.id AND version=logs.version),'failed') WHERE review_status='running' AND NOT EXISTS(SELECT 1 FROM deleted_reading_logs WHERE deleted_reading_logs.id=logs.id);`);
 this.shop=new FamilyShop(this);this.activities=new Activities(this);this.boosts=new BoostCards(this);this.wallet=new CardWallet(this);this.deadlines=new HomeworkDeadlines(this);this.achievements=new ReadingAchievements(this);

 }
 close(){this.db.close();} transaction<T>(work:()=>T):T{this.db.exec("BEGIN IMMEDIATE");try{const v=work();this.db.exec("COMMIT");return v;}catch(e){this.db.exec("ROLLBACK");throw e;}}
 today(){return shanghaiDay(this.now());} time(){return new Date(this.now()).toISOString();}
 audit(actor:string,action:string,target:string){this.db.prepare("INSERT INTO audit VALUES(?,?,?,?,?)").run(randomUUID(),actor,action,target,this.time());}
 rules():ReadingRules{const row=this.db.prepare("SELECT value FROM settings WHERE key='rules'").get() as {value:string}|undefined;return row?ReadingRulesSchema.parse(JSON.parse(row.value)):structuredClone(DEFAULT_READING_RULES);}
 setRules(value:unknown,actor:string){const rules=ReadingRulesSchema.parse(value);this.transaction(()=>{this.db.prepare("INSERT INTO settings VALUES('rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));this.audit(actor,"update-rules","reading");});return rules;}
 catalog(id:string){const r=this.db.prepare("SELECT data FROM catalog_cache WHERE id=?").get(id) as {data:string}|undefined;return r?JSON.parse(r.data) as CatalogBook:null;}
 cache(books:CatalogBook[]){this.transaction(()=>{for(const b of books)this.db.prepare("INSERT INTO catalog_cache VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,expires_at=excluded.expires_at").run(b.id,JSON.stringify(b),this.now()+86400000);this.db.prepare("DELETE FROM catalog_cache WHERE expires_at<?").run(this.now());});}
 reserveLookup(){this.transaction(()=>{const day=this.today();this.db.prepare("INSERT OR IGNORE INTO lookup_budget VALUES(?,0)").run(day);if((this.db.prepare("SELECT calls FROM lookup_budget WHERE day=?").get(day) as {calls:number}).calls>=40)throw new HomeworkError(429,"今天查书次数较多，可以直接填写书名添加。");this.db.prepare("UPDATE lookup_budget SET calls=calls+1 WHERE day=?").run(day);});}
 private checkFinishDate(value:string|null|undefined,allowed:boolean){
  if(value && !allowed)throw new HomeworkError(409,"请先将书籍标为已读完，再填写读完时间。");
  if(value && value>this.today())throw new HomeworkError(400,"读完时间不能晚于今天。");
 }
 addBook(value:unknown,actor:string){return this.addBookResult(value,actor).book;}
 addBookResult(value:unknown,actor:string){
  const {shelfStatus,...input}=BookCreateSchema.parse(value),catalog=input.catalogId?this.catalog(input.catalogId):null;
  this.checkFinishDate(input.finishedOn,shelfStatus==="finished");
  if(input.catalogId&&!catalog)throw new HomeworkError(409,"查书结果已过期，请重新搜索或手动添加。");
  const data={...input,...(catalog?{title:catalog.title,author:catalog.author,isbn:catalog.isbn,publisher:catalog.publisher,totalPages:input.totalPages||catalog.totalPages}:{}),description:catalog?.description||"",sourceUrl:catalog?.sourceUrl||null};
  return this.transaction(()=>{
   const rows=this.db.prepare("SELECT id,data FROM books").all() as {id:string;data:string}[];
   const same=rows.find(r=>sameVolume(data,JSON.parse(r.data)));
   if(same)return {book:this.book(same.id),alreadyOnShelf:true};
   if(rows.length>=500)throw new HomeworkError(409,"书架已有500本书，请先整理。");
   const id=randomUUID();
   this.db.prepare("INSERT INTO books VALUES(?,?,0,?)").run(id,JSON.stringify(data),this.time());
   this.achievements.rememberBook(id,shelfStatus==="finished");
   if(shelfStatus!=="unread")this.writeShelfStatus(id,shelfStatus);
   this.audit(actor,"add-book",id);
   if(shelfStatus==="finished")this.audit(actor,"book-status:finished",id);
   return {book:this.book(id),alreadyOnShelf:false};
  });
 }
 editBook(id:string,value:unknown,actor:string){const input=BookEditSchema.parse(value);return this.transaction(()=>{
  const row=this.db.prepare("SELECT data,finished FROM books WHERE id=?").get(id) as {data:string;finished:number}|undefined;if(!row)throw new HomeworkError(404,"这本书不存在。");
  const old=JSON.parse(row.data),fields=["title","author","isbn","publisher","totalPages"] as const;
  this.checkFinishDate(input.finishedOn,this.book(id).finished || !!old.finishedOn);
  const sameFinish=input.finishedOn===undefined || (old.finishedOn??null)===input.finishedOn;
  if(sameFinish && fields.every(field=>old[field]===input[field]))return this.book(id);
  if(hash(old)!==input.revision)throw new BookEditConflict();
  const last=(this.db.prepare("SELECT MAX(end_page) AS n FROM active_reading_logs WHERE book_id=?").get(id) as {n:number|null}).n;
  if(input.totalPages!==null&&last&&input.totalPages<last)throw new HomeworkError(400,`已经记录到第${last}页，总页数不能少于${last}页。请核对页数，或先修改对应阅读记录。`);
  const duplicate=(this.db.prepare("SELECT data FROM books WHERE id<>?").all(id) as {data:string}[]).some(row=>sameVolume(input,JSON.parse(row.data)));
  if(duplicate)throw new HomeworkError(409,"书架里已有这本书，不能覆盖或合并另一册的阅读记录。");
  const identityChanged=["title","author","isbn","publisher"].some(field=>old[field]!==input[field as "title"]);
  const {revision:_revision,...metadata}=input;
  this.db.prepare("UPDATE books SET data=? WHERE id=?").run(JSON.stringify({...old,...metadata,...(identityChanged?{catalogId:null,description:"",sourceUrl:null}:{})}),id);
  this.audit(actor,"update-book",id);return this.book(id);
 });}
 book(id:string):ReadingBook{
  const row=this.db.prepare("SELECT b.*,m.status FROM books b LEFT JOIN book_shelf_marks m ON m.book_id=b.id WHERE b.id=?").get(id) as {id:string;data:string;status:Exclude<ShelfStatus,"finished">|null;finished:number;created_at:string}|undefined;
  if(!row)throw new HomeworkError(404,"这本书不存在。");
  const data=JSON.parse(row.data);
  const logs=this.db.prepare("SELECT date,start_page AS startPage,end_page AS endPage,minutes FROM active_reading_logs WHERE book_id=? ORDER BY date,rowid").all(id) as {date:string;startPage:number;endPage:number;minutes:number}[];
  // Recompute from active evidence, including old logs. Missing earlier check-ins do not mean an unfinished book.
  const completion=data.totalPages?logs.find(log=>log.endPage>=data.totalPages):undefined;
  const finished=!!row.finished||!!completion;
  return{...data,id,revision:hash(data),finishedOn:data.finishedOn??completion?.date??null,
   shelfStatus:finished?"finished":row.status??(logs.length?"reading":"unread"),finished,
   finishedAutomatically:!row.finished&&!!completion,createdAt:row.created_at,uniquePages:uniquePages(logs),
   minutes:logs.reduce((s,log)=>s+log.minutes,0),logCount:logs.length,rewardHistoryOnly:!logs.length||!!this.db.prepare("SELECT 1 FROM reading_book_reward_origins WHERE book_id=? AND imported_finished=1").get(id),
   furthestReadPage:logs.length?Math.max(...logs.map(log=>log.endPage)):null,lastReadPage:logs.at(-1)?.endPage??null};
 }
 private writeShelfStatus(id:string,status:ShelfStatus){
  this.db.prepare("UPDATE books SET finished=? WHERE id=?").run(Number(status==="finished"),id);
  if(status==="finished")this.db.prepare("DELETE FROM book_shelf_marks WHERE book_id=?").run(id);
  else this.db.prepare("INSERT INTO book_shelf_marks(book_id,status) VALUES(?,?) ON CONFLICT(book_id) DO UPDATE SET status=excluded.status").run(id,status);
 }
 setShelfStatus(id:string,status:ShelfStatus,actor:string){
  return this.transaction(()=>{
   const book=this.book(id);
   if(book.shelfStatus===status)return book;
   if(book.finishedAutomatically&&status!=="finished")throw new HomeworkError(409,"阅读记录已到末页，系统自动标为已读完；页数有误时请修改阅读记录或书籍总页数。重读仍可正常打卡。");
   if(status==="finished"&&!this.db.prepare("SELECT 1 FROM logs WHERE book_id=? LIMIT 1").get(id))this.db.prepare("UPDATE reading_book_reward_origins SET imported_finished=1 WHERE book_id=?").run(id);
   this.writeShelfStatus(id,status);
   this.audit(actor,"book-status:"+status,id);
   return this.book(id);
  });
 }
 finishBook(id:string,finished:boolean,actor:string){return this.setShelfStatus(id,finished?"finished":"reading",actor);}
 row(id:string){return this.db.prepare("SELECT * FROM active_reading_logs WHERE id=?").get(id) as Row|undefined;}
 private bookRuns(bookIds:string[]){
  if(!bookIds.length)return bookReadingStreaks([]);
  const ids=[...new Set(bookIds)];
  const days=this.db.prepare(`SELECT DISTINCT book_id AS bookId,date FROM active_reading_logs WHERE book_id IN (${ids.map(()=>"?").join(",")})`).all(...ids) as {bookId:string;date:string}[];
  return bookReadingStreaks(days);
 }
 readingLinks(rewardsOnly=false){
  const rows=this.db.prepare(`SELECT r.date FROM reading_repair_links r JOIN active_reading_logs l ON l.id=r.log_id
   WHERE (?=0 OR r.count_rewards=1)`).all(Number(rewardsOnly));
  return new Set(rows.map(r=>String(r.date)));
 }
 readingRuns(){
  const links=this.readingLinks();
  const runs=new Map<string,number>();let previous="",run=0;
  for(const date of this.streakDates()){run=continuesReading(previous,date,links)?run+1:1;runs.set(date,run);previous=date;}
  return runs;
 }
 historyPage(viewer:Viewer,query:{bookId:string|null;date:string|null;offset:number;limit:number;includeRepairs:boolean}):ReadingHistoryPage{
  const {bookId,date,offset,limit,includeRepairs}=query;
  // Only legacy calendar repairs have their own row. Merge them before paging.
  const source=`SELECT id,date,rowid AS position,NULL AS repairedAt FROM active_reading_logs
    WHERE (? IS NULL OR book_id=?) AND (? IS NULL OR date=?)
    UNION ALL
    SELECT NULL,date,0,created_at FROM reading_repair_days
    WHERE ?=1 AND (? IS NULL OR date=?)`;
  const args=[bookId,bookId,date,date,Number(includeRepairs&&!bookId),date,date];
  const counts=this.db.prepare(`SELECT COUNT(*) AS total,COUNT(repairedAt) AS repairCount FROM (${source})`).get(...args) as {total:number;repairCount:number};
  const rows=this.db.prepare(`SELECT * FROM (${source}) ORDER BY date DESC,position DESC LIMIT ? OFFSET ?`)
   .all(...args,limit,offset) as {id:string|null;date:string;repairedAt:string|null}[];
  const readingRuns=this.readingRuns();
  const logs=this.logs(rows.flatMap(row=>row.id?[row.id]:[]),viewer,readingRuns);
  let next=0;
  const items=rows.map(row=>row.repairedAt===null?logs[next++]:{
   date:row.date,repairedAt:row.repairedAt,readingStreak:readingRuns.get(row.date)??1
  });
  // Linked repairs are already part of a real row; count them without adding a page slot.
  const linked=includeRepairs?Number(this.db.prepare(`SELECT count(*) AS n FROM reading_repair_links r
    JOIN active_reading_logs l ON l.id=r.log_id WHERE (? IS NULL OR l.book_id=?) AND (? IS NULL OR l.date=?)`)
    .get(bookId,bookId,date,date)?.n):0;
  return {...counts,...(linked?{linkedRepairCount:linked}:{}),items};
 }
 logs(ids:string[],viewer:Viewer,readingRuns=this.readingRuns()){
  const runs=this.bookRuns(ids.map(id=>{const row=this.row(id);if(!row)throw new HomeworkError(404,"这条阅读记录不存在。");return row.book_id;}));
  return ids.map(id=>this.log(id,viewer,runs,readingRuns));
 }
 log(id:string,viewer:Viewer,runs?:ReturnType<typeof bookReadingStreaks>,readingRuns?:Map<string,number>):ReadingLog{const r=this.row(id);if(!r)throw new HomeworkError(404,"这条阅读记录不存在。");const actual=this.db.prepare("SELECT started_at,completed_at,verified_by FROM reading_actual_times WHERE log_id=?").get(id);const link=this.db.prepare("SELECT missed_date FROM reading_repair_links WHERE log_id=?").get(id);return{...(link?{missedDate:String(link.missed_date)}:{}),...(actual?{actualTime:{startedAt:new Date(Number(actual.started_at)).toISOString(),completedAt:actual.completed_at===null?null:new Date(Number(actual.completed_at)).toISOString(),source:actual.verified_by==="timer"?"timer" as const:"parent" as const}}:{}),pace:this.achievements.pace(r),replies:this.replies(id),id:r.id,version:r.version,bookId:r.book_id,date:r.date,readingStreak:(readingRuns??this.readingRuns()).get(r.date)??0,bookStreak:(runs??this.bookRuns([r.book_id])).get(r.book_id)?.get(r.date)??1,startPage:r.start_page,endPage:r.end_page,minutes:r.minutes,summary:r.summary,chapter:r.chapter,reflection:r.reflection,excerpt:r.excerpt,imageId:r.image_id,actorId:r.actor_id,backfilled:!!r.backfilled,createdAt:r.created_at,updatedAt:r.updated_at,reviewStatus:r.review_status,review:r.review?JSON.parse(r.review):null,canEdit:isParent(viewer)||r.actor_id===viewer.id};}
 image(id:string){const row=this.db.prepare("SELECT mime FROM images WHERE id=?").get(id) as {mime:string}|undefined;if(!row)throw new HomeworkError(404,"阅读依据照片不存在。");return{mime:row.mime,bytes:readFileSync(join(this.directory,"images",id))};}
 startTimer(logId:string,bookId:string,viewer:Viewer){
  this.book(bookId);
  const now=this.now();
  this.transaction(()=>{
   this.db.prepare("DELETE FROM reading_timer_starts WHERE started_at<?").run(now-366*86400000);
   this.db.prepare("INSERT OR IGNORE INTO reading_timer_starts VALUES(?,?,?,?)").run(logId,viewer.id,bookId,now);
  });
  return {saved:true};
 }
 stopTimer(logId:string,bookId:string,viewer:Viewer){this.book(bookId);return this.transaction(()=>{const start=this.db.prepare("SELECT started_at FROM reading_timer_starts WHERE log_id=? AND actor_id=? AND book_id=?").get(logId,viewer.id,bookId);if(!start)return{saved:false};this.db.prepare("INSERT OR IGNORE INTO reading_timer_finishes VALUES(?,?,?,?)").run(logId,viewer.id,bookId,this.now());return{saved:true};});}
 verifyReading(id:string,value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"请家长核实实际阅读时间。");const v=z.object({version:z.number().int().positive(),startedAt:z.string().datetime({offset:true}),note:z.string().trim().min(1).max(300)}).strict().parse(value);return this.transaction(()=>{const row=this.row(id);if(!row)throw new HomeworkError(404,"这条阅读记录不存在。");const started=Date.parse(v.startedAt);if(started>this.now()||shanghaiDay(started)!==row.date)throw new HomeworkError(400,"实际开始日期须与这条阅读记录一致，不能把次日补读算回前一天。");const old=this.db.prepare("SELECT started_at FROM reading_actual_times WHERE log_id=?").get(id);if(old){if(Number(old.started_at)===started)return{log:this.log(id,viewer),pointsAdded:0};throw new HomeworkError(409,"这条实际阅读时间已经核实，请刷新查看。");}if(row.version!==v.version)throw new HomeworkError(409,"阅读记录已更新，请刷新后再核实。");this.db.prepare("INSERT INTO reading_actual_times VALUES(?,?,NULL,?,?)").run(id,started,viewer.id,this.time());this.db.prepare("UPDATE logs SET backfilled=0 WHERE id=?").run(id);const pointsAdded=this.credit(row.date,viewer.id,true,{completedAt:this.now(),backfilled:true});this.boosts.readingChanged();this.audit(viewer.id,"verify-reading-time",JSON.stringify({id,startedAt:v.startedAt,note:v.note}));return{log:this.log(id,viewer),pointsAdded};});}
 save(value:unknown,viewer:Viewer){let input=ReadingLogSchema.parse(value);const timedStart=this.db.prepare("SELECT started_at FROM reading_timer_starts WHERE log_id=? AND actor_id=? AND book_id=?").get(input.id,viewer.id,input.bookId);if(!this.row(input.id)&&timedStart)input={...input,date:shanghaiDay(Number(timedStart.started_at))};if(this.db.prepare("SELECT 1 FROM deleted_reading_logs WHERE id=?").get(input.id))throw new HomeworkError(409,"这条阅读记录已删除，不能再次保存；请开始新的阅读记录。");const book=this.book(input.bookId),old=this.row(input.id),today=this.today();if(input.date>today||!old&&Date.parse(today)-Date.parse(input.date)>366*86400000)throw new HomeworkError(400,"请选择今天或过去一年内的阅读日期。");if(book.totalPages&&input.endPage>book.totalPages)throw new HomeworkError(400,"阅读页码超过这本书的总页数。");if(old&&(!isParent(viewer)&&old.actor_id!==viewer.id))throw new HomeworkError(403,"这条记录由家长或另一账号录入，请家长修改。");if(old&&(old.date!==input.date||old.book_id!==input.bookId))throw new HomeworkError(409,"修改时书籍和日期保持原样；其他阅读请新增记录。");
 // A lost acknowledgement or a second form must not create another review job.
 // Explicit "再记一次" is a genuine separate session, even when rereading the same pages.
 if(input.repair&&input.version!==0)throw new HomeworkError(409,"已有记录请从卡包确认补卡。");
 if(!old&&input.version===0&&!input.separateSession){
  const candidates=this.db.prepare("SELECT * FROM active_reading_logs WHERE actor_id=? AND book_id=? AND date=? AND created_at>=? ORDER BY rowid DESC").all(viewer.id,input.bookId,input.date,new Date(this.now()-10*60000).toISOString()) as Row[];
  const duplicate=candidates.find(row=>row.start_page===input.startPage&&row.end_page===input.endPage&&row.minutes===input.minutes&&row.summary===input.summary&&row.chapter===input.chapter&&row.reflection===input.reflection&&row.excerpt===input.excerpt&&(input.image?!!row.image_id&&readFileSync(join(this.directory,"images",row.image_id)).equals(Buffer.from(input.image,"base64")):!row.image_id));
  if(duplicate&&input.repair)throw new HomeworkError(409,"今天已有相同记录，请回卡包查看。");
  if(duplicate)return{log:this.log(duplicate.id,viewer),book:this.book(input.bookId),pointsAdded:0,reused:true};
 }
 let imageId=input.keepImage?old?.image_id||null:null,newImage:string|null=null;
 if(input.image){const bytes=Buffer.from(input.image,"base64");if(bytes.length>2000000||bytes.length<4||!bytes.subarray(0,3).equals(Buffer.from([255,216,255])))throw new HomeworkError(400,"请使用压缩后不超过2MB的JPEG照片。");if((this.db.prepare("SELECT COALESCE(SUM(bytes),0) AS n FROM images").get() as {n:number}).n+bytes.length>200*1024*1024)throw new HomeworkError(507,"阅读照片空间已满，可以先用文字原文记录。");if(old?.image_id&&readFileSync(join(this.directory,"images",old.image_id)).equals(bytes)){imageId=old.image_id;}else{newImage=randomUUID();writeFileSync(join(this.directory,"images",newImage),bytes,{mode:0o600,flag:"wx"});imageId=newImage;}}
 const {separateSession:_separateSession,...logInput}=input;const fingerprint=hash({...logInput,image:undefined,keepImage:undefined,version:undefined,imageId});if(old&&old.input_hash===fingerprint)return{log:this.log(old.id,viewer),book:this.book(input.bookId),pointsAdded:0};
 try{return this.transaction(()=>{const current=this.row(input.id);if((current?.version||0)!==input.version)throw new HomeworkError(409,"这条记录刚更新过，请刷新后再修改。");if(!current&&(this.db.prepare("SELECT COUNT(*) AS n FROM logs WHERE date=?").get(input.date) as {n:number}).n>=20)throw new HomeworkError(429,"同一天最多记录20次阅读，可以修改已有记录累计时长。");if((this.db.prepare("SELECT COUNT(*) AS n FROM logs").get() as {n:number}).n>=20000&&!current)throw new HomeworkError(409,"阅读档案需要整理，请联系家长。");if(newImage){const bytes=readFileSync(join(this.directory,"images",newImage));this.db.prepare("INSERT INTO images VALUES(?,?,'image/jpeg')").run(newImage,bytes.length);}const start=this.db.prepare("SELECT started_at FROM reading_timer_starts WHERE log_id=? AND actor_id=? AND book_id=?").get(input.id,viewer.id,input.bookId);
 const started=Number(start?.started_at),elapsed=this.now()-started;
 const finish=this.db.prepare("SELECT finished_at FROM reading_timer_finishes WHERE log_id=? AND actor_id=? AND book_id=?").get(input.id,viewer.id,input.bookId);
 const completed=finish?Number(finish.finished_at):this.now();
 // A stale start alone is not proof of a completed reading; parents can verify forgotten submissions.
 const overnight=!current && elapsed>=0 && elapsed<=366*86400000 && shanghaiDay(started)===input.date && (finish?completed>=started&&completed-started<=12*3600000:elapsed<=12*3600000);
 const timing:AwardTiming={completedAt:completed,backfilled:current!==undefined||(!overnight&&input.date!==today)||(overnight&&(!finish&&elapsed>12*3600000||completed<started||completed-started>12*3600000))};
 if(!current&&overnight)this.db.prepare("INSERT OR IGNORE INTO reading_actual_times VALUES(?,?,?,?,?)").run(input.id,started,finish?completed:null,"timer",this.time());
 const version=input.version+1,time=this.time();this.db.prepare(`INSERT INTO logs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,start_page=excluded.start_page,end_page=excluded.end_page,minutes=excluded.minutes,summary=excluded.summary,chapter=excluded.chapter,reflection=excluded.reflection,excerpt=excluded.excerpt,image_id=excluded.image_id,updated_at=excluded.updated_at,review_status='queued',review=NULL,input_hash=excluded.input_hash`).run(input.id,input.bookId,version,input.date,input.startPage,input.endPage,input.minutes,input.summary,input.chapter,input.reflection,input.excerpt,imageId,current?.actor_id||viewer.id,current?.backfilled??Number(input.date!==today&&!overnight),current?.created_at||time,time,"queued",null,fingerprint);
 if(input.repair)this.wallet.linkWithinTransaction(input.repair.repairCardId,input.repair.missedDate,input.id,viewer);
 if(!current)this.db.prepare("DELETE FROM book_shelf_marks WHERE book_id=? AND status IN ('unread','wanted')").run(input.bookId);
 this.db.prepare("UPDATE review_jobs SET status='superseded' WHERE log_id=? AND status='queued'").run(input.id);this.db.prepare("INSERT INTO review_jobs(log_id,version,status) VALUES(?,?,'queued')").run(input.id,version);this.db.prepare("DELETE FROM reading_timer_starts WHERE log_id=? AND actor_id=?").run(input.id,viewer.id);const pointsAdded=this.credit(input.date,viewer.id,overnight,timing,!!input.repair);this.audit(viewer.id,current?"update-log":"add-log",input.id);return{log:this.log(input.id,viewer),book:this.book(input.bookId),pointsAdded};});}catch(e){if(newImage)unlinkSync(join(this.directory,"images",newImage));throw e;}}
 removeLog(id:string,value:unknown,viewer:Viewer):{deleted:true;id:string;date:string;book:ReadingBook;alreadyDeleted?:boolean}{const input=ReadingDeleteSchema.parse(value);return this.transaction(()=>{
  const original=this.db.prepare("SELECT * FROM logs WHERE id=?").get(id) as Row|undefined;
  if(!original)throw new HomeworkError(404,"这条阅读记录不存在。");
  if(!isParent(viewer)&&original.actor_id!==viewer.id)throw new HomeworkError(403,"只能删除自己提交的记录，其他记录请家长处理。");
  const deleted=this.db.prepare("SELECT 1 FROM deleted_reading_logs WHERE id=?").get(id);
  if(deleted)return{deleted:true as const,alreadyDeleted:true,id,date:original.date,book:this.book(original.book_id)};
  if(original.version!==input.version)throw new HomeworkError(409,"这条阅读记录刚更新过，请刷新后核对再删除。");
  this.db.prepare("INSERT INTO deleted_reading_logs VALUES(?,?,?,?)").run(id,original.version,viewer.id,this.time());
  this.db.prepare("UPDATE review_jobs SET status='superseded' WHERE log_id=? AND status IN ('queued','running')").run(id);
  if(!this.db.prepare("SELECT 1 FROM active_reading_logs WHERE date=? LIMIT 1").get(original.date))this.db.prepare("DELETE FROM eligible_days WHERE date=?").run(original.date);
  // Keep already earned awards and event keys: deletion cannot claw back spent
  // rewards, and re-entering the same day cannot earn those awards again.
  this.audit(viewer.id,"delete-log",id);
  return{deleted:true as const,id,date:original.date,book:this.book(original.book_id)};
 });}
 enableHomeworkRewards(){this.db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('homework_reward_start',?)").run(this.today());return DaySchema.parse((this.db.prepare("SELECT value FROM settings WHERE key='homework_reward_start'").get() as {value:string}).value);}
 homeworkRewardRules():HomeworkRewardRules{const row=this.db.prepare("SELECT value FROM settings WHERE key='homework_reward_rules'").get() as {value:string}|undefined;return row?HomeworkRewardRulesSchema.parse(JSON.parse(row.value)):{dailyPoints:HOMEWORK_DAILY_STEPS};}
 setHomeworkRewardRules(value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"作业奖励规则需要家长设置。");const rules=HomeworkRewardRulesSchema.parse(value);this.transaction(()=>{this.db.prepare("INSERT INTO settings(key,value) VALUES('homework_reward_rules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(rules));this.audit(viewer.id,"update-homework-rules","homework");});return rules;}
 homeworkRewardStatus(date:string):HomeworkRewardStatus{DaySchema.parse(date);const start=this.db.prepare("SELECT value FROM settings WHERE key='homework_reward_start'").get() as {value:string}|undefined;const award=this.db.prepare("SELECT points FROM ledger WHERE event_key=?").get("homework:"+date) as {points:number}|undefined;const bonus=this.db.prepare("SELECT bonus_points FROM boost_awards WHERE event_key=?").get("homework:"+date);const repaired=this.db.prepare("SELECT points FROM ledger WHERE event_key=?").get("homework-repair:"+date);
 const points=award||repaired?Number(award?.points??0)+Number(repaired?.points??0)+Number(bonus?.bonus_points??0):this.homeworkRewardRules().dailyPoints;return{points,eligible:!!start&&date>=start.value&&date<=this.today()&&points>0,earned:!!award||!!repaired};}
 homeworkRewardDates(){return(this.db.prepare("SELECT date FROM ledger WHERE kind='homework'").all() as {date:string}[]).map(row=>row.date);}
 creditHomework(date:string,revision:number,timing?:AwardTiming){if(!Number.isSafeInteger(revision)||revision<0)throw Error("Invalid homework revision");return this.transaction(()=>{if(summerDay(date)||!this.homeworkRewardStatus(date).eligible)return 0;
 if(this.db.prepare("SELECT 1 FROM sqlite_master WHERE name='school_seasons'").get()&&this.db.prepare("SELECT 1 FROM school_seasons WHERE json_extract(body,'$.calendar.home')<=? AND json_extract(body,'$.calendar.back')>?").get(date,date))return 0;const added=this.award("homework:"+date,date,this.homeworkRewardRules().dailyPoints,"当天作业完成","homework","system",timing);if(added)this.audit("system","homework-completed",date+":"+revision);return added;});}
 award(key:string,date:string,points:number,label:string,kind:string,actor:string,timing?:AwardTiming){if(!points)return 0;
 // The base event and its bonus commit together, even for callers without an outer transaction.
 this.db.exec("SAVEPOINT award_event");try{const card=this.boosts.match(points,kind,timing);const r=this.db.prepare("INSERT OR IGNORE INTO ledger VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),key,date,points,label,kind,actor,this.time());let added=r.changes?points:0;if(added&&card){this.db.prepare("INSERT INTO ledger VALUES(?,?,?,?,?,?,?,?)").run(randomUUID(),"boost:"+key,date,points,label+" · 加速加奖",kind,actor,this.time());this.db.prepare("INSERT INTO boost_awards VALUES(?,?,?,?,?)").run(key,card.id,points,points,timing!.completedAt);added+=points;}this.db.exec("RELEASE award_event");return added;}catch(e){this.db.exec("ROLLBACK TO award_event;RELEASE award_event");throw e;}}

 streakDates(rewardsOnly=false,verifiedOnly=false):string[]{return(this.db.prepare(`SELECT date FROM eligible_days ${verifiedOnly?"WHERE EXISTS(SELECT 1 FROM active_reading_logs l WHERE l.date=eligible_days.date AND l.backfilled=0)":""} UNION SELECT date FROM reading_repair_days ${rewardsOnly?"WHERE count_rewards=1":""} ORDER BY date`).all() as {date:string}[]).map(r=>r.date);}
 creditReadingStreaks(date:string,actor:string,timing?:AwardTiming){
  const links=this.readingLinks(true),days=this.streakDates(true),runs:string[][]=[];let current:string[]=[];for(const d of days){if(current.length&&!continuesReading(current.at(-1)!,d,links)){runs.push(current);current=[];}current.push(d);}if(current.length)runs.push(current);
  const receipts=this.db.prepare("SELECT event_key,date FROM ledger WHERE event_key LIKE 'streak:%'").all() as {event_key:string;date:string}[];let points=0;
  for(const run of runs.filter(run=>run.includes(date)))for(const m of this.rules().milestones){const end=run[m.days-1];if(!end||end<date)continue;
   // Joining old runs must not pay the same milestone again under a different end date.
   if(receipts.some(r=>r.event_key.endsWith(":"+m.days)&&r.date>=run[0]&&r.date<=run.at(-1)!))continue;
   const key=`streak:${end}:${m.days}`;points+=this.award(key,end,m.points,`连续阅读${m.days}天`,"streak",actor,{...timing!,backfilled:timing?.backfilled||end!==date});receipts.push({event_key:key,date:end});
  }return points;
 }
 private credit(date:string,actor:string,overnight=false,timing?:AwardTiming,linked=false){const rules=this.rules();if(Date.parse(this.today())-Date.parse(date)>366*86400000||date!==this.today()&&!rules.backfillCounts&&!overnight)return 0;const inserted=this.db.prepare("INSERT OR IGNORE INTO eligible_days VALUES(?,?)").run(date,this.time());if(!inserted.changes&&!linked)return 0;
 const daily=inserted.changes?this.award("day:"+date,date,rules.dailyPoints,"阅读打卡","daily",actor,timing):0;
 const points=daily+this.creditReadingStreaks(date,actor,linked?{completedAt:this.now(),backfilled:true}:timing);this.boosts.readingChanged();return points;}

 rewards():Reward[]{return this.shop.list();}
 saveReward(value:unknown,actor:string,id?:string){return this.shop.save(value,actor,id);}
 wish(id:string,viewer:Viewer):Wish{const row=this.db.prepare("SELECT * FROM wishes WHERE id=?").get(id) as {id:string;title:string;description:string;actor_id:string;status:Wish["status"];reward_id:string|null;note:string;created_at:string;updated_at:string}|undefined;if(!row)throw new HomeworkError(404,"这个心愿不存在。");return{id:row.id,title:row.title,description:row.description,actorId:row.actor_id,status:row.status,rewardId:row.reward_id,note:row.note,createdAt:row.created_at,updatedAt:row.updated_at,canWithdraw:row.status==="pending"&&row.actor_id===viewer.id};}
 wishes(viewer:Viewer):Wish[]{return(this.db.prepare("SELECT id FROM wishes ORDER BY CASE WHEN status='pending' THEN 0 ELSE 1 END,rowid DESC").all() as {id:string}[]).map(r=>this.wish(r.id,viewer));}
 submitWish(value:unknown,viewer:Viewer){const v=WishInputSchema.parse(value);return this.transaction(()=>{const old=this.db.prepare("SELECT title,description,actor_id FROM wishes WHERE id=?").get(v.id) as {title:string;description:string;actor_id:string}|undefined;if(old){if(old.actor_id!==viewer.id||old.title!==v.title||old.description!==v.description)throw new HomeworkError(409,"心愿请求与原记录不同，请刷新后重试。");return this.wish(v.id,viewer);}if((this.db.prepare("SELECT COUNT(*) AS n FROM wishes WHERE status='pending'").get() as {n:number}).n>=20)throw new HomeworkError(409,"已有20个心愿等待家长查看，先聊聊这些心愿吧。");if((this.db.prepare("SELECT COUNT(*) AS n FROM wishes").get() as {n:number}).n>=1000)throw new HomeworkError(409,"心愿记录已满，请联系家长整理。");const time=this.time();this.db.prepare("INSERT INTO wishes(id,title,description,actor_id,status,created_at,updated_at) VALUES(?,?,?,?,'pending',?,?)").run(v.id,v.title,v.description,viewer.id,time,time);this.audit(viewer.id,"submit-wish",v.id);return this.wish(v.id,viewer);});}
 withdrawWish(id:string,viewer:Viewer){return this.transaction(()=>{const wish=this.wish(id,viewer);if(wish.actorId!==viewer.id)throw new HomeworkError(403,"只能撤回自己提交的心愿。");if(wish.status==="withdrawn")return wish;if(wish.status!=="pending")throw new HomeworkError(409,"家长已处理这个心愿，请刷新查看。");this.db.prepare("UPDATE wishes SET status='withdrawn',updated_at=? WHERE id=?").run(this.time(),id);this.audit(viewer.id,"withdraw-wish",id);return this.wish(id,viewer);});}
 decideWish(id:string,value:unknown,viewer:Viewer){if(!isParent(viewer))throw new HomeworkError(403,"心愿需要家长审批。");const v=WishDecisionSchema.parse(value),decisionHash=hash(v.status==="approved"&&!v.expiresOn?(({expiresOn,...legacy})=>legacy)(v):v);return this.transaction(()=>{const wish=this.wish(id,viewer);if(wish.status!=="pending"){const old=this.db.prepare("SELECT decision_hash FROM wishes WHERE id=?").get(id) as {decision_hash:string|null};if(old.decision_hash===decisionHash||old.decision_hash===hash(v.status==="approved"?{status:v.status,title:v.title,description:v.description,cost:v.cost,...(v.expiresOn?{expiresOn:v.expiresOn}:{}),note:v.note}:v))return wish;throw new HomeworkError(409,"心愿已处理或撤回，请刷新查看。");}let rewardId:string|null=null;if(v.status==="approved"){if(this.rewards().length>=100)throw new HomeworkError(409,"商城已达100项奖励上限，请先整理后再审批。");rewardId=randomUUID();this.shop.write(RewardInputSchema.parse({title:v.title,description:v.description,cost:v.cost,active:true,expiresOn:v.expiresOn,offerDays:v.offerDays,useDays:v.useDays,kind:v.kind,valueCents:v.valueCents,rateCents:v.rateCents,monthlyBudgetCents:v.monthlyBudgetCents,monthLimit:v.monthLimit,yearLimit:v.yearLimit,requestId:rewardId}),viewer.id);this.audit(viewer.id,"wish-created-reward",rewardId);}this.db.prepare("UPDATE wishes SET status=?,reward_id=?,note=?,updated_at=?,decision_hash=? WHERE id=?").run(v.status,rewardId,v.note,this.time(),decisionHash,id);this.audit(viewer.id,"wish:"+v.status,id);return this.wish(id,viewer);});}
 earnedSteps(date?:string,end=date) {
  const query = "SELECT COALESCE(SUM(points),0) AS n FROM ledger WHERE kind IN ('daily','streak','homework','activity','practice','exam_goal','reading_achievement','practice_achievement')";
  const result = date ? this.db.prepare(query + " AND date BETWEEN ? AND ?").get(date,end!) : this.db.prepare(query).get();
  return Number(result!.n);
 }
 hasReadingLog(date:string) { return !!this.db.prepare("SELECT 1 FROM active_reading_logs WHERE date=? LIMIT 1").get(date); }
 balance(){return(this.db.prepare("SELECT COALESCE(SUM(points),0) AS n FROM ledger").get() as {n:number}).n;}
 redemptions(viewer?:Viewer):Redemption[]{return this.shop.redemptions(viewer);}
 redeem(id:string,rewardId:string,viewer:Viewer,options?:Omit<RedemptionInput,"id"|"rewardId">){return this.shop.redeem({id,rewardId,...(options||{revision:this.shop.reward(rewardId).revision,quote:this.shop.reward(rewardId).redemptionQuote})},viewer);}
 decide(id:string,decision:"approved"|"rejected"|"fulfilled",actor:string){return this.shop.decide(id,decision,actor);}
 claim():ReadingJob|undefined{return this.transaction(()=>{const used=(this.db.prepare("SELECT calls FROM review_budget WHERE day=?").get(this.today()) as {calls:number}|undefined)?.calls||0;if(used>=20)return;const job=this.db.prepare("SELECT * FROM review_jobs WHERE status='queued' AND next_at<=? AND attempts<3 ORDER BY id LIMIT 1").get(this.now()) as ReadingJob|undefined;if(!job)return;this.db.prepare("INSERT INTO review_budget VALUES(?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1").run(this.today());this.db.prepare("UPDATE review_jobs SET status='running',attempts=attempts+1 WHERE id=?").run(job.id);this.db.prepare("UPDATE logs SET review_status='running' WHERE id=? AND version=?").run(job.log_id,job.version);return{...job,attempts:job.attempts+1};});}
 complete(job:ReadingJob,review:ReadingReview){this.transaction(()=>{const current=this.row(job.log_id);this.db.prepare("UPDATE review_jobs SET status=? WHERE id=?").run(current?.version===job.version?"done":"superseded",job.id);if(current?.version===job.version)this.db.prepare("UPDATE logs SET review_status='done',review=? WHERE id=? AND version=?").run(JSON.stringify(review),job.log_id,job.version);});}
 fail(job:ReadingJob,retry:boolean){this.transaction(()=>{const current=this.row(job.log_id),status=current?.version!==job.version?"superseded":retry&&job.attempts<2?"queued":"failed";this.db.prepare("UPDATE review_jobs SET status=?,next_at=? WHERE id=?").run(status,this.now()+60000,job.id);if(current?.version===job.version)this.db.prepare("UPDATE logs SET review_status=? WHERE id=? AND version=?").run(status,job.log_id,job.version);});}
 private replies(id:string):ReadingReply[] {
  return this.db.prepare("SELECT version,question,answer,revision FROM reading_replies WHERE log_id=? ORDER BY version,rowid").all(id) as ReadingReply[];
 }
 saveReply(id:string,value:unknown,viewer:Viewer):ReadingLog {
  const input=ReadingReplyInput.parse(value);
  return this.transaction(()=>{
   const log=this.log(id,viewer);
   if(log.version!==input.version||log.reviewStatus!=="done"||log.review?.followUpQuestion.trim()!==input.question)
    throw new HomeworkError(409,"这条阅读反馈已更新，请重新打开记录查看追问。");
   const prior=log.replies?.find(r=>r.version===input.version&&r.question===input.question);
   if(prior?.answer===input.answer)return log;
   if((prior?.revision??0)!==input.revision)throw new HomeworkError(409,"这条回答刚刚修改过，请重新打开记录后再修改。");
   this.db.prepare(`INSERT INTO reading_replies(log_id,version,question,answer,revision,actor_id) VALUES(?,?,?,?,1,?)
    ON CONFLICT(log_id,version,question) DO UPDATE SET answer=excluded.answer,revision=reading_replies.revision+1,actor_id=excluded.actor_id`)
    .run(id,input.version,input.question,input.answer,viewer.id);
   this.audit(viewer.id,"save-reading-reply",id);
   return this.log(id,viewer);
  });
 }
 retry(id:string,viewer:Viewer){const log=this.log(id,viewer);if(!log.canEdit)throw new HomeworkError(403,"请家长处理这条记录。");const changed=this.db.prepare("UPDATE review_jobs SET status='queued',next_at=0 WHERE log_id=? AND version=? AND status='failed' AND attempts<3").run(id,log.version);if(!changed.changes)throw new HomeworkError(409,"没有可重试的评价，或已达到重试次数。");this.db.prepare("UPDATE logs SET review_status='queued' WHERE id=?").run(id);return{queued:true};}
 snapshot(viewer:Viewer,logLimit=100):ReadingState{this.shop.expire();const today=this.today(),all=this.db.prepare("SELECT id,date,minutes,start_page,end_page,backfilled FROM active_reading_logs ORDER BY date DESC,rowid DESC").all() as {id:string;date:string;minutes:number;start_page:number;end_page:number;backfilled:number}[];const dates=this.streakDates();const books=(this.db.prepare("SELECT id FROM books ORDER BY finished, rowid DESC").all() as {id:string}[]).map(b=>this.book(b.id)).sort((a,b)=>Number(a.finished)-Number(b.finished));const calendar=new Map<string,{date:string;minutes:number;backfilled:boolean;repaired?:boolean}>();for(const r of all){const old=calendar.get(r.date);calendar.set(r.date,{date:r.date,minutes:(old?.minutes||0)+r.minutes,backfilled:old?old.backfilled&&!!r.backfilled:!!r.backfilled});}const wallet=this.wallet.state();const links=this.readingLinks();for(const date of [...wallet.repairDays,...links]){const old=calendar.get(date);calendar.set(date,{date,minutes:old?.minutes??0,backfilled:old?.backfilled??false,repaired:true});}return{wallet,boosts:this.boosts.state(),activities:this.activities.state(),studentProfile:studentProfile(this),homeworkRewardRules:this.homeworkRewardRules(),today,viewer:{id:viewer.id,name:viewer.name,role:viewer.role,avatar:viewer.avatar,legacy:viewer.legacy},books,logs:this.logs(all.slice(0,logLimit).map(r=>r.id),viewer),rules:this.rules(),stats:{days:new Set(all.map(r=>r.date)).size,minutes:all.reduce((s,r)=>s+r.minutes,0),pages:all.reduce((s,r)=>s+r.end_page-r.start_page+1,0),booksFinished:books.filter(b=>b.finished).length,...streaks(dates,today,links)},growth:{balance:this.balance(),earned:this.earnedSteps(),ledger:(this.db.prepare("SELECT id,date,points,label,kind FROM ledger ORDER BY rowid DESC LIMIT 100").all() as ReadingState["growth"]["ledger"]).map(l=>({...l,label:l.label.replaceAll("积分","小脚步")}))},rewards:this.rewards().filter(r=>isParent(viewer)||r.active),wishes:this.wishes(viewer),redemptions:this.redemptions(viewer),calendar:[...calendar.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,366),reviewBudget:{used:(this.db.prepare("SELECT calls FROM review_budget WHERE day=?").get(today) as {calls:number}|undefined)?.calls||0,limit:20},hasMore:all.length>logLimit};}
}
