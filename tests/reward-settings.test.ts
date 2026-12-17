import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {ReadingStore} from "../src/server/reading/store";
import {PracticeRewards} from "../src/server/practice/rewards";
import {rewardSettings,saveRewardSettings} from "../src/server/reading/reward-settings";
const parent={id:randomUUID(),name:"模拟家长",username:"parent",role:"admin" as const};
function fixture(){const dir=mkdtempSync(join(tmpdir(),"reward-settings-"));let now=Date.parse("2026-12-10T10:00:00+08:00");const s=new ReadingStore(dir,()=>now),p=new PracticeRewards(s);return{s,p,day(d:number){now=Date.parse(`2026-12-${d}T10:00:00+08:00`);},complete(){p.credit(randomUUID(),"数学",s.today(),parent.id,{completedAt:now});},close(){s.close();rmSync(dir,{recursive:true,force:true});}};}
test("reward settings validate permissions, ranges, stable identities and stale forms atomically",()=>{const f=fixture();try{const a=rewardSettings(f.s);assert.equal(a.reading.weekly.points,2);assert.throws(()=>saveRewardSettings(f.s,a,{...parent,role:"child"}));assert.throws(()=>saveRewardSettings(f.s,{...a,practice:{...a.practice,dailyPoints:-1}},parent));assert.throws(()=>saveRewardSettings(f.s,{...a,reading:{...a.reading,weekly:{days:6,points:2}}},parent));const b=saveRewardSettings(f.s,{...a,reading:{...a.reading,weekly:{...a.reading.weekly,minutes:130}}},parent);assert.notEqual(a.revision,b.revision);assert.throws(()=>saveRewardSettings(f.s,a,parent),/其他页面/);assert.equal(f.s.balance(),0);assert.equal(f.s.boosts.state().available,0);}finally{f.close();}});
test("minute and amount edits keep claim identity, receipts and already paid amounts",()=>{const f=fixture();try{const book=f.s.addBook({title:"模拟故事",totalPages:500},parent.id);f.s.save({id:randomUUID(),version:0,bookId:book.id,date:f.s.today(),startPage:1,endPage:160,minutes:160,summary:"故事中朋友一起解决困难。"},parent);let state=f.s.achievements.period("week",f.s.today());assert.equal(state.items[0].targetMinutes,140);assert.equal(f.s.achievements.claim({period:"week",day:f.s.today(),target:7},parent).pointsAdded,2);let v=rewardSettings(f.s);saveRewardSettings(f.s,{...v,reading:{...v.reading,weekly:{...v.reading.weekly,minutes:100,points:9}}},parent);state=f.s.achievements.period("week",f.s.today());assert.equal(state.items[0].claimed,true);assert.equal(state.items[0].points,2);assert.equal(state.items[0].targetMinutes,100);assert.equal(f.s.achievements.claim({period:"week",day:f.s.today(),target:7},parent).pointsAdded,0);}finally{f.close();}});
test("practice card changes consume old progress without issuing a backlog, and preserve old card hours",()=>{const f=fixture();try{for(let d=10;d<=14;d++){f.day(d);f.complete();}const old=f.s.boosts.state().cards[0];assert.equal(old.hours,5);f.day(15);f.complete();let v=rewardSettings(f.s);saveRewardSettings(f.s,{...v,practice:{...v.practice,dailyPoints:4,firstPoints:4,boost:{enabled:true,days:2,hours:3}}},parent);assert.equal(f.s.boosts.state().available,1);f.day(16);f.complete();assert.equal(f.s.boosts.state().available,1);f.day(17);f.complete();assert.equal(f.s.boosts.state().available,2);assert.deepEqual(f.s.boosts.state().cards.map(c=>c.hours).sort(),[3,5]);assert.match(f.s.wallet.state().types.find(t=>t.key==='boost:3')!.source,/2天/);assert.equal(f.s.db.prepare("SELECT SUM(points) n FROM ledger WHERE kind='practice' AND date=?").get(f.s.today())!.n,4);const wallet=f.s.boosts.state();assert.ok(wallet.cards.every(c=>c.source==='practice'));}finally{f.close();}});
test("disabling practice rewards and cards is independent of reading; issued repair cards stay usable",()=>{const f=fixture();try{const repair=f.s.wallet.state().practiceRepairCards![0];let v=rewardSettings(f.s);saveRewardSettings(f.s,{...v,practice:{...v.practice,dailyPoints:0,boost:{enabled:false,days:5,hours:5},repairEnabled:false}},parent);for(let d=10;d<=15;d++){f.day(d);f.complete();}assert.equal(f.s.balance(),0);assert.equal(f.s.boosts.state().available,0);assert.equal(f.s.wallet.state().practiceRepairCards![0].id,repair.id);f.s.wallet.usePracticeRepair(repair.id,{date:'2026-12-09'},parent);assert.equal(f.s.wallet.state().practiceRepairCards![0].usedOn,'2026-12-09');v=rewardSettings(f.s);saveRewardSettings(f.s,{...v,practice:{...v.practice,boost:{enabled:true,days:2,hours:8}}},parent);f.day(16);f.complete();assert.equal(f.s.boosts.state().available,0);f.day(17);f.complete();assert.equal(f.s.boosts.state().cards[0].hours,8);}finally{f.close();}});

test("per-sheet settings preserve old awards, cap a partial last payment and allow independently disabling the first",()=>{
 const f=fixture();try{
  f.s.db.prepare("INSERT OR REPLACE INTO settings VALUES('practice_reward_rules',?)").run(JSON.stringify({dailyPoints:2}));
  const v=rewardSettings(f.s);
  assert.deepEqual([v.practice.firstPoints,v.practice.laterPoints,v.practice.dailyPoints],[2,1,5]);
  const first=randomUUID(),day=f.s.today();
  assert.equal(f.p.credit(first,"数学",day,parent.id),2);
  const changed=saveRewardSettings(f.s,{...v,practice:{...v.practice,firstPoints:0,laterPoints:3,dailyPoints:4}},parent);
  assert.equal(f.p.credit(first,"数学",day,parent.id),2);
  assert.equal(f.p.credit(randomUUID(),"英语",day,parent.id),2);
  assert.equal(f.p.credit(randomUUID(),"英语",day,parent.id),0);
  f.day(11);
  assert.equal(f.p.credit(randomUUID(),"英语",f.s.today(),parent.id),0);
  assert.equal(f.p.next(f.s.today()),3);
  assert.equal(f.p.credit(randomUUID(),"语文",f.s.today(),parent.id),3);
  assert.throws(()=>saveRewardSettings(f.s,{...changed,practice:{...changed.practice,firstPoints:-1}},parent));
  assert.throws(()=>saveRewardSettings(f.s,{...changed,practice:{...changed.practice,laterPoints:1.5}},parent));
  const updated=saveRewardSettings(f.s,{...changed,practice:{...changed.practice,dailyPoints:2}},parent);
  assert.equal(updated.practice.dailyPoints,2);
  assert.equal(f.p.next(f.s.today()),0);
 }finally{f.close();}
});
