import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {ReadingHTTP} from "../src/server/reading/http";
import {ReadingAchievementRulesSchema,readingPace,BookReviewInputSchema} from "../src/domain/reading-achievements";
import type {Viewer} from "../src/domain/accounts";
import type {IncomingMessage,ServerResponse} from "node:http";
const child:Viewer={id:randomUUID(),username:"reader",name:"模拟读者",role:"child"},parent:Viewer={id:randomUUID(),username:"parent",name:"模拟家长",role:"admin"};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"reading-achievements-"));let clock=Date.parse("2026-12-09T10:00:00+08:00");const store=new ReadingStore(dir,()=>clock);const b=store.addBook({title:"模拟故事",totalPages:350},parent.id);
 const save=(extra={})=>store.save({id:randomUUID(),version:0,bookId:b.id,date:store.today(),startPage:1,endPage:20,minutes:20,summary:"主人公通过努力解决了问题。",separateSession:true,...extra},child);
 return{dir,store,b,save,date:(day:string)=>{clock=Date.parse(day+"T10:00:00+08:00");},now:()=>clock,close(){store.close();rmSync(dir,{recursive:true,force:true});}};}
const rules=ReadingAchievementRulesSchema.parse({});
test("pace uses inclusive pages and exact boundaries, validates missing or impossible values",()=>{
 for(const [minutes,status] of [[10,"pending"],[10.01,"normal"],[20,"normal"],[39.99,"normal"],[40,"pending"]] as const)assert.equal(readingPace(11,30,minutes,rules.pace).status,status);
 assert.equal(readingPace(20,20,1,rules.pace).pages,1);
 assert.equal(readingPace(2,1,20,rules.pace).reason,"invalid");assert.equal(readingPace(1,20,NaN,rules.pace).reason,"invalid");
 assert.equal(readingPace(1,20,10,rules.pace,true).status,"verified");
});
test("five stars permit half steps only; nonempty reflection required",()=>{
 for(let r=.5;r<=5;r+=.5)assert.ok(BookReviewInputSchema.safeParse({revision:0,rating:r,reflection:"有自己的想法"}).success);
 for(const rating of [0,.1,1.25,5.5,NaN])assert.ok(!BookReviewInputSchema.safeParse({revision:0,rating,reflection:"有自己的想法"}).success);
 assert.ok(!BookReviewInputSchema.safeParse({revision:0,rating:3,reflection:"  "}).success);
});
test("actual twenty-minute days aggregate books and sessions, repair cards and backdating do not invent reading",()=>{const f=fixture();try{
 f.save({startPage:1,endPage:10,minutes:10});assert.equal(f.store.achievements.period("week",f.store.today()).days,0);
 const second=f.store.addBook({title:"另一本模拟书",totalPages:100},child.id);f.save({bookId:second.id,startPage:21,endPage:30,minutes:10});assert.equal(f.store.achievements.period("week",f.store.today()).days,1);
 f.save({minutes:20});assert.equal(f.store.achievements.period("week",f.store.today()).days,1);
 f.store.db.prepare("INSERT INTO reading_repair_days(date,card_id,count_rewards,created_at) VALUES(?,?,?,?)").run("2026-12-08",randomUUID(),1,f.store.time());
 const late=f.save({date:"2026-12-07"});assert.equal(f.store.achievements.period("week",f.store.today()).days,1);
 f.store.verifyReading(late.log.id,{version:1,startedAt:"2026-12-07T20:00:00+08:00",note:"确认当天读过，忘记提交"},parent);assert.equal(f.store.achievements.period("week",f.store.today()).days,2);
 }finally{f.close();}});
test("pending pace excludes new progress; parent verification is revision bound and preserves old rewards",()=>{const f=fixture();try{
 const saved=f.save({minutes:40}),balance=f.store.balance();assert.equal(saved.log.pace?.status,"pending");assert.equal(f.store.achievements.period("week",f.store.today()).days,0);
 assert.throws(()=>f.store.achievements.verify(saved.log.id,{version:1,note:"确实如此"},child),/家长/);
 assert.throws(()=>f.store.achievements.verify(saved.log.id,{version:2,note:"确实如此"},parent),/已修改/);
 const verified=f.store.achievements.verify(saved.log.id,{version:1,note:"精读，确实用了40分钟"},parent);assert.equal(verified.pace?.status,"verified");assert.equal(f.store.achievements.period("week",f.store.today()).days,1);
 f.save({id:saved.log.id,version:1,minutes:41});assert.equal(f.store.log(saved.log.id,child).pace?.status,"pending");assert.equal(f.store.achievements.period("week",f.store.today()).days,0);assert.equal(f.store.balance(),balance);
 f.save({id:saved.log.id,version:2,minutes:20});assert.equal(f.store.log(saved.log.id,child).pace?.status,"normal");assert.equal(f.store.achievements.period("week",f.store.today()).days,1);
 }finally{f.close();}});
