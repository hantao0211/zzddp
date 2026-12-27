import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {repairMonthExpiry} from "../src/server/reading/card-wallet";
import type {Viewer} from "../src/domain/accounts";
const parent:Viewer={id:"parent",name:"模拟家长",username:"parent",role:"parent"},child:Viewer={id:"child",name:"模拟孩子",username:"child",role:"child"};
function fixture(){const directory=mkdtempSync(join(tmpdir(),"card-wallet-test-"));let now=Date.parse("2028-01-01T10:00:00+08:00");const s=new ReadingStore(directory,()=>now),book=s.addBook({title:"模拟阅读",totalPages:200},parent.id);s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:3,points:2}]},parent.id);s.boosts.setRules({enabled:true,readingDays:3,hours:2},parent);s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:true},parent);const input=(date=s.today())=>({id:randomUUID(),version:0,bookId:book.id,date,startPage:1,endPage:5,minutes:20,summary:"读到一个有趣的故事。",separateSession:true});return{s,directory,input,time:(v:string)=>{now=Date.parse(v.includes("T")?v:v+"T10:00:00+08:00");},now:()=>now,card:()=>s.wallet.state().repairCards.find(c=>!c.usedOn&&c.month===s.today().slice(0,7))!,close:()=>{s.close();rmSync(directory,{recursive:true,force:true});}};}

test("monthly entitlement is free and idempotent; empty boost variants and their individual durations remain visible",()=>{const f=fixture();try{
 const state=f.s.wallet.state();assert.equal(state.types.find(t=>t.kind==="boost")?.available,0);assert.equal(state.types.find(t=>t.kind==="boost")?.hours,2);assert.equal(state.types.find(t=>t.kind==="reading_repair")?.available,1);assert.equal(f.s.balance(),0);assert.equal(f.card().id,f.card().id);
 f.s.save(f.input(),child);f.time("2028-01-02");f.s.save(f.input(),child);f.time("2028-01-03");f.s.save(f.input(),child);f.s.boosts.setRules({enabled:true,readingDays:3,hours:4},parent);
 const types=f.s.wallet.state().types.filter(t=>t.kind==="boost");assert.deepEqual(types.map(t=>[t.hours,t.available]),[[2,1],[4,0],[5,0]]);assert.ok(types[0].cardId);assert.equal(f.s.boosts.state().cards[0].hours,2);
}finally{f.close();}});

type Fixture=ReturnType<typeof fixture>;
const day=(i:number)=>"2028-01-"+String(i).padStart(2,"0");
function gap(f:Fixture,n=2){
 for(let i=1;i<=n;i++){f.time(day(i));f.s.save(f.input(),child);}
 f.time(day(n+2));
 return {repairCardId:f.card().id,missedDate:day(n+1)};
}
function timed(f:Fixture){
 const input=f.input();
 f.s.startTimer(input.id,input.bookId,child);
 f.time(new Date(f.now()+1200000).toISOString());
 f.s.stopTimer(input.id,input.bookId,child);
 return input;
}

for(const first of [true,false])test(first?"read first, bind once without rereading":"start from wallet, save reading and link together",()=>{
 const f=fixture(),s=f.s;
 try{
  s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:20,points:2}]},parent.id);
  s.boosts.setRules({enabled:true,readingDays:5,hours:2},parent);
  const repair=gap(f,19);
  assert.deepEqual(s.wallet.state().repairPreview,{previousDays:19,missedDate:day(20)});
  assert.equal(s.snapshot(child).stats.currentStreak,0);
  const input=timed(f),request={missedDate:repair.missedDate,logId:input.id};
  assert.equal(f.card().id,repair.repairCardId);
  if(first){
   assert.equal(s.save(input,child).log.readingStreak,1);
   assert.equal(s.wallet.state().repairPreview?.reading?.logId,input.id);
   assert.equal(s.wallet.useRepair(repair.repairCardId,request,child).pointsAdded,2);
  }else{
   assert.equal(s.save({...input,repair},child).pointsAdded,3);
   assert.equal(s.save({...input,repair},child).pointsAdded,0);
  }
  const other=new ReadingStore(f.directory,f.now);
  try{
   assert.equal(other.wallet.useRepair(repair.repairCardId,request,parent).pointsAdded,0);
   assert.throws(()=>other.wallet.useRepair(repair.repairCardId,{...request,logId:randomUUID()},child),/使用过/);
  }finally{other.close();}
  const state=s.snapshot(child);
  assert.equal(state.stats.days,20);assert.equal(state.stats.minutes,400);
  assert.equal(state.stats.currentStreak,20);assert.equal(state.stats.bestStreak,20);
  assert.equal(state.logs[0].missedDate,day(20));assert.equal(state.logs[0].readingStreak,20);
  assert.equal(s.balance(),22);assert.equal(s.boosts.state().available,4);
  assert.equal(s.wallet.state().repairPreview,undefined);
  assert.equal(s.hasReadingLog(day(20)),false);
  const history=s.historyPage(child,{bookId:input.bookId,date:null,offset:0,limit:10,includeRepairs:true});
  assert.equal(history.total,20);assert.equal(history.linkedRepairCount,1);
  assert.equal(history.repairCount,0);assert.equal(history.items[0].readingStreak,20);
  assert.equal(s.save(f.input(),child).log.readingStreak,20);assert.equal(s.balance(),22);
  f.time(day(22));assert.equal(s.save(f.input(),child).log.readingStreak,21);
  assert.equal(s.snapshot(child).stats.currentStreak,21);assert.equal(s.boosts.state().available,4);
 }finally{f.close();}
});

