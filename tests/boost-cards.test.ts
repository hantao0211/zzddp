import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeRewards} from "../src/server/practice/rewards";
import {addDays} from "../src/domain/growth-economy";
import type {Viewer} from "../src/domain/accounts";
const parent:Viewer={id:"parent",name:"模拟家长",username:"parent",role:"parent"},child:Viewer={id:"child",name:"模拟孩子",username:"child",role:"child"};
function fixture(){const directory=mkdtempSync(join(tmpdir(),"boost-test-"));let now=Date.parse("2027-02-01T10:00:00+08:00");const s=new ReadingStore(directory,()=>now),book=s.addBook({title:"模拟阅读",totalPages:200},parent.id);s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:3,points:2}]},parent.id);const input=(date=s.today())=>({id:randomUUID(),version:0,bookId:book.id,date,startPage:1,endPage:5,minutes:20,summary:"读到一个有趣的故事。",separateSession:true});return{s,directory,input,time:(value:string)=>{now=Date.parse(value.includes("T")?value:value+"T10:00:00+08:00");},now:()=>now,enable:()=>s.boosts.setRules({enabled:true,readingDays:3,hours:2},parent),earn:()=>{for(let i=0;i<3;i++){now=Date.parse(addDays("2027-02-01",i)+"T10:00:00+08:00");s.save(input(),child);}return s.boosts.state().cards[0];},close:()=>{s.close();rmSync(directory,{recursive:true,force:true});}};}

test("periodic cards consume real reading dates once; historical blocks, deletion and changed cadence cannot mint duplicates",()=>{const f=fixture();try{
 f.s.save(f.input(),child);f.time("2027-02-02");f.s.save(f.input(),child);f.time("2027-02-03");const third=f.s.save(f.input(),child).log;
 f.enable();assert.equal(f.s.boosts.state().available,0);
 for(let i=3;i<6;i++){f.time(addDays("2027-02-01",i));f.s.save(f.input(),child);}assert.equal(f.s.boosts.state().available,1);
 f.s.removeLog(third.id,{version:third.version},child);f.s.save(f.input(third.date),parent);assert.equal(f.s.boosts.state().available,1);
 const late=f.s.snapshot(parent).logs.find(l=>l.date===third.date)!;f.s.verifyReading(late.id,{version:late.version,startedAt:third.date+"T09:00:00+08:00",note:"核实当天已读。"},parent);assert.equal(f.s.boosts.state().available,1);
 for(let i=6;i<9;i++){f.time(addDays("2027-02-01",i));f.s.save(f.input(),child);}assert.equal(f.s.boosts.state().available,2);
 f.s.save(f.input(),child);assert.equal(f.s.boosts.state().available,2);
}finally{f.close();}});

test("enabling mid-run keeps unfinished real days, with no retroactive full-block grants",()=>{const f=fixture();try{f.s.save(f.input(),child);f.time("2027-02-02");f.s.save(f.input(),child);f.enable();f.time("2027-02-03");f.s.save(f.input(),child);assert.equal(f.s.boosts.state().available,1);}finally{f.close();}});

test("manual backdating cannot repair a streak; a parent's real-reading verification can, without a retroactive boost",()=>{const f=fixture();try{f.enable();f.s.save(f.input(),child);f.time("2027-02-03");f.s.save(f.input(),child);const late=f.s.save(f.input("2027-02-02"),child).log;assert.equal(f.s.boosts.state().available,0);assert.equal(f.s.snapshot(child).stats.currentStreak,1);
 const value={version:late.version,startedAt:"2027-02-02T23:50:00+08:00",note:"当晚已经阅读，忘记提交。"};assert.throws(()=>f.s.verifyReading(late.id,value,child),/家长/);assert.throws(()=>f.s.verifyReading(late.id,{...value,startedAt:"2027-02-03T09:00:00+08:00"},parent),/开始日期/);
 const checked=f.s.verifyReading(late.id,value,parent);assert.equal(checked.log.backfilled,false);assert.equal(f.s.snapshot(child).stats.currentStreak,3);assert.equal(f.s.boosts.state().available,1);assert.equal(f.s.verifyReading(late.id,value,parent).pointsAdded,0);
 const card=f.s.boosts.state().cards[0];f.s.boosts.activate(card.id,child);f.time("2027-02-04");const older=f.s.save(f.input("2027-01-31"),child).log;f.s.verifyReading(older.id,{version:older.version,startedAt:"2027-01-31T20:00:00+08:00",note:"家长核实。"},parent);assert.equal(f.s.db.prepare("SELECT COUNT(*) AS n FROM boost_awards").get()!.n,0);
}finally{f.close();}});