test("weekly reward is manual, atomic, persistent, idempotent and remains claimed after evidence removal",()=>{const f=fixture();try{
 const logs=[];for(let d=7;d<=13;d++){f.date(`2026-12-${String(d).padStart(2,"0")}`);logs.push(f.save().log);}
 const state=f.store.achievements.period("week","2026-12-13");assert.equal(state.days,7);assert.equal(state.items[0].eligible,true);const before=f.store.balance();
 const receipt=f.store.achievements.claim({period:"week",day:"2026-12-13",target:7},child);assert.equal(receipt.pointsAdded,2);assert.equal(f.store.balance(),before+2);
 assert.equal(f.store.achievements.claim({period:"week",day:"2026-12-07",target:7},parent).alreadyClaimed,true);
 const reopened=new ReadingStore(f.dir,f.now);try{assert.equal(reopened.achievements.claim({period:"week",day:"2026-12-13",target:7},child).pointsAdded,0);}finally{reopened.close();}
 f.store.removeLog(logs[0].id,{version:1},child);assert.equal(f.store.achievements.period("week","2026-12-13").items[0].claimed,true);assert.equal(f.store.balance(),before+2);
 f.date("2026-12-14");assert.equal(f.store.achievements.period("week",f.store.today()).items[0].claimed,false);assert.throws(()=>f.store.achievements.claim({period:"week",day:f.store.today(),target:7},child),/未达标/);
 assert.equal(f.store.achievements.period("week","2026-12-13").items[0].claimed,true);
 }finally{f.close();}});
