import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeRewards} from "../src/server/practice/rewards";
import {readingLedgerPage} from "../src/server/reading/ledger";
import {addDays} from "../src/domain/growth-economy";
const viewer={id:randomUUID(),name:"模拟读者",username:"synthetic",role:"admin" as const};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"ledger-practice-"));let clock=Date.parse("2026-12-10T12:00:00+08:00");const store=new ReadingStore(dir,()=>clock),rewards=new PracticeRewards(store);return{store,rewards,now:()=>clock,time(day:string){clock=Date.parse(day+"T12:00:00+08:00");},complete(id=randomUUID(),day=store.today(),timing={completedAt:clock}){return rewards.credit(id,"数学",day,viewer.id,timing);},close(){store.close();rmSync(dir,{recursive:true,force:true});}};}
test("ledger exposes all older rows, pins pages while new entries arrive, and refreshes explicitly",()=>{const f=fixture();try{
 for(let i=0;i<105;i++)f.store.award("record"+i,f.store.today(),i%2?1:-1,"模拟积分记录"+i,"test",viewer.id);
 const first=readingLedgerPage(f.store,{page:1});assert.equal(first.total,105);assert.equal(first.pages,11);assert.equal(first.items.length,10);assert.equal(first.items[0].label,"模拟小脚步记录104");
 f.store.award("new",f.store.today(),9,"新到账","test",viewer.id);
 const seen=[...first.items.map(i=>i.id)];for(let p=2;p<=11;p++)seen.push(...readingLedgerPage(f.store,{page:p,anchor:first.anchor}).items.map(i=>i.id));assert.equal(new Set(seen).size,105);assert.equal(seen.length,105);
 assert.deepEqual(readingLedgerPage(f.store,{page:1,anchor:first.anchor}).items,first.items);assert.equal(readingLedgerPage(f.store,{page:1}).items[0].label,"新到账");assert.equal(readingLedgerPage(f.store,{page:999,anchor:first.anchor}).page,11);
 for(const q of [{page:0},{page:NaN},{page:1,anchor:-1},{page:1,anchor:1.5},{page:1,points:999}])assert.throws(()=>readingLedgerPage(f.store,q));
 }finally{f.close();}});
test("empty ledger retains a valid first page",()=>{const f=fixture();try{assert.deepEqual(readingLedgerPage(f.store,{page:1}),{items:[],page:1,pageSize:10,pages:1,total:0,anchor:0});}finally{f.close();}});
test("practice gifts issue at consecutive day five and ten with subjects and retries deduplicated",()=>{const f=fixture();try{
 for(let i=0;i<10;i++){f.time(addDays("2026-12-10",i));const id=randomUUID();f.complete(id);f.complete(id);f.rewards.credit(randomUUID(),"英语",f.store.today(),viewer.id,{completedAt:f.now()});assert.equal(f.store.boosts.state().available,Math.floor((i+1)/5));}
 assert.equal(f.store.balance(),20);const cards=f.store.boosts.state().cards;assert.equal(cards.length,2);assert.ok(cards.every(c=>c.source==="practice"&&c.hours===5));assert.equal(f.store.db.prepare("SELECT count(*) n FROM boost_practice_days").get()!.n,10);
 const again=new ReadingStore(f.store.directory,f.now);try{assert.equal(again.boosts.state().available,2);}finally{again.close();}
 const active=f.store.boosts.activate(cards[0].id,viewer);assert.equal(Date.parse(active.expiresAt!)-Date.parse(active.activatedAt!),5*3600000);assert.throws(()=>f.store.boosts.activate(cards[1].id,viewer),/已有/);
 }finally{f.close();}});
test("missed days break the practice run; backdating and future completion cannot repair it",()=>{const f=fixture();try{
 for(const day of ["2026-12-10","2026-12-11","2026-12-13","2026-12-14","2026-12-15","2026-12-16"]){f.time(day);f.complete();}assert.equal(f.store.boosts.state().available,0);
 f.rewards.credit(randomUUID(),"语文","2026-12-12",viewer.id,{completedAt:f.now(),backfilled:true});f.rewards.credit(randomUUID(),"语文","2026-12-12",viewer.id,{completedAt:f.now()});f.rewards.credit(randomUUID(),"语文","2026-12-17",viewer.id,{completedAt:f.now()+86400000});assert.equal(f.store.boosts.state().available,0);
 f.time("2026-12-17");f.complete();assert.equal(f.store.boosts.state().available,1);
 }finally{f.close();}});
test("late grading uses original submission dates; already completed history before rollout is not minted",()=>{const f=fixture();try{
 f.time("2026-12-20");for(let d=1;d<=5;d++)f.complete(randomUUID(),`2026-12-0${d}`,{completedAt:Date.parse(`2026-12-0${d}T12:00:00+08:00`)});assert.equal(f.store.boosts.state().available,0);
 for(const d of [14,10,13,11,12])f.complete(randomUUID(),`2026-12-${d}`,{completedAt:Date.parse(`2026-12-${d}T12:00:00+08:00`)});assert.equal(f.store.boosts.state().available,1);assert.equal(f.store.boosts.state().cards[0].earnedOn,"2026-12-14");
 }finally{f.close();}});
test("practice and reading gifts count independently and failures roll back completion receipts and cards",()=>{const f=fixture();try{
 f.store.boosts.setRules({enabled:true,readingDays:5,hours:5},viewer);const book=f.store.addBook({title:"模拟故事",totalPages:200},viewer.id);
 for(let i=0;i<5;i++){f.time(addDays("2026-12-10",i));f.store.save({id:randomUUID(),version:0,bookId:book.id,date:f.store.today(),startPage:1,endPage:20,minutes:20,summary:"人物通过努力解决了问题。"},viewer);if(i<4)f.complete();}
 assert.equal(f.store.boosts.state().available,1);f.store.db.exec("CREATE TRIGGER fail_gift BEFORE INSERT ON boost_cards BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");const balance=f.store.balance(),id=randomUUID();assert.throws(()=>f.complete(id),/synthetic failure/);assert.equal(f.store.balance(),balance);assert.equal(f.store.db.prepare("SELECT 1 FROM practice_reward_receipts WHERE practice_id=?").get(id),undefined);assert.equal(f.store.db.prepare("SELECT 1 FROM boost_practice_days WHERE date=?").get(f.store.today()),undefined);
 f.store.db.exec("DROP TRIGGER fail_gift");f.complete(id);assert.equal(f.store.boosts.state().available,2);assert.deepEqual(new Set(f.store.boosts.state().cards.map(c=>c.source)),new Set(["reading","practice"]));assert.match(f.store.wallet.state().types.find(t=>t.key==="boost:5")!.source,/小练习/);
 }finally{f.close();}});

test("out-of-order delayed grades on both sides of a gifted block still award every full five days",()=>{const f=fixture();try{
 f.time("2026-12-20");for(const d of [13,14,15,16,17,10,11,12,18,19])f.complete(randomUUID(),`2026-12-${d}`,{completedAt:Date.parse(`2026-12-${d}T12:00:00+08:00`)});
 assert.equal(f.store.boosts.state().available,2);assert.equal(f.store.db.prepare("SELECT count(*) n FROM boost_practice_days WHERE card_id IS NOT NULL").get()!.n,10);
 }finally{f.close();}});