test("server start day overrides a supplied date, survives an overnight delayed save, and remembers the real finish",()=>{const f=fixture();try{f.enable();f.earn();const card=f.s.boosts.state().cards[0];f.time("2027-02-04T23:40:00+08:00");f.s.boosts.activate(card.id,child);const record=f.input();f.time("2027-02-04T23:50:00+08:00");f.s.startTimer(record.id,record.bookId,child);f.time("2027-02-05T00:10:00+08:00");f.s.stopTimer(record.id,record.bookId,child);f.time("2027-02-05T09:00:00+08:00");const saved=f.s.save({...record,date:"2027-02-05"},child);assert.equal(saved.log.date,"2027-02-04");assert.equal(saved.log.backfilled,false);assert.equal(saved.pointsAdded,2);assert.equal(f.s.save(record,child).pointsAdded,0);
 const next=f.input();f.s.startTimer(next.id,next.bookId,child);f.time("2027-02-06T09:00:00+08:00");const late=f.s.save(next,child);assert.equal(late.log.date,"2027-02-05");assert.equal(late.pointsAdded,0);assert.equal(late.log.backfilled,true);assert.equal(f.s.verifyReading(late.log.id,{version:late.log.version,startedAt:"2027-02-05T09:00:00+08:00",note:"家长核实确实读过，只是忘结束计时。"},parent).pointsAdded,1);
}finally{f.close();}});

test("only one activation may be live across connections; retry cannot restart or extend a used card",()=>{const f=fixture();let other:ReadingStore|undefined;try{f.enable();f.earn();for(let i=3;i<6;i++){f.time(addDays("2027-02-01",i));f.s.save(f.input(),child);}const [first,second]=f.s.boosts.state().cards;const active=f.s.boosts.activate(first.id,child);other=new ReadingStore(f.directory,f.now);assert.throws(()=>other!.boosts.activate(second.id,parent),/已有/);assert.equal(other.boosts.activate(first.id,child).expiresAt,active.expiresAt);
 f.time(active.expiresAt!);assert.equal(f.s.boosts.state().active,null);const next=other.boosts.activate(second.id,child);assert.equal(next.activatedAt,active.expiresAt);assert.equal(f.s.boosts.activate(first.id,child).expiresAt,active.expiresAt);assert.equal(f.s.boosts.state().active?.id,second.id);
}finally{other?.close();f.close();}});

test("learning rewards double by original completion time, never payout time; the expiry instant is excluded",()=>{const f=fixture();try{f.enable();f.earn();const card=f.s.boosts.state().cards[0],start=f.now();f.s.boosts.activate(card.id,child);const end=start+2*3600000;
 f.time(new Date(end+3600000).toISOString());for(const [key,time,expected] of [["inside",start+1,10],["before",start-1,5],["boundary",end,5]] as const)assert.equal(f.s.award(key,f.s.today(),5,"模拟活动","activity",child.id,{completedAt:time}),expected);
 assert.equal(f.s.award("inside",f.s.today(),5,"模拟活动","activity",child.id,{completedAt:start+1}),0);
 assert.equal(f.s.award("late",f.s.today(),5,"模拟补记","activity",child.id,{completedAt:start+1,backfilled:true}),5);
 for(const kind of ["refund","test","redeem"])assert.equal(f.s.award(kind,f.s.today(),5,kind,kind,child.id,{completedAt:start+1}),5);
 assert.equal(f.s.award("negative",f.s.today(),-2,"扣款","activity",child.id,{completedAt:start+1}),-2);
 assert.equal(f.s.award("future",f.s.today(),5,"活动","activity",child.id,{completedAt:f.now()+1}),5);
 assert.equal(f.s.db.prepare("SELECT COUNT(*) AS n FROM boost_awards").get()!.n,1);
}finally{f.close();}});