test("ledger failure rolls back receipt and permits safe retry",()=>{const f=fixture();try{
 for(let d=7;d<=13;d++){f.date(`2026-12-${String(d).padStart(2,"0")}`);f.save();}
 f.store.db.exec("CREATE TRIGGER fail_achievement BEFORE INSERT ON ledger WHEN NEW.kind='reading_achievement' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
 const before=f.store.balance();assert.throws(()=>f.store.achievements.claim({period:"week",day:"2026-12-13",target:7},child),/synthetic/);assert.equal(f.store.db.prepare("SELECT count(*) n FROM reading_achievement_claims").get()?.n,0);assert.equal(f.store.balance(),before);
 f.store.db.exec("DROP TRIGGER fail_achievement");assert.equal(f.store.achievements.claim({period:"week",day:"2026-12-13",target:7},child).pointsAdded,2);
 }finally{f.close();}});
test("month and semester have separate milestones capped at 100 days and do not double with active boost",()=>{const f=fixture();try{
 for(let d=0;d<105;d++){const date=new Date(Date.parse("2026-09-01T00:00:00Z")+d*86400000).toISOString().slice(0,10);f.date(date);f.save();}
 const term=f.store.achievements.period("term",f.store.today());assert.equal(term.days,105);assert.deepEqual(term.items.map(i=>i.target),[15,30,60,80,100]);assert.equal(term.items.reduce((s,i)=>s+i.points,0),95);
 const before=f.store.balance();for(const item of term.items)f.store.achievements.claim({period:"term",day:f.store.today(),target:item.target},child);assert.equal(f.store.balance(),before+95);
 const monthly=f.store.achievements.period("month","2026-09-30");assert.equal(monthly.days,30);assert.equal(monthly.items[0].points,20);
 f.store.boosts.setRules({enabled:true,readingDays:5,hours:5},parent);
 // Force a match if the implementation incorrectly calls the boost entry point.
 f.store.boosts.match=()=>{throw Error("achievement must not enter boost");};
 assert.equal(f.store.achievements.claim({period:"month",day:"2026-09-30",target:21},child).pointsAdded,20);
 assert.equal(f.store.achievements.period("term","2026-02-01").days,0);
 }finally{f.close();}});
test("cross-midnight timer remains attributed to the actual start day",()=>{const f=fixture();try{
 f.date("2026-12-08");const id=randomUUID();f.store.startTimer(id,f.b.id,child);f.date("2026-12-09");
 // Realistic 20-minute session spanning midnight, represented by server timer evidence.
 f.store.db.prepare("UPDATE reading_timer_starts SET started_at=? WHERE log_id=?").run(Date.parse("2026-12-08T23:50:00+08:00"),id);
 f.store.db.prepare("INSERT INTO reading_timer_finishes VALUES(?,?,?,?)").run(id,child.id,f.b.id,Date.parse("2026-12-09T00:10:00+08:00"));
 const log=f.save({id}).log;assert.equal(log.date,"2026-12-08");assert.equal(log.backfilled,false);assert.equal(f.store.achievements.period("week","2026-12-09").days,1);
 }finally{f.close();}});
test("finished-book award requires terminal evidence and saved review, rounds half up and never depends on stars",()=>{const f=fixture();try{
 f.save({startPage:331,endPage:350});assert.equal(f.store.achievements.book(f.b.id).eligible,false);
 const state=f.store.achievements.saveReview(f.b.id,{revision:0,rating:.5,reflection:"不喜欢结尾，但我理解了人物的选择。"},child);assert.equal(state.points,4);assert.equal(state.eligible,true);
 assert.throws(()=>f.store.achievements.saveReview(f.b.id,{revision:0,rating:5,reflection:"改一下"},parent),/刚更新/);
 const before=f.store.balance();assert.equal(f.store.achievements.claimBook(f.b.id,child).pointsAdded,4);assert.equal(f.store.balance(),before+4);
 f.store.achievements.saveReview(f.b.id,{revision:1,rating:5,reflection:"重读后发现了新细节。"},child);assert.equal(f.store.achievements.claimBook(f.b.id,child).pointsAdded,0);
 assert.equal(f.store.earnedSteps(),f.store.balance());
 const small=f.store.addBook({title:"模拟薄书",totalPages:49},parent.id);f.save({bookId:small.id,startPage:30,endPage:49});const zero=f.store.achievements.saveReview(small.id,{revision:0,rating:3.5,reflection:"短故事很有趣"},child);assert.equal(zero.points,0);assert.equal(zero.eligible,false);
 }finally{f.close();}});
test("imported finished books remain excluded after new logs, rereading, metadata edits and restart",()=>{const f=fixture();try{
 const old=f.store.addBook({title:"模拟历史书",totalPages:100,shelfStatus:"finished"},parent.id);f.save({bookId:old.id,startPage:81,endPage:100});f.store.achievements.saveReview(old.id,{revision:0,rating:4.5,reflection:"以前读过，再次读也很喜欢"},child);
 assert.match(f.store.achievements.book(old.id).reason,/历史书/);assert.throws(()=>f.store.achievements.claimBook(old.id,child),/历史书/);
 const second=new ReadingStore(f.dir,f.now);try{assert.equal(second.achievements.book(old.id).eligible,false);}finally{second.close();}
 }finally{f.close();}});
test("pending book evidence blocks reward until verified; deleted terminal evidence cannot claim",()=>{const f=fixture();try{
 const last=f.save({startPage:331,endPage:350,minutes:40}).log;f.store.achievements.saveReview(f.b.id,{revision:0,rating:3.5,reflection:"最后一章读得很仔细"},child);assert.match(f.store.achievements.book(f.b.id).reason,/待纠正/);
 f.store.achievements.verify(last.id,{version:1,note:"精读了最后一章"},parent);assert.equal(f.store.achievements.book(f.b.id).eligible,true);
 f.store.removeLog(last.id,{version:1},child);assert.equal(f.store.achievements.book(f.b.id).eligible,false);assert.throws(()=>f.store.achievements.claimBook(f.b.id,child));
 }finally{f.close();}});
test("book payout rolls back identity receipt too when ledger insert fails",()=>{const f=fixture();try{
 f.save({startPage:331,endPage:350});f.store.achievements.saveReview(f.b.id,{revision:0,rating:3.5,reflection:"很喜欢这个故事"},child);
 f.store.db.exec("CREATE TRIGGER fail_book BEFORE INSERT ON ledger WHEN NEW.kind='reading_achievement' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");assert.throws(()=>f.store.achievements.claimBook(f.b.id,child));assert.equal(f.store.db.prepare("SELECT count(*) n FROM reading_book_reward_claims").get()?.n,0);
 f.store.db.exec("DROP TRIGGER fail_book");assert.equal(f.store.achievements.claimBook(f.b.id,child).pointsAdded,4);
 }finally{f.close();}});
test("HTTP uses server-computed points, enforces parent verification and rejects malformed requests",async()=>{const f=fixture();try{
 const http=new ReadingHTTP(f.store),log=f.save({minutes:40}).log;
 async function request(path:string,method:string,body:unknown,viewer=child){let status=0,payload="";await http.handle({url:"/assistant-api/reading"+path,method} as IncomingMessage,{writeHead(code:number){status=code;},end(text:string){payload=text;}} as unknown as ServerResponse,viewer,async()=>body);return{status,body:JSON.parse(payload)};}
 assert.equal((await request(`/logs/${log.id}/pace-verification`,"POST",{version:1,note:"核实"})).status,403);
 assert.equal((await request(`/logs/${log.id}/pace-verification`,"POST",{version:1,note:"确实如此"},parent)).status,200);
 assert.equal((await request("/achievements/claim","POST",{period:"week",day:f.store.today(),target:7,points:10000})).status,400);
 assert.equal((await request("/achievements?period=week&day=2026-12-09","GET",undefined)).status,200);
 assert.equal((await request("/achievements?period=week&day=2026-12-10","GET",undefined)).status,400);
 assert.equal((await request(`/books/${f.b.id}/review`,"POST",{revision:0,rating:1.1,reflection:"测试"})).status,400);
 }finally{f.close();}});
test("book identity receipt prevents earning again by moving the same ISBN to a fresh shelf entry",()=>{const f=fixture();try{
 let b=f.store.book(f.b.id);b=f.store.editBook(b.id,{title:b.title,author:b.author,publisher:b.publisher,isbn:"9780000000002",totalPages:350,revision:b.revision},parent.id);
 f.save({startPage:331,endPage:350});f.store.achievements.saveReview(b.id,{revision:0,rating:3.5,reflection:"这本书让我想到朋友"},child);f.store.achievements.claimBook(b.id,child);
 f.store.editBook(b.id,{title:"更正后的书名",author:b.author,publisher:b.publisher,isbn:"",totalPages:350,revision:b.revision},parent.id);
 const copy=f.store.addBook({title:"模拟再添加",isbn:"9780000000002",totalPages:350},parent.id);f.save({bookId:copy.id,startPage:331,endPage:350});f.store.achievements.saveReview(copy.id,{revision:0,rating:4,reflection:"重新整理书架的记录"},child);
 assert.equal(f.store.achievements.book(copy.id).claimed,true);assert.equal(f.store.achievements.claimBook(copy.id,child).pointsAdded,0);
 }finally{f.close();}});
test("legacy import migration preserves tables and distinguishes marking finished after a real log at the same time",()=>{const f=fixture();try{
 const real=f.save({startPage:331,endPage:350});f.store.db.prepare("UPDATE books SET finished=1 WHERE id=?").run(f.b.id);f.store.audit(parent.id,"book-status:finished",f.b.id);
 const imported=f.store.addBook({title:"模拟旧档案",totalPages:120,shelfStatus:"finished"},parent.id);
 f.store.db.exec("DELETE FROM reading_book_reward_origins");
 const before=f.store.db.prepare("SELECT * FROM ledger ORDER BY rowid").all(),logs=f.store.db.prepare("SELECT * FROM logs ORDER BY rowid").all();
 const migrated=new ReadingStore(f.dir,f.now);try{
  migrated.achievements.saveReview(f.b.id,{revision:0,rating:3,reflection:"有记录的读完"},child);assert.equal(migrated.achievements.book(f.b.id).eligible,true);
  assert.match(migrated.achievements.book(imported.id).reason,/历史书/);
  assert.deepEqual(migrated.db.prepare("SELECT * FROM ledger ORDER BY rowid").all(),before);assert.deepEqual(migrated.db.prepare("SELECT * FROM logs ORDER BY rowid").all(),logs);
 }finally{migrated.close();}
 assert.equal(f.store.log(real.log.id,child).version,1);
 }finally{f.close();}});
test("marking an unread shelf book finished without any check-in remains a historical import",()=>{const f=fixture();try{
 f.store.finishBook(f.b.id,true,parent.id);f.save({startPage:331,endPage:350});f.store.achievements.saveReview(f.b.id,{revision:0,rating:3.5,reflection:"以前已经读过，补充评价"},child);
 assert.match(f.store.achievements.book(f.b.id).reason,/历史书/);assert.throws(()=>f.store.achievements.claimBook(f.b.id,child),/历史书/);
 }finally{f.close();}});

test("term milestones require claiming the current tier before advancing and keep old receipts",()=>{const f=fixture();try{
 for(let d=1;d<=30;d++){f.date("2026-11-"+String(d).padStart(2,"0"));f.save();}
 const query={period:"term",day:f.store.today()};
 assert.throws(()=>f.store.achievements.claim({...query,target:30},child),/先领取/);
 const before=f.store.balance();assert.equal(f.store.achievements.claim({...query,target:15},child).pointsAdded,5);
 assert.equal(f.store.achievements.period("term",f.store.today()).items.filter(i=>!i.claimed).sort((a,b)=>a.target-b.target)[0].target,30);
 assert.equal(f.store.achievements.claim({...query,target:15},child).pointsAdded,0);
 assert.equal(f.store.achievements.claim({...query,target:30},child).pointsAdded,15);
 assert.equal(f.store.balance(),before+20);
 assert.equal(f.store.achievements.period("term",f.store.today()).items.filter(i=>!i.claimed).sort((a,b)=>a.target-b.target)[0].target,60);
 }finally{f.close();}});

test("minute achievements count short sessions and longer days without a daily cap",()=>{const f=fixture();try{
 f.save({startPage:1,endPage:10,minutes:10});let s=f.store.achievements.period("week",f.store.today());assert.equal(s.minutes,10);assert.equal(s.days,0);assert.equal(s.items[0].targetMinutes,140);assert.equal(s.items[0].eligible,false);
 f.save({startPage:11,endPage:140,minutes:130});s=f.store.achievements.period("week",f.store.today());assert.equal(s.minutes,140);assert.equal(s.days,1);assert.equal(s.items[0].eligible,true);assert.match(s.items[0].title,/140分钟/);assert.equal(f.store.achievements.claim({period:"week",day:f.store.today(),target:7},child).pointsAdded,2);
 f.save({minutes:10});assert.equal(f.store.achievements.period("week",f.store.today()).minutes,140);
 }finally{f.close();}});
test("monthly and term minute thresholds retain old tier keys and sequential claims",()=>{const f=fixture();try{
 f.save({endPage:210,minutes:210});f.date("2026-12-10");f.save({endPage:210,minutes:210});
 const month=f.store.achievements.period("month",f.store.today()),term=f.store.achievements.period("term",f.store.today());
 assert.equal(month.days,2);assert.equal(month.minutes,420);assert.equal(month.items[0].targetMinutes,420);assert.equal(month.items[0].eligible,true);assert.deepEqual(term.items.map(i=>i.targetMinutes),[300,600,1000,1500,2000]);
 assert.equal(f.store.achievements.claim({period:"term",day:f.store.today(),target:15},child).pointsAdded,5);assert.equal(f.store.achievements.claim({period:"term",day:f.store.today(),target:15},child).pointsAdded,0);
 assert.throws(()=>f.store.achievements.claim({period:"term",day:f.store.today(),target:30},child),/未达标/);
 assert.equal(f.store.achievements.claim({period:"month",day:f.store.today(),target:21},child).pointsAdded,20);
 }finally{f.close();}});

test("revised minute tiers increase rewards and preserve old claimed tiers",()=>{const f=fixture();try{
 let s=f.store.achievements.period("term",f.store.today());assert.deepEqual(s.items.map(i=>i.points),[5,15,20,25,30]);assert.equal(s.items.reduce((n,i)=>n+i.points,0),95);
 const key=s.items[2].key;assert.ok(key.endsWith(":60"));f.store.db.prepare("INSERT INTO reading_achievement_claims VALUES(?,?,?,?,?)").run(key,30,child.id,f.store.time(),"{}");
 s=f.store.achievements.period("term",f.store.today());assert.equal(s.items[2].claimed,true);assert.equal(s.items[2].points,30);const balance=f.store.balance();assert.equal(f.store.achievements.claim({period:"term",day:f.store.today(),target:60},child).pointsAdded,0);assert.equal(f.store.balance(),balance);
 }finally{f.close();}});

test("two volumes under one set ISBN earn separate completion receipts exactly once",()=>{
 const f=fixture();try{
  const isbn="9787000000001";
  for(const title of ["模拟故事上册","模拟故事下册"]){
   const book=f.store.addBook({title,isbn,totalPages:350},parent.id);
   assert.equal(f.store.achievements.book(book.id).claimed,false);
   f.save({bookId:book.id,startPage:331,endPage:350});
   f.store.achievements.saveReview(book.id,{revision:0,rating:4,reflection:"故事中的朋友互相帮助。"},child);
   assert.ok(f.store.achievements.claimBook(book.id,child).pointsAdded>0);
   assert.equal(f.store.achievements.claimBook(book.id,child).pointsAdded,0);
   assert.equal(f.store.achievements.book(book.id).claimed,true);
  }
 }finally{f.close();}
});
