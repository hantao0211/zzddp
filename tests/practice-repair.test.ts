import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeRewards} from "../src/server/practice/rewards";
const viewer={id:randomUUID(),name:"模拟孩子",username:"synthetic",role:"child" as const};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"practice-repair-"));let clock=Date.parse("2026-12-10T12:00:00+08:00");const s=new ReadingStore(dir,()=>clock),rewards=new PracticeRewards(s);return{s,now:()=>clock,time(value:string){clock=Date.parse(value.includes("T")?value:value+"T12:00:00+08:00");},complete(day=s.today()){return rewards.credit(randomUUID(),"数学",day,viewer.id,{completedAt:Date.parse(day+"T12:00:00+08:00")});},card(){return s.wallet.state().practiceRepairCards!.find(c=>c.month===s.today().slice(0,7)&&!c.usedOn)!;},close(){s.close();rmSync(dir,{recursive:true,force:true});}};}
test("one independent free practice repair card per Shanghai month, no backlog or repeated issuance",()=>{const f=fixture();try{
 const id=f.card().id;for(let i=0;i<4;i++)assert.equal(f.card().id,id);assert.equal(f.s.balance(),0);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="practice_repair")!.available,1);
 const other=new ReadingStore(f.s.directory,f.now);try{assert.equal(other.wallet.state().practiceRepairCards![0].id,id);}finally{other.close();}
 f.time("2027-02-01T00:00:00+08:00");assert.notEqual(f.card().id,id);assert.equal(f.s.db.prepare("SELECT count(*) n FROM practice_repair_cards").get()!.n,2);assert.equal(f.s.wallet.state().practiceRepairCards!.length,1);assert.throws(()=>f.s.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer),/过期/);
 }finally{f.close();}});
test("only consuming the practice card repairs the gap and grants the five-day gift, with no points or fake answers",()=>{const f=fixture();try{
 f.time("2026-12-14");for(const d of [10,11,13,14])f.complete(`2026-12-${d}`);const balance=f.s.balance(),id=f.card().id;for(let i=0;i<3;i++)f.s.wallet.state();assert.equal(f.s.boosts.state().available,0);
 const result=f.s.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer);assert.equal(result.pointsAdded,0);assert.equal(f.s.balance(),balance);assert.equal(f.s.boosts.state().available,1);assert.equal(f.s.boosts.state().cards[0].source,"practice");assert.equal(f.s.boosts.state().cards[0].hours,5);
 assert.equal(f.s.db.prepare("SELECT count(*) n FROM practice_reward_receipts").get()!.n,4);assert.equal(f.s.db.prepare("SELECT count(*) n FROM boost_practice_days").get()!.n,4);assert.deepEqual(f.s.wallet.state().repairDays,[]);assert.deepEqual(f.s.wallet.state().practiceRepairDays,["2026-12-12"]);
 assert.equal(f.s.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer).reused,true);assert.throws(()=>f.s.wallet.usePracticeRepair(id,{date:"2026-12-09"},viewer),/已经使用/);assert.equal(f.s.boosts.state().available,1);
 f.complete("2026-12-12");assert.equal(f.s.balance(),balance+2);assert.equal(f.s.boosts.state().available,1);
 f.time("2026-12-19");for(const d of [15,16,17,18,19])f.complete(`2026-12-${d}`);assert.equal(f.s.boosts.state().available,2);
 }finally{f.close();}});
test("bad dates, extra fields, real completed days and reading card IDs cannot spend practice entitlement",()=>{const f=fixture();try{
 const id=f.card().id;for(const value of [{date:"2026-12-11"},{date:"2026-02-30"},{date:f.s.today(),points:9}])assert.throws(()=>f.s.wallet.usePracticeRepair(id,value,viewer));f.complete();assert.throws(()=>f.s.wallet.usePracticeRepair(id,{date:f.s.today()},viewer),/已计入/);assert.equal(f.card().id,id);
 const parent={...viewer,role:"parent" as const};f.s.wallet.setRules({enabled:true,monthlyCount:1,countRewards:true},parent);const reading=f.s.wallet.state().repairCards[0];assert.throws(()=>f.s.wallet.usePracticeRepair(reading.id,{date:"2026-12-09"},viewer),/不存在/);assert.throws(()=>f.s.wallet.useRepair(id,{date:"2026-12-09"},viewer),/不存在/);
 f.s.wallet.usePracticeRepair(id,{date:"2026-12-09"},viewer);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="reading_repair")!.available,1);assert.equal(f.s.wallet.state().types.find(t=>t.kind==="practice_repair")!.available,0);
 }finally{f.close();}});
test("expiry boundary is exclusive; a new month's card can repair an older date but not an already repaired date",()=>{const f=fixture();try{
 f.time("2026-12-31T23:59:59.999+08:00");const december=f.card();f.s.wallet.usePracticeRepair(december.id,{date:"2026-12-09"},viewer);f.time("2027-01-01T00:00:00+08:00");const january=f.card();assert.equal(january.expiresAt,"2027-01-31T16:00:00.000Z");assert.throws(()=>f.s.wallet.usePracticeRepair(january.id,{date:"2026-12-09"},viewer),/已计入/);assert.equal(f.card().id,january.id);f.s.wallet.usePracticeRepair(january.id,{date:"2026-12-08"},viewer);assert.equal(f.s.wallet.state().practiceRepairCards!.filter(c=>c.usedOn).length,2);
 }finally{f.close();}});
test("a failed gift rolls back the consumed card and virtual day; later retry succeeds exactly once",()=>{const f=fixture();try{
 f.time("2026-12-14");for(const d of [10,11,13,14])f.complete(`2026-12-${d}`);const id=f.card().id,balance=f.s.balance();f.s.db.exec("CREATE TRIGGER fail_practice_gift BEFORE INSERT ON boost_cards BEGIN SELECT RAISE(ABORT,'gift failed'); END;");assert.throws(()=>f.s.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer),/gift failed/);assert.equal(f.card().id,id);assert.deepEqual(f.s.wallet.state().practiceRepairDays,[]);assert.equal(f.s.balance(),balance);
 f.s.db.exec("DROP TRIGGER fail_practice_gift");f.s.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer);const other=new ReadingStore(f.s.directory,f.now);try{assert.equal(other.wallet.usePracticeRepair(id,{date:"2026-12-12"},viewer).reused,true);assert.throws(()=>other.wallet.usePracticeRepair(id,{date:"2026-12-08"},viewer),/已经使用/);assert.equal(other.boosts.state().available,1);}finally{other.close();}
 }finally{f.close();}});
test("legacy practice gifts migrate their consumed dates without awarding them again after repair",()=>{const f=fixture();try{
 f.time("2026-12-19");for(const d of [10,11,12,13,14,16,17,18,19])f.complete(`2026-12-${d}`);assert.equal(f.s.boosts.state().available,1);f.s.db.exec("DELETE FROM boost_practice_used_days");const other=new ReadingStore(f.s.directory,f.now);try{const id=other.wallet.state().practiceRepairCards![0].id;other.wallet.usePracticeRepair(id,{date:"2026-12-15"},viewer);assert.equal(other.boosts.state().available,2);assert.equal(other.db.prepare("SELECT count(*) n FROM boost_practice_used_days").get()!.n,10);}finally{other.close();}
 }finally{f.close();}});
