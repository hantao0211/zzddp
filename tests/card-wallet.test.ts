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

test("viewing, selecting a date or adding an ordinary backfill cannot repair a streak; consuming one card can",()=>{const f=fixture();try{
 f.s.save(f.input(),child);f.time("2028-01-03");f.s.save(f.input(),child);const balance=f.s.balance();f.s.save(f.input("2028-01-02"),child);for(let i=0;i<3;i++)f.s.snapshot(child);assert.equal(f.s.snapshot(child).stats.currentStreak,1);assert.equal(f.s.boosts.state().available,0);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="reading_repair")?.available,1);
 const card=f.card(),result=f.s.wallet.useRepair(card.id,{date:"2028-01-02"},child);assert.equal(result.card.usedOn,"2028-01-02");assert.equal(result.pointsAdded,2);assert.equal(f.s.balance(),balance+2);assert.equal(f.s.snapshot(child).stats.currentStreak,3);assert.equal(f.s.boosts.state().available,1);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="reading_repair")?.available,0);
 assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM eligible_days WHERE date='2028-01-02'").get()!.n,0);assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM logs").get()!.n,3);assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM ledger WHERE event_key='day:2028-01-02'").get()!.n,0);
 assert.equal(f.s.wallet.useRepair(card.id,{date:"2028-01-02"},child).pointsAdded,0);assert.equal(f.s.balance(),balance+2);assert.equal(f.s.boosts.state().available,1);assert.throws(()=>f.s.wallet.useRepair(card.id,{date:"2028-01-01"},child),/已经使用/);
}finally{f.close();}});

test("a virtual repaired day neither fabricates reading metrics nor steals the later real day's base award",()=>{const f=fixture();try{
 const card=f.card();f.s.wallet.useRepair(card.id,{date:f.s.today()},child);let state=f.s.snapshot(child);assert.equal(state.stats.days,0);assert.equal(state.stats.minutes,0);assert.equal(state.stats.currentStreak,1);assert.equal(state.calendar[0].repaired,true);assert.equal(state.logs.length,0);assert.equal(state.books[0].logCount,0);assert.equal(f.s.balance(),0);
 assert.equal(f.s.save(f.input(),child).pointsAdded,1);assert.equal(f.s.save(f.input(),child).pointsAdded,0);state=f.s.snapshot(child);assert.equal(state.stats.days,1);assert.equal(state.stats.minutes,40);assert.equal(state.stats.currentStreak,1);assert.equal(state.calendar[0].repaired,true);
}finally{f.close();}});

test("expired cards cannot be used after the Shanghai month boundary; each month gets a fresh non-accumulating entitlement",()=>{const f=fixture();try{
 f.time("2028-01-31T23:59:59.999+08:00");const january=f.card();assert.equal(january.expiresAt,"2028-01-31T16:00:00.000Z");f.time("2028-02-01T00:00:00+08:00");assert.throws(()=>f.s.wallet.useRepair(january.id,{date:"2028-01-30"},child),/过期/);const february=f.card();assert.notEqual(february.id,january.id);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="reading_repair")?.available,1);assert.equal(february.expiresAt,"2028-02-29T16:00:00.000Z");
 f.s.wallet.useRepair(february.id,{date:"2005-06-11"},child);assert.deepEqual(f.s.wallet.state().repairDays,["2005-06-11"]);assert.equal(f.s.balance(),0);assert.equal(f.s.snapshot(child).stats.days,0);assert.equal(repairMonthExpiry("2028-12"),"2028-12-31T16:00:00.000Z");
}finally{f.close();}});

test("future, invalid or already counted days cannot consume a card; child requests cannot override rules",()=>{const f=fixture();try{
 const id=f.card().id;assert.throws(()=>f.s.wallet.setRules({enabled:true,monthlyCount:12,countRewards:true},child),/家长/);for(const date of ["2028-01-02","2028-02-30"])assert.throws(()=>f.s.wallet.useRepair(id,{date},child));assert.throws(()=>f.s.wallet.useRepair(id,{date:f.s.today(),countRewards:true},child));f.s.save(f.input(),child);assert.throws(()=>f.s.wallet.useRepair(id,{date:f.s.today()},child),/已计入/);assert.equal(f.card().id,id);assert.equal(f.s.wallet.state().repairDays.length,0);
}finally{f.close();}});