test("calendar-only, stale, untimed, unfinished, other day and missing note cannot use a card",()=>{
 const f=fixture(),s=f.s;
 try{
  const repair=gap(f),id=repair.repairCardId;
  assert.throws(()=>s.wallet.setRules({enabled:true,monthlyCount:12,countRewards:true},child),/家长/);
  assert.throws(()=>s.wallet.useRepair(id,{date:day(3)},child));
  const manual=s.save(f.input(),child).log;
  assert.throws(()=>s.wallet.useRepair(id,{logId:manual.id,missedDate:day(3)},child),/计时/);
  const input=f.input();
  s.startTimer(input.id,input.bookId,child);
  f.time(day(4)+"T10:15:00+08:00");
  assert.throws(()=>s.save({...input,repair},child),/计时/);
  s.stopTimer(input.id,input.bookId,child);
  assert.throws(()=>s.save({...input,repair,summary:" "},child));
  assert.throws(()=>s.save({...input,repair:{...repair,missedDate:day(5)}},child));
  assert.equal(s.snapshot(child).stats.currentStreak,1);
  assert.equal(f.card().id,id);assert.equal(s.wallet.state().repairPreview?.reading,undefined);
  assert.equal(s.save({...input,repair},child).pointsAdded,2);
  assert.equal(s.snapshot(child).stats.currentStreak,3);
  s.removeLog(input.id,{version:1},child);
  assert.equal(s.snapshot(child).stats.currentStreak,1);
 }finally{f.close();}
});

test("month rollover invalidates the old card and allows yesterday's gap across months",()=>{
 const f=fixture(),s=f.s;
 try{
  f.time(day(30));s.save(f.input(),child);const january=f.card();
  assert.equal(january.expiresAt,"2028-01-31T16:00:00.000Z");
  f.time("2028-02-01T00:00:00+08:00");
  const february=f.card();assert.equal(february.expiresAt,repairMonthExpiry("2028-02"));
  const logId=s.save(timed(f),child).log.id,request={logId,missedDate:day(31)};
  assert.throws(()=>s.wallet.useRepair(january.id,request,child),/过期/);
  assert.equal(s.wallet.useRepair(february.id,request,child).readingStreak,2);
 }finally{f.close();}
});

test("gift failure rolls back the new diary, link, receipt and card, leaving the timer retryable",()=>{
 const f=fixture(),s=f.s;
 try{
  const repair=gap(f),input=timed(f);
  s.db.exec("CREATE TRIGGER reject_card BEFORE INSERT ON boost_cards BEGIN SELECT RAISE(ABORT,'gift failed'); END");
  assert.throws(()=>s.save({...input,repair},child),/gift failed/);
  assert.equal(f.card().id,repair.repairCardId);assert.equal(s.balance(),2);
  assert.equal(s.hasReadingLog(day(4)),false);
  s.db.exec("DROP TRIGGER reject_card");s.save({...input,repair},child);
  assert.equal(s.balance(),5);assert.equal(s.boosts.state().available,1);
 }finally{f.close();}
});

test("a streak-only card retains its terms after settings change",()=>{
 const f=fixture(),s=f.s;
 try{
  s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:false},parent);
  const repair=gap(f);
  s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:true},parent);
  assert.equal(s.save({...timed(f),repair},child).log.readingStreak,3);
  assert.equal(s.balance(),3);assert.equal(s.boosts.state().available,0);
 }finally{f.close();}
});

test("direct repair grants a milestone once without retroactive acceleration",()=>{
 const f=fixture(),s=f.s;
 try{
  const repair=gap(f,3),input=timed(f);
  s.save(input,child);s.boosts.activate(s.boosts.state().cards[0].id,child);
  s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:4,points:3}]},parent.id);
  const before=s.balance();s.wallet.useRepair(repair.repairCardId,{logId:input.id,missedDate:day(4)},child);
  assert.equal(s.balance(),before+3);assert.equal(s.db.prepare("SELECT count(*) AS n FROM boost_awards").get()!.n,0);
 }finally{f.close();}
});