test("a bonus failure rolls back its base event, allowing a safe delivery retry",()=>{const f=fixture();try{f.enable();f.earn();f.s.boosts.activate(f.s.boosts.state().cards[0].id,child);f.s.db.exec("CREATE TRIGGER break_bonus BEFORE INSERT ON boost_awards BEGIN SELECT RAISE(ABORT,'simulated failure'); END;");const timing={completedAt:f.now()};assert.throws(()=>f.s.award("atomic",f.s.today(),3,"学习","activity",child.id,timing),/failure/);assert.equal(f.s.db.prepare("SELECT 1 FROM ledger WHERE event_key='atomic'").get(),undefined);f.s.db.exec("DROP TRIGGER break_bonus");assert.equal(f.s.award("atomic",f.s.today(),3,"学习","activity",child.id,timing),6);}finally{f.close();}});

test("activity approvals keep original completion eligibility and limits, including late approvals and refunds",()=>{const f=fixture();try{f.enable();f.earn();f.s.boosts.activate(f.s.boosts.state().cards[0].id,child);const claim=f.s.activities.submit({id:randomUUID(),key:"badminton",date:f.s.today(),note:"实际完成。"},child);f.time("2027-02-04");assert.equal(f.s.activities.decide(claim.id,"approved","",parent).points,claim.points*2);assert.equal(f.s.activities.decide(claim.id,"approved","",parent).points,claim.points*2);assert.throws(()=>f.s.activities.submit({id:randomUUID(),key:"badminton",date:f.s.today(),note:"重复。"},child),/本期/);
 const reward=f.s.saveReward({title:"模拟心愿",cost:2},parent.id),id=randomUUID();const before=f.s.balance();f.s.redeem(id,reward.id,child);f.s.decide(id,"rejected",parent.id);assert.equal(f.s.balance(),before);
}finally{f.close();}});

test("homework and practice receipts include the bonus without loosening daily caps",()=>{const f=fixture();try{f.enable();f.earn();f.s.enableHomeworkRewards();f.s.boosts.activate(f.s.boosts.state().cards[0].id,child);const timing={completedAt:f.now()};assert.equal(f.s.creditHomework(f.s.today(),1,timing),2);assert.equal(f.s.homeworkRewardStatus(f.s.today()).points,2);assert.equal(f.s.creditHomework(f.s.today(),2,timing),0);
 const practice=new PracticeRewards(f.s),id=randomUUID();assert.equal(practice.credit(id,"语文",f.s.today(),child.id,timing),4);assert.equal(practice.credit(id,"语文",f.s.today(),child.id,timing),4);assert.equal(practice.eligible("语文",f.s.today()),true);
 for(let i=0;i<3;i++)assert.equal(practice.credit(randomUUID(),"英语",f.s.today(),child.id,timing),2);
 assert.equal(practice.eligible("语文",f.s.today()),false);assert.equal(practice.credit(randomUUID(),"语文",f.s.today(),child.id,timing),0);
}finally{f.close();}});

test("card hours are frozen at issuance and parent permissions protect gift rules",()=>{const f=fixture();try{assert.throws(()=>f.s.boosts.setRules({enabled:true,readingDays:3,hours:2},child),/家长/);f.enable();const card=f.earn();f.s.boosts.setRules({enabled:false,readingDays:4,hours:1},parent);assert.equal(f.s.boosts.activate(card.id,child).hours,2);assert.equal(f.s.boosts.state().active?.hours,2);}finally{f.close();}});