test("cross-connection reuse is idempotent and cannot apply the same card to another day",()=>{const f=fixture();let other:ReadingStore|undefined;try{
 const id=f.card().id;other=new ReadingStore(f.directory,f.now);const date="2027-12-30";f.s.wallet.useRepair(id,{date},child);assert.equal(other.wallet.useRepair(id,{date},parent).pointsAdded,0);assert.throws(()=>other!.wallet.useRepair(id,{date:"2027-12-29"},parent),/已经使用/);assert.deepEqual(other.wallet.state().repairDays,[date]);assert.equal(other.db.prepare("select count(*) AS n from reading_repair_cards").get()!.n,1);
}finally{other?.close();f.close();}});

test("failure after consumption rolls back the card, virtual day, streak award and gift together",()=>{const f=fixture();try{
 f.s.save(f.input(),child);f.time("2028-01-03");f.s.save(f.input(),child);const id=f.card().id,balance=f.s.balance();f.s.db.exec("CREATE TRIGGER reject_card BEFORE INSERT ON boost_cards BEGIN SELECT RAISE(ABORT,'gift failure'); END;");assert.throws(()=>f.s.wallet.useRepair(id,{date:"2028-01-02"},child),/gift failure/);assert.equal(f.card().id,id);assert.equal(f.s.wallet.state().repairDays.length,0);assert.equal(f.s.balance(),balance);assert.equal(f.s.snapshot(child).stats.currentStreak,1);
 f.s.db.exec("DROP TRIGGER reject_card");f.s.wallet.useRepair(id,{date:"2028-01-02"},child);assert.equal(f.s.balance(),balance+2);assert.equal(f.s.boosts.state().available,1);
}finally{f.close();}});

test("joining already rewarded runs does not pay the same continuous milestone again",()=>{const f=fixture();try{
 for(const day of ["2028-01-01","2028-01-02","2028-01-04","2028-01-05","2028-01-06"]){f.time(day);f.s.save(f.input(),child);}assert.equal(f.s.balance(),7);const before=f.s.balance();f.s.wallet.useRepair(f.card().id,{date:"2028-01-03"},child);assert.equal(f.s.balance(),before);assert.equal(f.s.snapshot(child).stats.currentStreak,6);assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM ledger WHERE event_key LIKE 'streak:%:3'").get()!.n,1);
}finally{f.close();}});

test("repair never earns acceleration, even if a resulting milestone is granted during an active window",()=>{const f=fixture();try{
 for(const day of ["2028-01-01","2028-01-02","2028-01-03","2028-01-05","2028-01-06"]){f.time(day);f.s.save(f.input(),child);}f.s.boosts.activate(f.s.boosts.state().cards[0].id,child);f.s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:5,points:3}]},parent.id);const before=f.s.balance();const result=f.s.wallet.useRepair(f.card().id,{date:"2028-01-04"},child);assert.equal(result.pointsAdded,3);assert.equal(f.s.balance(),before+3);assert.equal(f.s.db.prepare("SELECT count(*) AS n FROM boost_awards").get()!.n,0);assert.equal(f.s.boosts.state().available,1);
}finally{f.close();}});

test("per-card reward promises survive a settings change; optional streak-only cards do not generate points or boost gifts",()=>{const f=fixture();try{
 f.s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:false},parent);const card=f.card();assert.equal(card.countRewards,false);f.s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:true},parent);assert.equal(f.card().countRewards,false);
 f.s.save(f.input(),child);f.time("2028-01-03");f.s.save(f.input(),child);const before=f.s.balance();f.s.wallet.useRepair(card.id,{date:"2028-01-02"},child);assert.equal(f.s.balance(),before);assert.equal(f.s.snapshot(child).stats.currentStreak,3);assert.equal(f.s.boosts.state().available,0);
}finally{f.close();}});

test("repairing a distant date cannot retroactively reward unrelated reading runs under changed rules",()=>{const f=fixture();try{
 for(const day of ["2028-01-01","2028-01-02","2028-01-03"]){f.time(day);f.s.save(f.input(),child);}f.s.setRules({dailyPoints:1,backfillCounts:false,milestones:[{days:2,points:50}]},parent.id);const balance=f.s.balance();const result=f.s.wallet.useRepair(f.card().id,{date:"2005-06-11"},child);assert.equal(result.pointsAdded,0);assert.equal(f.s.balance(),balance);
}finally{f.close();}});
